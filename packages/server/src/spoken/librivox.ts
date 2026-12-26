import {
  type FreeAudiobook,
  type FreeAudiobookSearchQuery,
  NotFoundError,
  type SpokenChapter,
} from '@sonora/core';
import type { AudiobookInput } from '@sonora/db';
import { z } from 'zod';
import { htmlToText, parseClock } from './feed-parser.js';
import type { PublicWeb } from './web.js';

/**
 * LibriVox: volunteers read books whose copyright has run out, free for
 * everyone. The recordings live at the Internet Archive, which can be searched
 * without key or account.
 */
const ARCHIVE = 'https://archive.org';
const ROWS = 48;
const LANGUAGES: Record<FreeAudiobookSearchQuery['language'], string> = {
  de: '(German OR Deutsch OR ger OR deu)',
  en: '(English OR eng)',
};
/** Best sound first; all of them are plain MP3. */
const FORMATS = ['128Kbps MP3', 'VBR MP3', '64Kbps MP3'] as const;

/** The archive answers with one value or a list, as it likes. */
const LooseText = z
  .union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))])
  .transform((value) =>
    (Array.isArray(value) ? value : [value]).map(String).join(', '),
  );

const SearchSchema = z.object({
  response: z.object({ docs: z.array(z.unknown()) }),
});
const DocSchema = z.object({
  identifier: z.string(),
  title: LooseText,
  creator: LooseText.optional(),
  runtime: LooseText.optional(),
});

export const ItemSchema = z.object({
  metadata: z
    .object({
      title: LooseText,
      creator: LooseText.optional(),
      description: LooseText.optional(),
      collection: LooseText.optional(),
    })
    .optional(),
  files: z.array(z.unknown()).default([]),
});
const FileSchema = z.object({
  name: z.string(),
  format: z.string(),
  title: LooseText.optional(),
  track: LooseText.optional(),
  length: LooseText.optional(),
  size: LooseText.optional(),
});
type ArchiveFile = z.infer<typeof FileSchema>;

/** Words only: everything else has a meaning in the archive's search. */
export function buildArchiveQuery({
  q,
  language,
}: FreeAudiobookSearchQuery): string {
  const words = q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 10) ?? [];
  return [
    'collection:librivoxaudio',
    'mediatype:audio',
    `language:${LANGUAGES[language]}`,
    ...words.map((word) => `(title:"${word}" OR creator:"${word}")`),
  ].join(' AND ');
}

const cleanTitle = (title: string) =>
  title
    .replace(/\s*\((?:librivox|version \d+|dramatic reading)[^)]*\)/gi, '')
    .trim();

function toBook(raw: unknown): FreeAudiobook | null {
  const { success, data } = DocSchema.safeParse(raw);
  if (!success) return null;
  return {
    identifier: data.identifier,
    title: cleanTitle(data.title),
    author: data.creator ?? null,
    coverUrl: `${ARCHIVE}/services/img/${encodeURIComponent(data.identifier)}`,
    durationSec: parseClock(data.runtime ?? ''),
  };
}

function trackNumber(file: ArchiveFile): number {
  const track = /^\d+/.exec(file.track ?? '')?.[0];
  return track ? Number(track) : Number.MAX_SAFE_INTEGER;
}

/** The list numbers chapters itself, unless the number is all that differs. */
function chapterTitles(titles: string[]): string[] {
  const bare = titles.map((title) =>
    title.replace(/^\d{1,3}\s*[-.:]\s*/, '').trim(),
  );
  return new Set(bare).size === bare.length ? bare : titles;
}

/** Turns an item of the archive into a book Sonora can keep. */
export function readArchiveItem(
  identifier: string,
  { metadata, files: rawFiles }: z.output<typeof ItemSchema>,
): AudiobookInput & { coverUrl: string } {
  const files = rawFiles.flatMap((raw) => {
    const { success, data } = FileSchema.safeParse(raw);
    return success ? data : [];
  });
  const format = FORMATS.find((name) =>
    files.some((file) => file.format === name),
  );
  const audio = files
    .filter((file) => file.format === format)
    .map((file) => ({ ...file, seconds: parseClock(file.length ?? '') ?? 0 }))
    .filter(({ seconds }) => seconds > 0)
    .sort(
      (a, b) =>
        trackNumber(a) - trackNumber(b) ||
        a.name.localeCompare(b.name, 'en', { numeric: true }),
    );
  // Nur LibriVox: Anderswo im Archiv liegt auch Geschütztes.
  if (
    !metadata ||
    audio.length === 0 ||
    !metadata.collection?.toLowerCase().includes('librivox')
  ) {
    throw new NotFoundError('Dieses Hörbuch gibt es bei LibriVox nicht mehr.');
  }
  const address = (name: string) =>
    `${ARCHIVE}/download/${encodeURIComponent(identifier)}/${name
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
  const titles = chapterTitles(audio.map(({ title }) => title ?? ''));
  let startSec = 0;
  const chapters: SpokenChapter[] = audio.map((file, index) => {
    const chapter = {
      title: titles[index] || `Kapitel ${String(index + 1)}`,
      startSec,
    };
    startSec += file.seconds;
    return chapter;
  });
  const cover = files
    .filter(({ format: kind }) => kind === 'JPEG' || kind === 'PNG')
    .sort((a, b) => Number(b.size ?? 0) - Number(a.size ?? 0))[0];
  return {
    sourceKey: identifier,
    title: cleanTitle(metadata.title),
    author: metadata.creator ?? null,
    narrator: null,
    description: htmlToText(metadata.description ?? '') || null,
    year: null,
    coverArtPath: null,
    signature: null,
    chapters,
    parts: audio.map((file) => ({
      location: address(file.name),
      durationSec: file.seconds,
    })),
    coverUrl: cover
      ? address(cover.name)
      : `${ARCHIVE}/services/img/${encodeURIComponent(identifier)}`,
  };
}

export async function searchLibrivox(
  web: PublicWeb,
  query: FreeAudiobookSearchQuery,
  signal: AbortSignal,
): Promise<FreeAudiobook[]> {
  const params = new URLSearchParams({
    q: buildArchiveQuery(query),
    rows: String(ROWS),
    page: '1',
    output: 'json',
  });
  for (const field of ['identifier', 'title', 'creator', 'runtime']) {
    params.append('fl[]', field);
  }
  params.append('sort[]', 'downloads desc');
  const answer = await web.json(
    `${ARCHIVE}/advancedsearch.php?${params.toString()}`,
    SearchSchema,
    signal,
  );
  return answer.response.docs.map(toBook).filter((book) => book !== null);
}

export async function fetchLibrivoxBook(
  web: PublicWeb,
  identifier: string,
  signal: AbortSignal,
): Promise<AudiobookInput & { coverUrl: string }> {
  return readArchiveItem(
    identifier,
    await web.json(
      `${ARCHIVE}/metadata/${encodeURIComponent(identifier)}`,
      ItemSchema,
      signal,
    ),
  );
}
