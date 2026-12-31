import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { filterHelp, HELP } from '../features/help/help-content.js';
import { HelpView } from '../features/help/HelpView.js';

const web = { isDesktop: false, isStandalone: false };
const desktop = { isDesktop: true, isStandalone: false };
const local = { isDesktop: true, isStandalone: true };

const ids = (query: string, reader = web) =>
  filterHelp(query, reader).flatMap((group) =>
    group.topics.map((topic) => topic.id),
  );

describe('Hilfe', () => {
  it('hat eindeutige Kennungen und kurze Überschriften', () => {
    const all = HELP.flatMap((group) => group.topics);
    expect(new Set(all.map((topic) => topic.id)).size).toBe(all.length);
    for (const topic of all) {
      expect(topic.title.length).toBeLessThanOrEqual(34);
      expect(topic.paragraphs.length).toBeGreaterThan(0);
    }
  });

  it('kommt ohne Gedankenstriche aus', () => {
    expect(JSON.stringify(HELP)).not.toMatch(/[–—]/);
  });

  it('findet unabhängig von Umlauten und Schreibweise', () => {
    expect(ids('HORBUCHER')).toContain('audiobooks');
    expect(ids('party qr')).toContain('party-start');
    expect(ids('gibtesnicht')).toEqual([]);
  });

  it('zeigt je nach Fassung nur Passendes', () => {
    expect(ids('')).not.toContain('burn');
    expect(ids('')).toContain('home-screen');
    expect(ids('', desktop)).toEqual(
      expect.arrayContaining(['burn', 'rip', 'airplay', 'update-desktop']),
    );
    expect(ids('', desktop)).not.toContain('home-screen');
    expect(ids('', local)).not.toContain('people');
    expect(ids('', local)).not.toContain('update-server');
  });

  it('rendert Überschrift, Suchfeld und Gruppen', () => {
    const html = renderToStaticMarkup(createElement(HelpView));
    expect(html).toContain('Hilfe durchsuchen');
    expect(html).toContain('Erste Schritte');
    expect(html).not.toContain('CD brennen');
  });
});
