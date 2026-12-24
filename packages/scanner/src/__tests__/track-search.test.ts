import { UpstreamError } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import { createOnlineMetadataClient } from '../online-metadata.js';

function clientWith(answer: (url: string) => Response) {
  const asked: string[] = [];
  const client = createOnlineMetadataClient({
    minIntervalMs: 0,
    fetchImpl: (input) => {
      const url = decodeURIComponent(
        input instanceof Request ? input.url : String(input),
      );
      asked.push(url);
      return Promise.resolve(answer(url));
    },
  });
  return { asked, client };
}

const release = (
  title: string,
  date: string,
  type: string,
  secondary: string[] = [],
) => ({
  id: `rel-${title}`,
  title,
  date,
  status: 'Official',
  'release-group': {
    id: `rg-${title}`,
    'primary-type': type,
    'secondary-types': secondary,
  },
  media: [{ position: 1, track: [{ number: '3' }] }],
});

describe('Albumsuche für einen Titel', () => {
  it('stellt das eigentliche Album vor Sampler und Single', async () => {
    const { client } = clientWith(() =>
      Response.json({
        recordings: [
          {
            id: 'rec-live',
            title: 'Immaculate Misconception',
            length: 300_000,
            releases: [release('Konzert', '2009', 'Album', ['Live'])],
          },
          {
            id: 'rec',
            title: 'Immaculate Misconception',
            length: 201_000,
            'artist-credit': [{ name: 'Anna' }],
            releases: [
              release('Hits', '2008', 'Album', ['Compilation']),
              release('Vorab', '2009', 'Single'),
              release('Creatures', '2012', 'Album'),
              release('Creatures', '2010-10-12', 'Album'),
            ],
          },
        ],
      }),
    );
    const found = await client.searchTrackCandidates({
      query: 'Immaculate Misconception (Remastered)',
      artist: 'Anna',
      durationMs: 200_000,
    });
    expect(found.map((entry) => entry.albumTitle)).toEqual([
      'Creatures',
      'Vorab',
      'Hits',
      'Konzert',
    ]);
    expect(found[0]).toMatchObject({
      releaseYear: 2010,
      trackNumber: 3,
      discNumber: 1,
      artistName: 'Anna',
      isConfident: true,
    });
    expect(found[3]?.isConfident).toBe(false);
  });

  it('versucht es ohne Zusätze noch einmal', async () => {
    const { asked, client } = clientWith((url) =>
      Response.json({
        recordings: url.includes('feat')
          ? []
          : [
              {
                id: 'rec',
                title: 'Song',
                releases: [release('Solo', '2011', 'Album')],
              },
            ],
      }),
    );
    const found = await client.searchTrackCandidates({
      query: 'Song (feat. Ben)',
      artist: 'Anna',
    });
    expect(asked).toHaveLength(2);
    expect(found[0]?.albumTitle).toBe('Solo');
  });

  it('sagt Bescheid, wenn MusicBrainz nicht antwortet', async () => {
    const { client } = clientWith(() => new Response(null, { status: 503 }));
    await expect(
      client.searchTrackCandidates({ query: 'Song' }),
    ).rejects.toBeInstanceOf(UpstreamError);
  });
});
