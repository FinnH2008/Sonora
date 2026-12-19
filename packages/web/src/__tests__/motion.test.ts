import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  cancelCoverFlight,
  COVER_FLIGHT_MAX_WAIT_MS,
  launchCoverFlight,
  peekCoverFlightKey,
  PLAYER_COVER_FLIGHT,
} from '../components/CoverFlight.js';
import {
  MOTION,
  PlayPauseIcon,
  TabPanelTransition,
} from '../components/MotionPrimitives.js';
import { Tabs } from '../design-system/components.js';
import { StudioMobileBottomTabs } from '../features/shell/StudioShellChrome.js';

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const readSource = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Bewegungssystem', () => {
  it('mirrors custom curves and durations between CSS and MOTION', () => {
    expect(css).toContain('--sn-ease-spring: linear(');
    expect(css).toContain('--sn-ease-glide: cubic-bezier(0.16, 1, 0.3, 1)');
    expect(css).toContain('--sn-duration-slow: 360ms');
    expect(MOTION.easeGlide).toEqual([0.16, 1, 0.3, 1]);
    expect(MOTION.easeOut).toEqual([0.22, 1, 0.36, 1]);
    expect(MOTION.duration.slow).toBeCloseTo(0.36);
    for (const spring of [MOTION.glide, MOTION.pop, MOTION.sheet]) {
      expect(spring.type).toBe('spring');
      expect(spring.stiffness).toBeGreaterThan(0);
      expect(spring.damping).toBeGreaterThan(0);
    }
  });

  it('honours reduced motion globally and for press feedback', () => {
    expect(readSource('../main.tsx')).toContain(
      '<MotionConfig reducedMotion="user">',
    );
    const reduce = css.slice(
      css.indexOf('@media (prefers-reduced-motion: reduce)'),
    );
    expect(reduce).toContain('--sn-duration-slow: 0ms');
    for (const selector of [
      '.sn-icon-btn:active',
      '.sn-filter-pill:active',
      '.sn-cover-card:active',
    ]) {
      expect(reduce).toContain(selector);
    }
    // Druckgefühl nur, wenn Bewegung erlaubt ist.
    const press = css.slice(css.indexOf('/* Druckgefühl'));
    expect(press.slice(0, 120)).toContain(
      '@media (prefers-reduced-motion: no-preference)',
    );
  });

  it('animates only transform and opacity in its keyframes', () => {
    for (const name of [
      'sn-pop-in',
      'sn-card-in',
      'sn-sheet-up',
      'sn-toast-in',
      'sn-heart-pop',
    ]) {
      const start = css.indexOf(`@keyframes ${name} {`);
      expect(start).toBeGreaterThan(-1);
      const body = css.slice(start, css.indexOf('\n}\n', start));
      const properties = Array.from(
        body.matchAll(/^\s+([a-z-]+):/gm),
        (m) => m[1],
      );
      expect(properties.length).toBeGreaterThan(0);
      for (const property of properties) {
        expect(['transform', 'opacity']).toContain(property);
      }
    }
    expect(css).not.toContain('filter: blur');
  });

  it('renders the tab bar with a gliding lens and a closed tray', () => {
    const html = renderToStaticMarkup(
      createElement(StudioMobileBottomTabs, {
        moreNavItems: [],
        activeNav: 'radio',
        onNavigate: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="tabbar-lens"');
    expect(html).toContain('sn-tabbar-lens');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="menu"');
    expect(css).toContain('.sn-tabbar-lens-track');
    expect(css).toContain('.sn-more-tray');
  });

  it('renders exactly one gliding underline for the selected tab', () => {
    const html = renderToStaticMarkup(
      createElement(Tabs, {
        ariaLabel: 'Ansicht',
        activeId: 'b',
        onChange: () => undefined,
        items: [
          { id: 'a', label: 'Alben' },
          { id: 'b', label: 'Titel' },
          { id: 'c', label: 'Ordner' },
        ],
      }),
    );
    expect(html.match(/sn-tab-underline/g)).toHaveLength(1);
    expect(css).toContain('.sn-tab-underline');
    expect(css).toContain('.sn-sidebar-marker');
    expect(readSource('../features/shell/StudioShellChrome.tsx')).toContain(
      'layoutId="sn-sidebar-marker"',
    );
  });

  it('morphs play and pause without losing the accessible icon', () => {
    const playing = renderToStaticMarkup(
      createElement(PlayPauseIcon, { isPlaying: true }),
    );
    const paused = renderToStaticMarkup(
      createElement(PlayPauseIcon, { isPlaying: false }),
    );
    expect(playing).toContain('<svg');
    expect(paused).toContain('ml-0.5');
    expect(playing).not.toEqual(paused);
  });

  it('keeps panel transitions content-first for every direction', () => {
    for (const direction of ['forward', 'back', 'fade', 'none'] as const) {
      const html = renderToStaticMarkup(
        createElement(TabPanelTransition, {
          activeKey: direction,
          direction,
          children: createElement('p', null, 'Inhalt'),
        }),
      );
      expect(html).toContain('Inhalt');
    }
  });

  it('staggers list rows and cards only for the first screenful', () => {
    expect(css).toContain('.sn-list-reveal > li:nth-child(n + 17)');
    expect(css).toContain('.sn-card-enter:nth-child(n + 13)');
    expect(readSource('../design-system/components.tsx')).toContain(
      'className="sn-list-reveal space-y-0.5"',
    );
  });
});

describe('Cover-Flug', () => {
  it('ignores missing sources and can be cancelled', () => {
    launchCoverFlight('album-1', null);
    expect(peekCoverFlightKey()).toBeNull();
    cancelCoverFlight();
    expect(peekCoverFlightKey()).toBeNull();
    expect(COVER_FLIGHT_MAX_WAIT_MS).toBeGreaterThan(400);
    expect(PLAYER_COVER_FLIGHT).toBe('player-cover');
  });

  it('is wired from grid and mini player to their targets', () => {
    const albums = readSource('../features/catalog/AlbumsView.tsx');
    expect(albums).toContain('launchCoverFlight(');
    expect(albums).toContain('useCoverFlightTarget<HTMLDivElement>(');
    const mini = readSource('../features/player/MiniPlayer.tsx');
    expect(mini).toContain('launchCoverFlight(PLAYER_COVER_FLIGHT');
    const fullscreen = readSource('../features/player/FullscreenPlayer.tsx');
    expect(fullscreen).toContain('ref={stageCoverRef}');
    expect(fullscreen).toContain('sn-follow-in');
  });
});
