import {
  BUILT_IN_TEN_BAND_EQ_PRESETS,
  type BuiltInAudioPresetId,
  getBuiltInAudioPresetEntry,
  TEN_BAND_EQ_FREQUENCIES,
} from '@sonora/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { matchesEqPreset } from '../features/player/EffectsStudioPanel.js';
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
  mapInteractiveEqDragToParameters,
  resolveEffectiveGraphSpec,
  resolveInteractiveEqNode,
} from '../player/effects-engine.js';
import { FILTER_WORLDS, resolveFilterWorld } from '../studio/filter-worlds.js';
import { pointToSoundField } from '../studio/SoundPuck.js';
import {
  pickKaraokeLines,
  resolveWorldVisual,
} from '../studio/world-visual.js';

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
        tint: '#ffffff',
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

describe('Klang-Labor', () => {
  it('erkennt die passende Equalizer-Vorlage', () => {
    const bass = BUILT_IN_TEN_BAND_EQ_PRESETS.find(
      (preset) => preset.id === 'bass-punch',
    );
    const flat = BUILT_IN_TEN_BAND_EQ_PRESETS.find(
      (preset) => preset.id === 'flat',
    );
    if (!bass || !flat) throw new Error('Vorlage fehlt');
    const eq = {
      enabled: true,
      preampDb: bass.preampDb,
      bands: [...bass.bands],
    };
    expect(matchesEqPreset(bass, eq)).toBe(true);
    expect(matchesEqPreset(flat, eq)).toBe(false);
    expect(matchesEqPreset(bass, { ...eq, enabled: false })).toBe(false);
    expect(matchesEqPreset(flat, { ...eq, enabled: false })).toBe(true);
  });

  it('stellt jeden prägenden Regler einer Filterwelt bereit', () => {
    for (const world of FILTER_WORLDS) {
      const keys = getBuiltInAudioPresetEntry(
        world.presetId,
      ).parameterSpecs.map((spec) => spec.key);
      if (world.heroParameter === null) expect(keys).toEqual([]);
      else expect(keys).toContain(world.heroParameter);
    }
  });

  it('trifft mit dem Klangpunkt genau die Werte unter dem Finger', () => {
    const rect = { left: 100, top: 200, width: 200, height: 200 };
    expect(pointToSoundField(200, 300, rect)).toEqual({
      normX: 0.5,
      normY: 0.5,
    });
    expect(pointToSoundField(0, 900, rect)).toEqual({ normX: 0, normY: 1 });
    // Hin- und Rückweg: Punkt setzen, Filterwert lesen, Punkt bleibt stehen.
    for (const world of FILTER_WORLDS) {
      if (world.presetId === 'off') continue;
      const entry = getBuiltInAudioPresetEntry(world.presetId);
      const mapped = mapInteractiveEqDragToParameters(world.presetId, 0.5, 0.5);
      const definition = {
        ...entry.defaultDefinition,
        parameters: {
          ...entry.defaultDefinition.parameters,
          ...mapped.updates,
        },
      };
      const node = resolveInteractiveEqNode(
        definition,
        resolveEffectiveGraphSpec(definition),
      );
      expect(node.normX).toBeCloseTo(0.5, 1);
      expect(node.normY).toBeCloseTo(0.5, 1);
    }
  });
});

describe('Bild der Filterwelten', () => {
  const visualOf = (
    presetId: BuiltInAudioPresetId,
    parameters: Record<string, number> = {},
  ) => {
    const base = getBuiltInAudioPresetEntry(presetId).defaultDefinition;
    const definition = {
      ...base,
      parameters: { ...base.parameters, ...parameters },
    };
    return resolveWorldVisual(
      resolveFilterWorld(presetId).motion,
      resolveEffectiveGraphSpec(definition),
    );
  };

  it('bleibt für jede Welt in einem darstellbaren Bereich', () => {
    for (const world of FILTER_WORLDS) {
      const visual = visualOf(world.presetId);
      expect(visual.amount).toBeGreaterThanOrEqual(0);
      expect(visual.amount).toBeLessThanOrEqual(1);
      // Schneller als dreimal pro Sekunde darf nichts blinken.
      expect(visual.cycleSec).toBeGreaterThanOrEqual(0.33);
      if (world.presetId !== 'off') expect(visual.amount).toBeGreaterThan(0);
    }
  });

  it('kreist im Tempo des Klangs und schlägt mit mehr Bass weiter aus', () => {
    expect(visualOf('8d-audio', { rotationHz: 0.25 }).cycleSec).toBeCloseTo(4);
    expect(visualOf('bass-boost', { lowShelfGainDb: 12 }).amount).toBeCloseTo(
      1,
    );
    expect(visualOf('bass-boost', { lowShelfGainDb: 2 }).amount).toBeLessThan(
      0.3,
    );
    expect(visualOf('underwater', { lowpassHz: 250 }).amount).toBeGreaterThan(
      visualOf('underwater', { lowpassHz: 1100 }).amount,
    );
  });

  it('zeigt auf der Karaoke-Bühne die aktuelle und die nächsten Zeilen', () => {
    const lines = ['eins', 'zwei', ' ', 'vier'].map((text) => ({ text }));
    expect(pickKaraokeLines(lines, 1)).toEqual([
      { key: 1, text: 'zwei', isActive: true },
      { key: 2, text: '…', isActive: false },
      { key: 3, text: 'vier', isActive: false },
    ]);
    expect(pickKaraokeLines(lines, -1)[0]?.isActive).toBe(false);
    expect(pickKaraokeLines([], 0)).toEqual([]);
  });
});
