import { Cover } from '../../design-system/components.js';
import type { ArtworkTintPreset } from '../../design-system/theme.js';

export interface VinylTurntableStageProps {
  title: string;
  subtitle: string;
  coverSrc: string | null;
  tint: ArtworkTintPreset;
  isPlaying: boolean;
  accentHex?: string | undefined;
}

export function VinylTurntableStage({
  title,
  subtitle,
  coverSrc,
  tint,
  isPlaying,
  accentHex,
}: VinylTurntableStageProps) {
  return (
    <div
      role="region"
      aria-label={`Plattenspieler-Ansicht für ${title} — ${isPlaying ? 'Wiedergabe aktiv' : 'pausiert'}`}
      className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[28px] border border-[var(--sn-border-strong)] bg-[var(--sn-bg-surface)] p-4 sm:p-5 select-none"
    >
      {/* Subtle brushed plinth glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background:
            'radial-gradient(circle at 46% 52%, var(--sn-art-tint) 0%, transparent 72%)',
        }}
      />

      {/* Platter outer rim */}
      <div
        aria-hidden="true"
        className="relative z-10 flex aspect-square h-[88%] max-h-[88%] items-center justify-center rounded-full border border-[var(--sn-border-strong)] bg-black/80 p-2 shadow-[0_18px_50px_rgba(0,0,0,0.5)]"
      >
        {/* Spinning Vinyl Disc */}
        <div
          className={`sn-vinyl-spin ${!isPlaying ? 'sn-vinyl-spin--paused' : ''} relative flex h-full w-full items-center justify-center rounded-full`}
          style={{
            background:
              'repeating-radial-gradient(circle at center, #0e0e11 0px, #0e0e11 2px, #191920 3px, #121216 5px)',
            boxShadow:
              'inset 0 0 0 1px rgba(255,255,255,0.08), inset 0 0 28px rgba(0,0,0,0.85)',
          }}
        >
          {/* Specular turntable light wedge */}
          <div
            className="pointer-events-none absolute inset-0 rounded-full opacity-30"
            style={{
              background:
                'conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.22) 22deg, transparent 58deg, transparent 185deg, rgba(255,255,255,0.16) 210deg, transparent 250deg)',
            }}
          />

          {/* Center label outer trim */}
          <div
            className="relative z-10 flex h-[43%] w-[43%] items-center justify-center overflow-hidden rounded-full border-2 shadow-inner"
            style={{
              borderColor: accentHex ?? 'var(--sn-accent)',
            }}
          >
            <Cover
              title={title}
              subtitle={subtitle}
              src={coverSrc}
              tint={tint}
              size="fill"
              className="border-0 rounded-full"
            />
            {/* Center spindle pin */}
            <span className="pointer-events-none absolute h-3.5 w-3.5 rounded-full border border-white/40 bg-zinc-200 shadow" />
          </div>
        </div>
      </div>

      {/* Pivoted Tonearm (Decorative) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-4 right-5 z-20 origin-[16px_16px] transition-transform duration-700 ease-out ${
          isPlaying ? 'rotate-[24deg]' : 'rotate-[2deg]'
        }`}
      >
        {/* Tonearm pivot housing */}
        <div className="relative h-8 w-8 rounded-full border border-[var(--sn-border-strong)] bg-zinc-800 shadow-lg flex items-center justify-center">
          <span className="h-3 w-3 rounded-full bg-zinc-300" />
          {/* Arm shaft */}
          <div className="absolute top-6 left-1/2 -translate-x-1/2 h-28 sm:h-32 w-1.5 rounded-full bg-gradient-to-b from-zinc-200 via-zinc-400 to-zinc-600 shadow" />
          {/* Headshell / Cartridge */}
          <div
            className="absolute top-[7.8rem] sm:top-[8.7rem] left-1/2 -translate-x-1/2 -rotate-[18deg] h-5 w-3 rounded-sm border border-white/25 bg-zinc-900 shadow-md"
            style={{
              borderBottomColor: accentHex ?? 'var(--sn-accent)',
              borderBottomWidth: '2px',
            }}
          />
        </div>
      </div>

      {/* Subtle RPM badge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-3 left-4 z-20 rounded-full border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-glass)] px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-[var(--sn-text-secondary)] backdrop-blur-md"
      >
        33⅓ U/MIN
      </div>
    </div>
  );
}
