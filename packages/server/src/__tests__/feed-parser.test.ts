import { describe, expect, it } from 'vitest';
import {
  decodeEntities,
  htmlToText,
  parseClock,
  parsePodcastFeed,
} from '../spoken/feed-parser.js';
import { normalizeFeedUrl } from '../spoken/podcasts.js';
import { resolveSpokenMime } from '../spoken/relay.js';

const FEED = 'https://feeds.example.org/show.xml';

const feed = (channel: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
   <!DOCTYPE rss [<!ENTITY boom "niemals">]>
   <rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" version="2.0">
   <channel>${channel}</channel></rss>`;

describe('podcast feeds', () => {
  it('reads a channel with its episodes', async () => {
    const result = await parsePodcastFeed(
      feed(`
        <title>Kaffee &amp; Kabel</title>
        <link>https://example.org</link>
        <description><![CDATA[<p>Technik <b>zum Frühstück</b></p>]]></description>
        <itunes:author>Mara Lind</itunes:author>
        <itunes:image href="https://example.org/gross.jpg?a=1&amp;b=2"/>
        <image><url>https://example.org/klein.jpg</url><title>Bild</title></image>
        <item>
          <title>Folge 2: Drähte</title>
          <itunes:title>Drähte</itunes:title>
          <guid isPermaLink="false">f-2</guid>
          <pubDate>Tue, 03 Mar 2026 06:00:00 +0100</pubDate>
          <description>Kurz</description>
          <content:encoded><![CDATA[<p>Lange Notizen<br/>mit <a href="https://example.org/mehr">Verweis</a></p><ul><li>eins</li><li>zwei</li></ul>]]></content:encoded>
          <enclosure url="/audio/2.mp3?x=1&amp;y=2" length="123" type="audio/mpeg"/>
          <itunes:duration>1:02:03</itunes:duration>
          <psc:chapters><psc:chapter start="00:10:00.500" title="Mitte"/><psc:chapter start="0" title="Anfang"/></psc:chapters>
        </item>
        <item>
          <title>Nur Text</title><guid>text</guid>
        </item>
        <item>
          <title>Video</title><guid>video</guid>
          <enclosure url="https://example.org/v.mp4" type="video/mp4"/>
        </item>`),
      FEED,
    );
    expect(result).toMatchObject({
      title: 'Kaffee & Kabel',
      author: 'Mara Lind',
      description: 'Technik zum Frühstück',
      siteUrl: 'https://example.org/',
      imageUrl: 'https://example.org/gross.jpg?a=1&b=2',
    });
    expect(result.episodes).toEqual([
      {
        guid: 'f-2',
        title: 'Folge 2: Drähte',
        description:
          'Lange Notizen\nmit Verweis https://example.org/mehr\n\n• eins\n• zwei',
        audioUrl: 'https://feeds.example.org/audio/2.mp3?x=1&y=2',
        mimeType: 'audio/mpeg',
        durationSec: 3723,
        publishedAt: '2026-03-03T05:00:00.000Z',
        chapters: [
          { title: 'Anfang', startSec: 0 },
          { title: 'Mitte', startSec: 600.5 },
        ],
      },
    ]);
  });

  it('forgives broken markup and never expands foreign entities', async () => {
    const result = await parsePodcastFeed(
      feed(`
        <title>&boom; <b>fett</title>
        <item><title>A</title><enclosure url='https://e.org/a.mp3'></enclosure>
        <item><title>B > C</title><enclosure url="https://e.org/b.mp3" type="audio/mpeg"/></item>`),
      FEED,
    );
    expect(result.title).toBe('&boom; fett');
    expect(result.episodes.at(-1)).toMatchObject({
      title: 'B > C',
      guid: 'https://e.org/b.mp3',
      publishedAt: null,
      durationSec: null,
    });
  });

  it('never dates an episode into the future', async () => {
    const { episodes } = await parsePodcastFeed(
      feed(
        `<title>T</title><item><title>Morgen</title><pubDate>Mon, 01 Jan 2240 00:00:00 GMT</pubDate><enclosure url="https://e.org/a.mp3"/></item>`,
      ),
      FEED,
    );
    const at = Date.parse(episodes[0]?.publishedAt ?? '');
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it('says so when an address holds a web page', async () => {
    await expect(
      parsePodcastFeed('<!doctype html><html><body>Hi</body></html>', FEED),
    ).rejects.toThrow('Unter dieser Adresse liegt kein Podcast.');
  });

  it('reads clocks, entities and show notes', () => {
    expect(parseClock('62:03')).toBe(3723);
    expect(parseClock('3723')).toBe(3723);
    expect(parseClock('bald')).toBeNull();
    expect(decodeEntities('&#8222;Gr&uuml;&szlig;e&#x201C; &nix; &#0;')).toBe(
      '„Grüße“ &nix; ',
    );
    expect(htmlToText('<script>alert(1)</script>a &lt;b&gt; c')).toBe(
      'a <b> c',
    );
    expect(
      htmlToText('<a href="https://a.de/">a.de</a> 3 < 4 <a href="#x">x</a>'),
    ).toBe('a.de 3 < 4 x');
  });

  it('accepts addresses the way people paste them', () => {
    expect(normalizeFeedUrl(' feed://example.org/rss#top ')).toBe(
      'https://example.org/rss',
    );
    expect(normalizeFeedUrl('pcast:https://example.org/a b')).toBe(
      'https://example.org/a%20b',
    );
    expect(() => normalizeFeedUrl('https://')).toThrow(
      'Das ist keine Adresse eines Podcasts.',
    );
  });

  it('knows the sound type even if the provider does not', () => {
    const octets = 'application/octet-stream';
    expect(resolveSpokenMime('https://e.org/a.mp3?x', octets)).toBe(
      'audio/mpeg',
    );
    expect(resolveSpokenMime('/b/Momo.m4b')).toBe('audio/mp4');
    expect(resolveSpokenMime('https://e.org/a', octets, 'audio/x-m4a')).toBe(
      'audio/mp4',
    );
  });
});
