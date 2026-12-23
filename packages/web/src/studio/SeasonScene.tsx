import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { readPulse } from './audio-pulse.js';
import {
  burst,
  createFlakes,
  MAX_SPARKS,
  moveFlake,
  moveSparks,
  type Season,
  seasonFor,
  type Spark,
} from './season-model.js';
import { useUiPrefs } from './ui-prefs.js';

const PREVIEW_EVENT = 'sonora:season-preview';
const PREVIEW_MS = 12_000;
const RECHECK_MS = 60_000;
/** Ohne Musik steigt nur hin und wieder etwas auf. */
const IDLE_BURST_SEC = 5;

export function previewSeason(season: Season): void {
  window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: season }));
}

function useSeason(): Season | null {
  const { seasonalEffects } = useUiPrefs();
  const [today, setToday] = useState(() => seasonFor(new Date()));
  const [preview, setPreview] = useState<Season | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setToday(seasonFor(new Date()));
    }, RECHECK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    let timer = 0;
    const show = (event: Event) => {
      const detail: unknown = (event as CustomEvent<unknown>).detail;
      if (detail !== 'snow' && detail !== 'fireworks') return;
      window.clearTimeout(timer);
      setPreview(detail);
      timer = window.setTimeout(() => {
        setPreview(null);
      }, PREVIEW_MS);
    };
    window.addEventListener(PREVIEW_EVENT, show);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(PREVIEW_EVENT, show);
    };
  }, []);
  return preview ?? (seasonalEffects ? today : null);
}

/** Schnee zu Weihnachten, Feuerwerk zu Silvester, beides im Takt der Musik. */
export function SeasonScene() {
  const season = useSeason();
  const reduceMotion = useReducedMotion() ?? false;
  if (!season || reduceMotion) return null;
  return <SeasonCanvas key={season} season={season} />;
}

function SeasonCanvas({ season }: { season: Season }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    let width = 0;
    let height = 0;
    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const flakes = createFlakes(
      Math.min(150, Math.round((width * height) / 7000)),
    );
    let sparks: Spark[] = [];
    let lastBeat = 0;
    let sinceBurst = IDLE_BURST_SEC;

    const isLight = () => canvas.closest('[data-theme="light"]') !== null;

    const paintSnow = (seconds: number, timeSec: number) => {
      ctx.fillStyle = isLight() ? '#9db4cf' : '#ffffff';
      const bass = readPulse('--st-bass');
      for (const flake of flakes) {
        moveFlake(flake, seconds, timeSec, bass);
        ctx.globalAlpha = 0.25 + (flake.radius / 3.4) * 0.5;
        ctx.beginPath();
        ctx.arc(
          flake.x * width,
          flake.y * height,
          flake.radius,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const paintFireworks = (seconds: number) => {
      const beat = readPulse('--st-beat');
      sinceBurst += seconds;
      const isHit = beat > 0.3 && beat > lastBeat + 0.08 && sinceBurst > 0.4;
      lastBeat = beat;
      if (
        (isHit || sinceBurst > IDLE_BURST_SEC) &&
        sparks.length < MAX_SPARKS
      ) {
        sinceBurst = 0;
        sparks.push(
          ...burst(
            width * (0.12 + Math.random() * 0.76),
            height * (0.1 + Math.random() * 0.4),
            isHit ? beat : 0.35,
            Math.random() * 360,
          ),
        );
      }
      sparks = moveSparks(sparks, seconds);
      ctx.globalCompositeOperation = isLight() ? 'source-over' : 'lighter';
      ctx.lineCap = 'round';
      for (const spark of sparks) {
        const left = 1 - spark.age / spark.life;
        ctx.globalAlpha = left ** 1.5;
        ctx.strokeStyle = `hsl(${spark.hue.toFixed(0)} 95% ${(58 + left * 24).toFixed(0)}%)`;
        ctx.lineWidth = 1 + left * 2;
        ctx.beginPath();
        ctx.moveTo(spark.x, spark.y);
        ctx.lineTo(spark.x - spark.vx * 0.09, spark.y - spark.vy * 0.09);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, width, height);
      if (season === 'snow') paintSnow(seconds, now / 1000);
      else paintFireworks(seconds);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
    };
  }, [season]);
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-season={season}
      className="st-season pointer-events-none fixed inset-0 h-full w-full"
    />
  );
}
