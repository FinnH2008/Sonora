import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoftSwap } from '../player/soft-swap.js';

interface FakeNode {
  content: string | null;
  connect: () => void;
}

function setup() {
  const targets: number[][] = [];
  const ctx = {
    currentTime: 0,
    createGain: () => {
      const calls: number[] = [];
      targets.push(calls);
      return {
        gain: {
          value: 0,
          setTargetAtTime: (value: number) => calls.push(value),
        },
        connect: () => undefined,
      };
    },
  };
  const make = (): FakeNode => ({ content: null, connect: () => undefined });
  const nodes: [FakeNode, FakeNode] = [make(), make()];
  const swap = new SoftSwap(
    ctx as unknown as BaseAudioContext,
    nodes as unknown as [AudioNode, AudioNode],
    make() as unknown as AudioNode,
    make() as unknown as AudioNode,
    0.02,
    (node) => {
      (node as unknown as FakeNode).content = null;
    },
  );
  const fill = (content: string) => {
    swap.swap((node) => {
      (node as unknown as FakeNode).content = content;
    });
  };
  return { nodes, targets, fill };
}

describe('SoftSwap', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('füllt den stillen Knoten, blendet über und leert danach den alten', () => {
    const { nodes, targets, fill } = setup();
    fill('Saal');
    expect(nodes.map((n) => n.content)).toEqual([null, 'Saal']);
    expect(targets).toEqual([[0], [1]]);
    vi.runAllTimers();
    fill('Kirche');
    // Solange der Saal noch ausklingt, bleibt sein Inhalt unangetastet.
    expect(nodes.map((n) => n.content)).toEqual(['Kirche', 'Saal']);
    vi.runAllTimers();
    expect(nodes.map((n) => n.content)).toEqual(['Kirche', null]);
  });

  it('nimmt beim schnellen Ziehen nur den letzten Wert', () => {
    const { nodes, fill } = setup();
    for (const step of ['1', '2', '3', '4']) fill(step);
    expect(nodes[1].content).toBe('1');
    vi.runAllTimers();
    expect(nodes[0].content).toBe('4');
  });
});

describe('Bitcrusher', () => {
  it('kommt als Datei, weil die Sicherheitsregel Skripte aus Blobs sperrt', () => {
    const engine = readFileSync(
      new URL('../player/effects-engine.ts', import.meta.url),
      'utf8',
    );
    const worklet = readFileSync(
      new URL('../../public/worklets/bitcrusher.js', import.meta.url),
      'utf8',
    );
    expect(engine).toContain("'/worklets/bitcrusher.js'");
    expect(engine).not.toContain('createObjectURL');
    expect(worklet).toContain(
      "registerProcessor('sonora-bitcrusher-processor'",
    );
  });
});
