import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ChoiceSheet,
  Sheet,
  SheetAction,
  SheetShell,
} from '../design-system/Sheet.js';

const srcDir = fileURLToPath(new URL('..', import.meta.url));

function componentSources(): Array<{ file: string; source: string }> {
  return readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => ({
      file,
      source: readFileSync(join(srcDir, file), 'utf8'),
    }));
}

describe('glass sheet', () => {
  it('is an accessible modal and renders nothing while closed', () => {
    const props = { title: 'Regeln', onClose: () => {}, children: 'Inhalt' };
    const html = renderToStaticMarkup(
      createElement(Sheet, { ...props, open: true }),
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Regeln"');
    expect(html).toContain('aria-label="Regeln schließen"');
    expect(html).toContain('st-sheet');
    expect(
      renderToStaticMarkup(createElement(Sheet, { ...props, open: false })),
    ).toBe('');
  });

  it('announces questions as alertdialog with their description', () => {
    const html = renderToStaticMarkup(
      createElement(SheetShell, {
        open: true,
        onClose: () => {},
        label: 'Löschen?',
        role: 'alertdialog',
        describedBy: 'text',
        children: null,
      }),
    );
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-describedby="text"');
  });

  it('marks the current choice and focuses it first', () => {
    const html = renderToStaticMarkup(
      createElement(ChoiceSheet<'a' | 'b'>, {
        open: true,
        onClose: () => {},
        title: 'Sortieren',
        value: 'b',
        onChange: () => {},
        options: [
          { value: 'a', label: 'Titel' },
          { value: 'b', label: 'Dauer' },
        ],
      }),
    );
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    const selected = html.slice(html.indexOf('aria-checked="true"'));
    expect(selected).toContain('Dauer');
    expect(selected.slice(0, 60)).toContain('data-autofocus');
  });

  it('turns an action with a link into a download', () => {
    const html = renderToStaticMarkup(
      createElement(SheetAction, {
        icon: null,
        label: 'Als ZIP herunterladen',
        href: '/album.zip',
        download: 'Album.zip',
        onClick: () => {},
      }),
    );
    expect(html).toContain('<a href="/album.zip" download="Album.zip"');
  });

  it('is the only kind of menu: no system selects, no separate dialogs', () => {
    const fullScreens = [
      'FullscreenPlayer.tsx',
      'YearStory.tsx',
      'PartyScreen.tsx',
      'KaraokeStage.tsx',
      'Tour.tsx',
      'Sheet.tsx',
    ];
    for (const { file, source } of componentSources()) {
      expect(source, file).not.toMatch(/<select[\s>]/);
      if (!fullScreens.some((name) => file.endsWith(name))) {
        expect(source, file).not.toMatch(/\srole="dialog"/);
      }
    }
  });
});
