import { readFileSync } from 'node:fs';
import {
  BUILT_IN_AUDIO_PRESETS,
  getBuiltInAudioPresetEntry,
  TEN_BAND_EQ_FREQUENCIES,
} from '@sonora/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { computeProfileThumbPath } from '../features/player/EffectsStudioPanel.js';
import {
  dbToNorm,
  EqCurveStage,
  frequencyToNorm,
  normToDb,
  resolveBandGainForTarget,
  sampleCombinedResponseDb,
  STAGE_DB_RANGE,
} from '../features/player/EqCurveStage.js';
import {
  DEFAULT_TEN_BAND_EQ_STATE,
  resolveEffectiveGraphSpec,
} from '../player/effects-engine.js';

const flatSpec = resolveEffectiveGraphSpec(
  getBuiltInAudioPresetEntry('off').defaultDefinition,
);

describe('Klangbühne (EqCurveStage)', () => {
  it('maps frequencies logarithmically from 20 Hz to 20 kHz', () => {
    expect(frequencyToNorm(20)).toBeCloseTo(0);
    expect(frequencyToNorm(20000)).toBeCloseTo(1);
    expect(frequencyToNorm(632)).toBeCloseTo(0.5, 1);
    expect(frequencyToNorm(5)).toBe(0);
    const positions = TEN_BAND_EQ_FREQUENCIES.map(frequencyToNorm);
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i]).toBeGreaterThan(positions[i - 1] ?? 0);
    }
  });

  it('round-trips dB through the vertical scale and clamps outliers', () => {
    expect(dbToNorm(STAGE_DB_RANGE.max)).toBe(0);
    expect(dbToNorm(STAGE_DB_RANGE.min)).toBe(1);
    expect(dbToNorm(0)).toBeCloseTo(0.5);
    for (const db of [-12, -3.5, 0, 6, 12]) {
      expect(normToDb(dbToNorm(db))).toBeCloseTo(db);
    }
    expect(dbToNorm(40)).toBe(0);
    expect(normToDb(2)).toBe(STAGE_DB_RANGE.min);
  });

  it('keeps the contribution of other stages when dragging a band', () => {
    // Profil senkt an der Bandmitte um 4 dB, Band selbst steht auf +2 dB.
    expect(
      resolveBandGainForTarget({
        targetDb: 3,
        combinedDbAtBand: -2,
        currentBandDb: 2,
      }),
    ).toBe(7);
    // Auf halbe dB gerundet und auf ±12 dB begrenzt.
    expect(
      resolveBandGainForTarget({
        targetDb: 1.26,
        combinedDbAtBand: 0,
        currentBandDb: 0,
      }),
    ).toBe(1.5);
    expect(
      resolveBandGainForTarget({
        targetDb: 15,
        combinedDbAtBand: -10,
        currentBandDb: 0,
      }),
    ).toBe(12);
  });

  it('samples a flat curve for the original sound and reacts to bands', () => {
    const flat = sampleCombinedResponseDb(flatSpec, DEFAULT_TEN_BAND_EQ_STATE);
    expect(flat.length).toBe(64);
    expect(Math.max(...flat.map(Math.abs))).toBeLessThan(0.01);

    const boosted = sampleCombinedResponseDb(flatSpec, {
      enabled: true,
      preampDb: 0,
      bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 9],
    });
    expect(boosted[boosted.length - 2] ?? 0).toBeGreaterThan(4);
    expect(boosted[0] ?? 0).toBeCloseTo(0, 1);
  });

  it('renders accessible band sliders, the live dot and the profile label', () => {
    const html = renderToStaticMarkup(
      createElement(EqCurveStage, {
        spec: flatSpec,
        tenBandEq: DEFAULT_TEN_BAND_EQ_STATE,
        isPlaying: true,
        isBypassed: false,
        profileLabel: 'Original',
        sampleSpectrumBars: () => new Float32Array(40),
        onSetBand: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="eq-curve-stage"');
    expect(html).toContain('sn-live-dot--on');
    expect(html).toContain('Original');
    // Die Punkte erscheinen erst nach dem Messen der Größe im Browser.
    expect(html).not.toContain('role="slider"');
  });
});

describe('Klangprofile', () => {
  it('draws a deterministic, distinct mini curve per profile', () => {
    const paths = BUILT_IN_AUDIO_PRESETS.map((entry) =>
      computeProfileThumbPath(entry.presetId),
    );
    for (const path of paths) {
      expect(path.startsWith('M')).toBe(true);
      expect(path).not.toContain('NaN');
    }
    expect(computeProfileThumbPath('slowed-reverb')).toBe(paths[1]);
    expect(computeProfileThumbPath('off')).not.toBe(
      computeProfileThumbPath('slowed-reverb'),
    );
  });

  it('shows short German names instead of truncated tiles and tag chips', () => {
    const source = readFileSync(
      new URL('../features/player/EffectsStudioPanel.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain('{meta.shortLabel}');
    expect(source).toContain('layoutId={`sn-profile-marker-');
    expect(source).toContain('<EqCurveStage');
    expect(source).not.toContain('Klangprofil wählen');
    expect(source).not.toContain('{meta.badge}');
    expect(source).not.toContain('spectrumCanvasRef');
  });
});
