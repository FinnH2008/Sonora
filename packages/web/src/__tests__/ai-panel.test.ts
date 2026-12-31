import type { AdminAiResponse } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  describeAi,
  formatGigabytes,
  listModelChoices,
  modelLabel,
} from '../features/admin/ai-model.js';

const ai: AdminAiResponse = {
  enabled: true,
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'gemma4:e2b',
  timeoutMs: 120_000,
  hasApiKey: false,
  thoroughness: 'auto',
  keepAwake: 'short',
  engine: { kind: 'ollama', version: '0.40.0' },
  models: [
    { name: 'gemma4:e2b', sizeBytes: 4_587_156_505 },
    { name: 'mistral:latest', sizeBytes: 4_100_000_000 },
  ],
  awake: false,
  download: null,
  problem: null,
};
const face = (
  changes: Partial<AdminAiResponse>,
  seconds: number | null = null,
  isStandalone = false,
) => describeAi({ ...ai, ...changes }, seconds, isStandalone);

describe('KI in der Verwaltung', () => {
  it('lets the eye say what is going on, most urgent first', () => {
    expect(face({ enabled: false }).mood).toBe('off');
    expect(face({}).title).toBe('Bereit');
    expect(face({ awake: true }).title).toBe('Hellwach');
    expect(face({ download: { percent: 43 } })).toMatchObject({
      mood: 'loading',
      title: 'Gemma 4 E2B wird geladen',
      percent: 43,
    });
    expect(face({ problem: 'Kein Platz.' })).toMatchObject({
      mood: 'trouble',
      text: 'Kein Platz.',
    });
    expect(face({ awake: true }, 1)).toMatchObject({
      mood: 'thinking',
      title: 'Antwort wird berechnet',
      text: 'Seit 1 Sekunde',
    });
    // Das Laden von einer langsamen Platte ist kein Nachdenken.
    expect(face({}, 5).title).toBe('Wird geladen');
  });

  it('tells how big the download gets before anyone turns the AI on', () => {
    expect(face({ enabled: false }).text).not.toContain('GB');
    expect(face({ enabled: false, models: [] }).text).toBe(
      'Beim Einschalten lädt Sonora Gemma 4 E2B, einmalig 4,6 GB.',
    );
  });

  it('helps where Ollama is missing, in the app and on a server', () => {
    const engine = { kind: 'unreachable', version: null } as const;
    expect(face({ engine }).text).toContain('sonora-ollama');
    expect(face({ engine }, null, true).text).toContain('auf diesem Rechner');
  });

  it('lists tested models first, then what else is on the server', () => {
    const choices = listModelChoices(ai);
    expect(choices.map(({ name }) => name)).toEqual([
      'gemma4:e2b',
      'qwen3:4b-instruct',
      'gemma4:e4b',
      'mistral:latest',
    ]);
    // Das Modell in Gebrauch lässt sich nicht löschen.
    expect(choices.map(({ isRemovable }) => isRemovable)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    expect(choices.map(({ canDownload }) => canDownload)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    // Ollama nennt „mistral“ von sich aus „mistral:latest“.
    expect(listModelChoices({ ...ai, model: 'mistral' })).toHaveLength(4);
    expect(listModelChoices({ ...ai, model: 'eigenes:1' }).at(-1)?.name).toBe(
      'eigenes:1',
    );
  });

  it('shows only own models on servers that are not Ollama', () => {
    const choices = listModelChoices({
      ...ai,
      engine: { kind: 'other', version: null },
      models: [{ name: 'eigenes', sizeBytes: null }],
      model: 'eigenes',
    });
    expect(choices).toHaveLength(1);
    expect(choices[0]?.isRemovable).toBe(false);
  });

  it('writes names and sizes the way people say them', () => {
    expect(modelLabel('gemma4:e2b')).toBe('Gemma 4 E2B');
    expect(modelLabel('mistral')).toBe('mistral');
    expect(formatGigabytes(4_587_156_505)).toBe('4,6 GB');
    expect(formatGigabytes(48_000_000)).toBe('48 MB');
  });
});
