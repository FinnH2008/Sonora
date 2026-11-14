import { BUILT_IN_AUDIO_PRESETS } from '@sonora/core';
import { useEffect, useRef, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  PauseIcon,
  PlayIcon,
  QrCodeIcon,
  RefreshIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersIcon,
  UsersIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  Slider,
} from '../../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { getLocalizedAudioPresetMeta } from '../../utils/i18n.js';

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

  const activePresetLabel = player.activeCustomPresetId
    ? player.activePreset.name
    : getLocalizedAudioPresetMeta(player.activePreset.presetId).name;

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
          {/* Ruhiger Hero: Admin Remote */}
          <section className="sn-hero p-6 sm:p-8">
            <div className="max-w-2xl space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--sn-border-subtle)] bg-[var(--sn-accent-soft)] px-3 py-1 text-xs font-semibold sn-text-accent">
                <SlidersIcon className="w-3.5 h-3.5" />
                <span>Studio-Fernbedienung · Anlage, Pegel &amp; DSP</span>
              </div>
              <h2 className="sn-title-lg">Admin Remote</h2>
              <p className="sn-text-secondary text-sm leading-relaxed">
                Steuere Wiedergabe, Master-Lautstärke und Klangprofile deiner
                Anlage direkt im Browser oder starte eine synchronisierte
                Remote-Session für dein Smartphone.
              </p>
            </div>
          </section>

          {/* Direct Local Studio Remote Control Deck + Start/Join */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="sn-surface rounded-3xl p-5 sm:p-6 space-y-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="sn-eyebrow">Direkt-Steuerung</span>
                  <h3 className="sn-headline mt-0.5">
                    Aktiver Studio-Player &amp; Master-Pegel
                  </h3>
                </div>
                <span className="sn-chip">DSP: {activePresetLabel}</span>
              </div>

              {localCurrentTrack ? (
                <div className="sn-surface-interactive flex items-center gap-4 p-3.5">
                  <Cover
                    title={localCurrentTrack.title}
                    subtitle="Sonora Player"
                    tint={resolveArtworkTintFromString(localCurrentTrack.title)}
                    src={
                      localCurrentTrack.coverArtPath
                        ? sonoraApi.getCoverUrl(localCurrentTrack.id, '256')
                        : undefined
                    }
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="sn-chip sn-chip--accent">
                      {player.isPlaying ? 'Spielt' : 'Pausiert'}
                    </span>
                    <h4 className="font-bold text-base truncate">
                      {localCurrentTrack.title}
                    </h4>
                    <p className="sn-text-secondary font-mono text-xs">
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
                <div className="sn-surface-interactive p-5 text-center text-xs sn-text-secondary">
                  Kein aktiver Titel geladen. Starte Musik aus der Mediathek
                  oder verbinde eine Remote-Session.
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
                  className="min-h-[48px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 font-mono text-xs font-bold sn-text-primary cursor-pointer transition"
                >
                  −10s
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.prevTrack();
                  }}
                  aria-label="Vorheriger Titel"
                  className="min-h-[48px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 text-xs font-bold sn-text-primary flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <SkipBackIcon className="w-4 h-4 shrink-0" />
                  <span>Zurück</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.togglePlayPause();
                  }}
                  aria-label={player.isPlaying ? 'Pausieren' : 'Abspielen'}
                  className="col-span-4 sm:col-span-1 order-first sm:order-none min-h-[48px] rounded-2xl bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] text-xs font-extrabold shadow-md active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  {player.isPlaying ? (
                    <>
                      <PauseIcon className="w-4 h-4 shrink-0" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <PlayIcon className="w-4 h-4 shrink-0" />
                      <span>Play</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.nextTrack();
                  }}
                  aria-label="Nächster Titel"
                  className="min-h-[48px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 text-xs font-bold sn-text-primary flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <span>Weiter</span>
                  <SkipForwardIcon className="w-4 h-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.seekToSeconds(player.getPositionSec() + 10);
                  }}
                  className="min-h-[48px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 font-mono text-xs font-bold sn-text-primary cursor-pointer transition"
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
                          : `${String(player.volumePercent)} %`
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
                    {player.isMuted ? (
                      <>
                        <VolumeMutedIcon className="w-4 h-4 shrink-0" />
                        <span>Ton an</span>
                      </>
                    ) : (
                      <>
                        <VolumeOnIcon className="w-4 h-4 shrink-0" />
                        <span>Stumm</span>
                      </>
                    )}
                  </Button>
                </div>

                <div className="space-y-2 pt-2 border-t border-[var(--sn-border-subtle)]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold sn-text-secondary">
                      Klang-Preset (DSP Schnellwahl)
                    </span>
                    <span className="sn-text-accent font-mono text-[11px]">
                      {activePresetLabel}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {BUILT_IN_AUDIO_PRESETS.slice(0, 6).map((entry) => {
                      const isSelected =
                        !player.activeCustomPresetId &&
                        player.activePreset.presetId === entry.presetId;
                      const meta = getLocalizedAudioPresetMeta(entry.presetId);
                      return (
                        <button
                          key={entry.presetId}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            player.selectBuiltInPreset(entry.presetId);
                          }}
                          className={`min-h-[44px] rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer border ${
                            isSelected
                              ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)]'
                              : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:sn-text-primary'
                          }`}
                        >
                          {meta.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Right: Create or Connect Remote Session (kein doppelter Hero-Startbutton) */}
            <div className="space-y-6 lg:col-span-5">
              <section className="sn-card space-y-4 p-5">
                <div>
                  <h3 className="text-base font-bold">Session starten</h3>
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

                <label className="flex min-h-[44px] items-center gap-2.5 text-xs cursor-pointer">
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
                  <SlidersIcon className="w-4 h-4 shrink-0" />
                  <span>
                    {isCreating
                      ? 'Starte Admin Remote…'
                      : 'Remote-Session starten'}
                  </span>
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
          {/* Ruhiger Hero: Party-Modus */}
          <section className="sn-hero p-6 sm:p-8">
            <div className="max-w-2xl space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--sn-border-subtle)] bg-[var(--sn-accent-soft)] px-3 py-1 text-xs font-semibold sn-text-accent">
                <QrCodeIcon className="w-3.5 h-3.5" />
                <span>QR-Code Gästeliste · Song-Wünsche &amp; Limits</span>
              </div>
              <h2 className="sn-title-lg">Party-Modus</h2>
              <p className="sn-text-secondary text-sm leading-relaxed">
                Starte eine Live-Party mit scannbarem QR-Code für deine Gäste.
                Lege Song-Limits und Wartezeiten fest und steuere Wiedergabe,
                Gästerechte und Remote-Pult gemeinsam in einem Studio.
              </p>
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Session starten (einzige klare Start-Karte) */}
            <section className="sn-card space-y-4 p-5">
              <div>
                <h3 className="text-base font-bold">Session starten</h3>
                <p className="sn-text-secondary text-xs">
                  Eigener Raumname für deine QR-Party mit Gäste-Warteschlange
                  und Remote-Pult.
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

              <label className="flex min-h-[44px] items-center gap-2.5 text-xs cursor-pointer">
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
                <QrCodeIcon className="w-4 h-4 shrink-0" />
                <span>
                  {isCreating
                    ? 'Starte Live-Party…'
                    : 'Live-Party mit QR-Code starten'}
                </span>
              </Button>
            </section>

            {/* Mit Einladungscode beitreten */}
            <section className="sn-card space-y-4 p-5">
              <div>
                <h3 className="text-base font-bold">
                  Mit Einladungscode beitreten
                </h3>
                <p className="sn-text-secondary text-xs">
                  Gib einen 8-stelligen Party-Code ein oder öffne direkt die
                  mobile Gast-Ansicht.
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
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UsersIcon className="w-5 h-5 sn-text-accent shrink-0" />
            <div>
              <h3 className="text-base font-bold">
                Aktive &amp; eingeladene Sessions ({String(sessions.length)})
              </h3>
              <p className="sn-text-secondary text-xs">
                {isRemoteMode
                  ? 'Verfügbare Remote-Sessions für deine Anlage.'
                  : 'Offene Party-Räume für QR-Code Gäste.'}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              onRefresh();
            }}
          >
            <RefreshIcon className="w-4 h-4 shrink-0" />
            <span>Aktualisieren</span>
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
                : 'Starte oben eine Live-Party mit QR-Code oder gib einen 8-stelligen Code ein.'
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
                      <span className="sn-chip sn-chip--accent uppercase">
                        {item.myRole === 'host'
                          ? 'Host'
                          : item.myRole === 'listener'
                            ? 'Mitglied'
                            : item.isInvited
                              ? 'Eingeladen'
                              : 'Mitglied'}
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
