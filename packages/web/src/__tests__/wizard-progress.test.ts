import { describe, expect, it } from 'vitest';
import {
  clearWizardStep,
  loadWizardStep,
  saveWizardStep,
} from '../features/setup/wizard-progress.js';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe('Fortschritt der Ersteinrichtung', () => {
  it('resumes only steps after the admin account exists', () => {
    const storage = memoryStorage();
    expect(loadWizardStep(storage)).toBeNull();
    saveWizardStep(4, storage);
    expect(loadWizardStep(storage)).toBe(4);
    saveWizardStep(2, storage);
    expect(loadWizardStep(storage)).toBeNull();
  });

  it('forgets the step once setup is finished and survives broken storage', () => {
    const storage = memoryStorage();
    saveWizardStep(5, storage);
    clearWizardStep(storage);
    expect(loadWizardStep(storage)).toBeNull();

    const broken = {
      getItem: () => {
        throw new DOMException('blocked');
      },
      setItem: () => {
        throw new DOMException('blocked');
      },
      removeItem: () => undefined,
    };
    expect(() => {
      saveWizardStep(3, broken);
    }).not.toThrow();
    expect(loadWizardStep(broken)).toBeNull();
  });
});

describe('Ordnerliste der Ersteinrichtung', () => {
  it('lists connected folders and folders with music first', async () => {
    const { sortRootsByMusic } =
      await import('../features/setup/MountDiscoveryStep.js');
    const root = (id: string, audioFileCount: number, libraryId?: string) => ({
      id,
      label: id,
      path: `/${id}`,
      source: 'system_mount' as const,
      exists: true,
      readable: true,
      errorCode: null,
      directAudioFileCount: audioFileCount,
      audioFileCount,
      alreadyRegisteredLibraryId: libraryId ?? null,
    });
    expect(
      sortRootsByMusic([
        root('leer', 0),
        root('musik', 23),
        root('verbunden', 5, 'lib-1'),
      ]).map((r) => r.id),
    ).toEqual(['verbunden', 'musik', 'leer']);
  });
});
