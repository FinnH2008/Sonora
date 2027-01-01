import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_UI_PREFS, parseUiPrefs } from '../prefs.js';
import { colorMenuEntries } from '../studio/ColorMenu.js';
import type { MoreSheetProps } from '../studio/MoreSheet.js';
import { closingSwipe } from '../studio/swipe-close.js';

function props(overrides: Partial<MoreSheetProps> = {}): MoreSheetProps {
  return {
    open: true,
    onClose: vi.fn(),
    user: {
      id: 'u1',
      username: 'finn',
      roleName: 'admin',
      libraryAccessMode: 'all',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    isAdmin: true,
    activeNav: 'overview',
    radioLive: false,
    partyLive: false,
    theme: 'dark',
    onToggleTheme: vi.fn(),
    onNavigate: vi.fn(),
    onOpenSpeakers: vi.fn(),
    onOpenCommandPalette: vi.fn(),
    onOpenShortcuts: vi.fn(),
    onStartTour: vi.fn(),
    isSyncing: false,
    onQuickSync: vi.fn(),
    onLogout: vi.fn(),
    ...overrides,
  };
}

const quiet = { radioName: null, speakerName: null };

describe('Menü „Farbe“', () => {
  it('trennt Hören und Einrichten, nichts steht doppelt', () => {
    const listen = colorMenuEntries('listen', props(), quiet).map((e) => e.id);
    const setup = colorMenuEntries('setup', props(), quiet).map((e) => e.id);
    expect(listen).toEqual([
      'radio',
      'spoken',
      'jam',
      'speakers',
      'alarm',
      'history',
    ]);
    expect(setup).toEqual([
      'account',
      'admin',
      'help',
      'news',
      'sync',
      'tour',
      'theme',
      'search',
      'keys',
      'logout',
    ]);
  });

  it('zeigt Mitgliedern weder Verwaltung noch Abgleich', () => {
    const setup = colorMenuEntries(
      'setup',
      props({ isAdmin: false }),
      quiet,
    ).map((e) => e.id);
    expect(setup).not.toContain('admin');
    expect(setup).not.toContain('sync');
  });

  it('schreibt nur an, was wirklich läuft', () => {
    const notes = (radioName: string | null, partyLive: boolean) =>
      colorMenuEntries('listen', props({ partyLive }), {
        radioName,
        speakerName: null,
      }).flatMap((e) => (e.note ? [e.id] : []));
    expect(notes(null, false)).toEqual([]);
    expect(notes('Deutschlandfunk', true)).toEqual(['radio', 'jam']);
  });

  it('schließt vor dem Wechsel und öffnet Lautsprecher als Blatt', () => {
    const given = props();
    const entries = colorMenuEntries('listen', given, quiet);
    entries.find((e) => e.id === 'speakers')?.run();
    expect(given.onClose).toHaveBeenCalledOnce();
    expect(given.onOpenSpeakers).toHaveBeenCalledOnce();
    expect(given.onNavigate).not.toHaveBeenCalled();
  });

  it('ist voreingestellt, „klassisch“ bleibt gemerkt', () => {
    expect(DEFAULT_UI_PREFS.look).toBe('neu');
    expect(DEFAULT_UI_PREFS.lookChosen).toBe(false);
    // The former menu switch carries over to the one look switch.
    expect(parseUiPrefs({ menuLook: 'klassisch' }).look).toBe('klassisch');
    expect(parseUiPrefs({ look: 'neu', menuLook: 'klassisch' }).look).toBe(
      'neu',
    );
    expect(parseUiPrefs({ look: 'bunt' }).look).toBe('neu');
  });
});

describe('Wischen zum Schließen', () => {
  it('braucht Kraft: weit oder schnell', () => {
    expect(closingSwipe({ dx: 0, dy: 40, ms: 60 })).toBeNull();
    expect(closingSwipe({ dx: 0, dy: 90, ms: 600 })).toBeNull();
    expect(closingSwipe({ dx: 0, dy: 90, ms: 100 })).toBe('down');
    expect(closingSwipe({ dx: 0, dy: 160, ms: 900 })).toBe('down');
    expect(closingSwipe({ dx: 0, dy: -160, ms: 300 })).toBe('up');
  });

  it('lässt Wischen zur Seite in Ruhe', () => {
    expect(closingSwipe({ dx: 200, dy: 130, ms: 200 })).toBeNull();
  });
});
