import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = fs
  .readdirSync(source, { recursive: true, encoding: 'utf8' })
  .filter((file) => !file.includes('__tests__'))
  .map((file) => ({ file, text: read(file) }));

function read(file: string): string {
  return /\.(css|tsx)$/.test(file)
    ? fs.readFileSync(path.join(source, file), 'utf8')
    : '';
}

const USES_PULSE = /var\(--st-(level|bass|beat)\b/;

describe('Audio-Puls', () => {
  it('erreicht jede Regel, die sich im Takt bewegt', () => {
    const marked = files
      .filter(({ file }) => file.endsWith('.tsx'))
      .flatMap(({ text }) =>
        [...text.matchAll(/st-pulse ([^"'`]*)/g)].flatMap(([, names]) =>
          (names ?? '').split(/\s+/),
        ),
      );
    const missed = files
      .filter(({ file }) => file.endsWith('.css'))
      .flatMap(({ text }) =>
        [
          ...text
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .matchAll(/([^{};]+)\{([^{}]*)\}/g),
        ]
          .filter(([, , rules]) => USES_PULSE.test(rules ?? ''))
          .map(([, selector]) => (selector ?? '').trim()),
      )
      .filter(
        (selector) =>
          !marked.some((name) => name && selector.includes(`.${name}`)),
      );
    expect(marked.length).toBeGreaterThan(20);
    expect(missed).toEqual([]);
  });

  it('erreicht jedes Bauteil, das sich im Takt bewegt', () => {
    const missed = files
      .filter(({ file }) => file.endsWith('.tsx'))
      .filter(({ text }) => {
        const uses = text.match(new RegExp(USES_PULSE, 'g')) ?? [];
        const targets = text.match(/st-pulse /g) ?? [];
        return uses.length > targets.length;
      })
      .map(({ file }) => file);
    expect(missed).toEqual([]);
  });
});
