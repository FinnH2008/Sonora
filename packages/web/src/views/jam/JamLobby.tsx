import { BUILT_IN_AUDIO_PRESETS } from '@sonora/core';
import { useEffect, useRef, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  Slider,
} from '../../design-system/components.js';
import { formatDurationSeconds } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';

export type JamListItem = Awaited<
  ReturnType<typeof sonoraApi.listJamSessions>
>['items'][number];

export type JamLobbyTab = 'remote' | 'queue' | 'party_rules' | 'qr_guests';

export interface JamLobbyProps {
  isRemoteMode: boolean;
  isCreating: boolean;
  newJamName: string;
  onNewJamNameChange: (value: string) => void;
  seedWithCatalog: boolean;
  onSeedWithCatalogChange: (value: boolean) => void;
  joinCodeInput: string;
  onJoinCodeInputChange: (value: string) => void;
  isJoiningByCode: boolean;
  sessions: JamListItem[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  onRefresh: () => void;
  onCreate: (openTab?: JamLobbyTab) => Promise<void>;
  onJoinByCode: () => Promise<void>;
  onEnterSession: (sessionId: string, alreadyMember: boolean) => Promise<void>;
  onPreviewGuest: (inviteCode: string) => void;
}

/** Lobby for Party-Modus (QR guests) and Admin Remote (studio remote). */
export function JamLobby({
  isRemoteMode,
  isCreating,
  newJamName,
  onNewJamNameChange,
  seedWithCatalog,
  onSeedWithCatalogChange,
  joinCodeInput,
  onJoinCodeInputChange,
  isJoiningByCode,
  sessions,
  isLoading,
  isError,
  error,
  onRefresh,
  onCreate,
  onJoinByCode,
  onEnterSession,
  onPreviewGuest,
}: JamLobbyProps) {
  const player = usePlayer();
  const localCurrentTrack = player.currentItem?.track ?? null;

  // Live position for the direct-control scrubber (Admin Remote lobby)
  const [localPosSec, setLocalPosSec] = useState(0);
  const getPositionSecRef = useRef(player.getPositionSec);
  useEffect(() => {
    getPositionSecRef.current = player.getPositionSec;
  }, [player.getPositionSec]);
  useEffect(() => {
    if (!isRemoteMode) return;
    setLocalPosSec(Math.floor(getPositionSecRef.current()));
    const timer = window.setInterval(() => {
      setLocalPosSec(Math.floor(getPositionSecRef.current()));
    }, 500);
    return () => {
      window.clearInterval(timer);
    };
  }, [isRemoteMode]);

  return (
    <div className="space-y-6 pb-16">
      {isRemoteMode ? (
        <>
          {/* Hero Card: Dedicated Admin Remote */}
          <section className="sn-apple-glass rounded-3xl border border-white/10 p-6 sm:p-8 shadow-2xl relative overflow-hidden">
            <div className="max-w-2xl space-y-3">
              <span className="inline-block rounded-full bg-brand/20 border border-brand/40 px-3 py-1 text-xs font-bold text-brand-light">
                Studio-Fernbedienung · Anlage, Lautstärke &amp; DSP
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Admin Remote
              </h2>
              <p className="sn-text-secondary text-sm leading-relaxed">
                Steuere Wiedergabe, Master-Lautstärke, DSP-Klangprofile und die
                Warteschlange deiner Anlage direkt oder starte eine
                geräteübergreifende Remote-Session für dein iPhone.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => {
                    void onCreate('remote');
                  }}
                  className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-[var(--sn-accent-contrast)] font-bold text-sm shadow-lg shadow-brand/30 active:scale-95 transition cursor-pointer"
                >
                  {isCreating
                    ? 'Starte Admin Remote…'
                    : '🎛️ Neue Remote-Session starten'}
                </button>
              </div>
            </div>
          </section>

          {/* Direct Local Studio Remote Control Deck */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-5 sm:p-6 space-y-5 lg:col-span-7 shadow-xl">
              <div className="flex items-center justify-between">
                <div>
                  <span className="sn-text-accent text-[11px] font-bold uppercase tracking-wider">
                    Direkt-Steuerung
                  </span>
                  <h3 className="text-lg font-bold">
                    Aktiver Studio-Player &amp; Master-Pegel
                  </h3>
                </div>
                <span className="rounded-full bg-white/[0.06] px-2.5 py-1 font-mono text-[11px] text-studio-muted">
                  DSP: {player.activePreset.name}
                </span>
              </div>

              {localCurrentTrack ? (
                <div className="sn-surface-interactive flex items-center gap-4 p-3.5">
                  <Cover
                    title={localCurrentTrack.title}
                    subtitle="Sonora Player"
                    src={
                      localCurrentTrack.coverArtPath
                        ? sonoraApi.getCoverUrl(localCurrentTrack.id, '256')
                        : undefined
                    }
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="sn-text-accent inline-block rounded-full bg-brand/20 px-2 py-0.5 font-mono text-[10px] font-bold">
                      {player.isPlaying ? 'SPIELT' : 'PAUSIERT'}
                    </span>
                    <h4 className="font-bold text-base truncate">
                      {localCurrentTrack.title}
                    </h4>
                    <p className="text-xs text-studio-muted font-mono">
                      {localCurrentTrack.codec.toUpperCase()} ·{' '}
                      {String(
                        Math.round(
                          (localCurrentTrack.sampleRateHz ?? 44100) / 1000,
                        ),
                      )}{' '}
                      kHz
                    </p>
                  </div>
                </div>
              ) : (
                <div className="sn-surface-interactive p-5 text-center text-xs text-studio-muted">
                  Kein aktiver Titel geladen. Wähle rechts einen Titel oder
                  starte eine Remote-Session.
                </div>
              )}

              {localCurrentTrack ? (
                <Slider
                  label="Position"
                  min={0}
                  max={Math.max(
                    1,
                    Math.floor(localCurrentTrack.durationMs / 1000),
                  )}
                  value={Math.min(
                    localPosSec,
                    Math.max(
                      1,
                      Math.floor(localCurrentTrack.durationMs / 1000),
                    ),
                  )}
                  valueLabel={`${formatDurationSeconds(localPosSec)} / ${formatDurationSeconds(
                    Math.floor(localCurrentTrack.durationMs / 1000),
                  )}`}
                  onChange={(nextSec) => {
                    setLocalPosSec(nextSec);
                    player.seekToSeconds(nextSec);
                  }}
                />
              ) : null}

              <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                <button
                  type="button"
                  onClick={() => {
                    player.seekToSeconds(
                      Math.max(0, player.getPositionSec() - 10),
                    );
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] active:scale-95 font-mono text-xs font-bold text-white cursor-pointer transition"
                >
                  -10s
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.prevTrack();
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.09] hover:bg-white/[0.15] active:scale-95 text-xs font-bold text-white cursor-pointer transition"
                >
                  ⏮ Zurück
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.togglePlayPause();
                  }}
                  className="col-span-4 sm:col-span-1 order-first sm:order-none min-h-[48px] rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-[var(--sn-accent-contrast)] text-xs font-extrabold shadow-lg shadow-brand/30 active:scale-95 cursor-pointer transition"
                >
                  {player.isPlaying ? '⏸ Pause' : '▶ Play'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.nextTrack();
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.09] hover:bg-white/[0.15] active:scale-95 text-xs font-bold text-white cursor-pointer transition"
                >
                  Weiter ⏭
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.seekToSeconds(player.getPositionSec() + 10);
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] active:scale-95 font-mono text-xs font-bold text-white cursor-pointer transition"
                >
                  +10s
                </button>
              </div>

              <div className="sn-surface-interactive p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1">
                    <Slider
                      label="Master-Lautstärke"
                      min={0}
                      max={100}
                      value={player.isMuted ? 0 : player.volumePercent}
                      valueLabel={
                        player.isMuted
                          ? 'Stumm'
                          : `${String(player.volumePercent)}%`
                      }
                      onChange={(val) => {
                        player.setVolumePercent(val);
                      }}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      player.toggleMute();
                    }}
                  >
                    {player.isMuted ? 'Ton an' : 'Stumm'}
                  </Button>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-[var(--sn-border-subtle)]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-studio-muted">
                      Klang-Preset (DSP Schnellwahl)
                    </span>
                    <span className="sn-text-accent font-mono text-[11px]">
                      {player.activePreset.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {BUILT_IN_AUDIO_PRESETS.slice(0, 6).map((entry) => {
                      const isSelected =
                        !player.activeCustomPresetId &&
                        player.activePreset.presetId === entry.presetId;
                      return (
                        <button
                          key={entry.presetId}
                          type="button"
                          onClick={() => {
                            player.selectBuiltInPreset(entry.presetId);
                          }}
                          className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                            isSelected
                              ? 'bg-brand text-white'
                              : 'bg-white/[0.06] text-studio-muted hover:text-white'
                          }`}
                        >
                          {entry.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Right: Create or Connect Remote Session */}
            <div className="space-y-6 lg:col-span-5">
              <section className="sn-card space-y-4 p-5">
                <div>
                  <h3 className="text-base font-bold">Jam-Session starten</h3>
                  <p className="sn-text-secondary text-xs">
                    Starte eine synchronisierte Remote-Session für mehrere
                    Geräte.
                  </p>
                </div>

                <Input
                  label="Raumname"
                  placeholder="Studio Admin Remote"
                  value={newJamName}
                  onChange={(e) => {
                    onNewJamNameChange(e.target.value);
                  }}
                />

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={seedWithCatalog}
                    onChange={(e) => {
                      onSeedWithCatalogChange(e.target.checked);
                    }}
                  />
                  <span>
                    Aktuelle Player-Warteschlange oder Mediathek-Songs
                    übernehmen
                  </span>
                </label>

                <Button
                  variant="primary"
                  disabled={isCreating}
                  onClick={() => {
                    void onCreate('remote');
                  }}
                >
                  {isCreating ? 'Erstelle Session…' : 'Session erstellen'}
                </Button>
              </section>

              <section className="sn-card space-y-4 p-5">
                <div>
                  <h3 className="text-base font-bold">
                    Mit Einladungscode beitreten
                  </h3>
                  <p className="sn-text-secondary text-xs">
                    Verbinde dich über einen 8-stelligen Session-Code mit einer
                    laufenden Anlage.
                  </p>
                </div>

                <Input
                  label="Einladungscode"
                  placeholder="8-stelligen Code eingeben"
                  value={joinCodeInput}
                  onChange={(e) => {
                    onJoinCodeInputChange(e.target.value.toUpperCase());
                  }}
                />

                <Button
                  variant="secondary"
                  disabled={isJoiningByCode}
                  onClick={() => {
                    void onJoinByCode();
                  }}
                >
                  {isJoiningByCode ? 'Trete bei…' : 'Mit Code beitreten'}
                </Button>
              </section>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Hero Card: Dedicated Party-Modus (QR Guests & Rules) */}
          <section className="sn-apple-glass rounded-3xl border border-white/10 p-6 sm:p-8 shadow-2xl relative overflow-hidden">
            <div className="max-w-2xl space-y-3">
              <span className="sn-text-accent inline-block rounded-full bg-brand/20 border border-brand/40 px-3 py-1 text-xs font-bold">
                QR-Code Gästeliste · Song-Wünsche &amp; Limits
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Party-Modus
              </h2>
              <p className="sn-text-secondary text-sm leading-relaxed">
                Starte eine interaktive Live-Party mit scannbarem QR-Code für
                deine Gäste. Lege genau fest, wie viele Songs jeder Gast
                einreihen darf, aktiviere Cooldown-Timeouts und moderiere
                Musikwünsche in Echtzeit.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => {
                    void onCreate('qr_guests');
                  }}
                  className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-[var(--sn-accent-contrast)] font-bold text-sm shadow-lg shadow-brand/30 active:scale-95 transition cursor-pointer"
                >
                  {isCreating
                    ? 'Starte Live-Party…'
                    : '📱 Live-Party mit QR-Code starten'}
                </button>
              </div>
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Create Party Room Card */}
            <section className="sn-card space-y-4 p-5">
              <div>
                <h3 className="text-base font-bold">Jam-Session starten</h3>
                <p className="sn-text-secondary text-xs">
                  Eigener Raumname für deine QR-Party mit Gäste-Warteschlange.
                </p>
              </div>

              <Input
                label="Raumname"
                placeholder="Live QR-Party"
                value={newJamName}
                onChange={(e) => {
                  onNewJamNameChange(e.target.value);
                }}
              />

              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={seedWithCatalog}
                  onChange={(e) => {
                    onSeedWithCatalogChange(e.target.checked);
                  }}
                />
                <span>
                  Aktuelle Player-Warteschlange oder Mediathek-Songs übernehmen
                </span>
              </label>

              <Button
                variant="primary"
                disabled={isCreating}
                onClick={() => {
                  void onCreate('qr_guests');
                }}
              >
                {isCreating ? 'Erstelle Session…' : 'Session erstellen'}
              </Button>
            </section>

            {/* Join by Invite Code Card */}
            <section className="sn-card space-y-4 p-5">
              <div>
                <h3 className="text-base font-bold">
                  Mit Einladungscode beitreten
                </h3>
                <p className="sn-text-secondary text-xs">
                  Gib einen 8-stelligen Party-Code ein oder öffne direkt die
                  iPhone-Gastansicht.
                </p>
              </div>

              <Input
                label="Einladungscode"
                placeholder="8-stelligen Code eingeben"
                value={joinCodeInput}
                onChange={(e) => {
                  onJoinCodeInputChange(e.target.value.toUpperCase());
                }}
              />

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={isJoiningByCode}
                  onClick={() => {
                    void onJoinByCode();
                  }}
                >
                  {isJoiningByCode ? 'Trete bei…' : 'Mit Code beitreten'}
                </Button>
                {joinCodeInput.trim().length >= 4 ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      onPreviewGuest(joinCodeInput.trim().toUpperCase());
                    }}
                  >
                    Als QR-Gast öffnen
                  </Button>
                ) : null}
              </div>
            </section>
          </div>
        </>
      )}

      {/* Active & Invited Sessions List */}
      <section className="sn-card space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold">
              Deine aktiven &amp; eingeladenen Sessions (
              {String(sessions.length)})
            </h3>
            <p className="sn-text-secondary text-xs">
              {isRemoteMode
                ? 'Verfügbare Remote-Sessions für deine Anlage.'
                : 'Offene Party-Räume für QR-Code Gäste.'}
            </p>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              onRefresh();
            }}
          >
            Aktualisieren
          </Button>
        </div>

        {isError ? (
          <ErrorState
            message={error?.message}
            onRetry={() => {
              onRefresh();
            }}
          />
        ) : isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : sessions.length === 0 ? (
          <EmptyState
            title="Keine aktiven Sessions"
            description={
              isRemoteMode
                ? 'Starte oben eine neue Remote-Session oder nutze die Direkt-Steuerung.'
                : 'Starte oben eine Live-Party mit QR-Code oder gib einen Party-Code ein.'
            }
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {sessions.map((item) => {
              const isMember = item.myRole !== null;
              return (
                <div
                  key={item.id}
                  className="sn-surface-interactive flex flex-col justify-between gap-3 p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="sn-text-accent rounded bg-brand/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase">
                        {item.myRole === 'host'
                          ? 'HOST'
                          : item.myRole === 'listener'
                            ? 'MITGLIED'
                            : item.isInvited
                              ? 'EINGELADEN'
                              : 'MITGLIED'}
                      </span>
                    </div>
                    <h4 className="font-bold">{item.name}</h4>
                    <p className="sn-text-secondary text-xs">
                      Host: {item.hostUsername} ·{' '}
                      {String(item.participantCount)} Teilnehmer ·{' '}
                      {item.isPlaying ? 'Spielt' : 'Pausiert'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      onClick={() => {
                        void onEnterSession(item.id, isMember);
                      }}
                    >
                      {isMember
                        ? isRemoteMode
                          ? 'Admin Remote öffnen'
                          : 'Party-Raum öffnen'
                        : 'Annehmen & beitreten'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
