import { describe, expect, it } from 'vitest';
import { resolvePlayerShortcut } from '../shortcuts.js';

describe('resolvePlayerShortcut', () => {
  it('maps plain keys to player actions on non-interactive targets', () => {
    const body = { tagName: 'BODY' };
    expect(resolvePlayerShortcut(' ', body)).toBe('toggle-play');
    expect(resolvePlayerShortcut('m', body)).toBe('toggle-mute');
    expect(resolvePlayerShortcut('M', body)).toBe('toggle-mute');
    expect(resolvePlayerShortcut('ArrowLeft', body)).toBe('seek-back');
    expect(resolvePlayerShortcut('ArrowRight', body)).toBe('seek-forward');
    expect(resolvePlayerShortcut('x', body)).toBeNull();
  });

  it('ignores keys typed into editable or interactive controls', () => {
    expect(resolvePlayerShortcut(' ', { tagName: 'INPUT' })).toBeNull();
    expect(resolvePlayerShortcut('m', { tagName: 'TEXTAREA' })).toBeNull();
    expect(resolvePlayerShortcut(' ', { tagName: 'BUTTON' })).toBeNull();
    expect(
      resolvePlayerShortcut('m', { tagName: 'DIV', isContentEditable: true }),
    ).toBeNull();
    expect(
      resolvePlayerShortcut('ArrowLeft', {
        tagName: 'DIV',
        getAttribute: (name: string) => (name === 'role' ? 'slider' : null),
      }),
    ).toBeNull();
  });

  it('maps ? to open-shortcuts-help outside editable or interactive targets', () => {
    const body = { tagName: 'BODY' };
    expect(resolvePlayerShortcut('?', body)).toBe('open-shortcuts-help');
    expect(resolvePlayerShortcut('?', { tagName: 'INPUT' })).toBeNull();
    expect(resolvePlayerShortcut('?', { tagName: 'TEXTAREA' })).toBeNull();
    expect(resolvePlayerShortcut('?', { tagName: 'BUTTON' })).toBeNull();
    expect(
      resolvePlayerShortcut('?', { tagName: 'DIV', isContentEditable: true }),
    ).toBeNull();
    expect(
      resolvePlayerShortcut('?', {
        tagName: 'DIV',
        getAttribute: (name: string) => (name === 'role' ? 'combobox' : null),
      }),
    ).toBeNull();
  });

  it('treats a missing target as non-interactive', () => {
    expect(resolvePlayerShortcut(' ', null)).toBe('toggle-play');
    expect(resolvePlayerShortcut('?', null)).toBe('open-shortcuts-help');
  });
});
