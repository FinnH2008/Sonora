# Sonora — Self-Hosted Hi-Res Audio Streaming Server & Studio PWA

**Sonora** ist ein quelloffener (`AGPL-3.0-only`), selbst gehosteter Multi-User-Musikstreaming-Server mit einer **Mobile-First Progressive Web App (PWA)** im Apple-Music-/Studio-Design, **Web Audio DSP & 10-Band-Equalizer**, **QR-Party-Modus & Admin Remote** sowie vollständiger **OpenSubsonic (`v1.16.1`)** API-Kompatibilität.

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│                        Sonora Studio PWA & OpenSubsonic                        │
│  • Lossless HTTP 206 Range Streaming + On-the-Fly ffmpeg Transcoding           │
│  • Web Audio Studio DSP, 10-Band Parametrischer EQ & Server-Side Rendering     │
│  • QR-Party-Modus (Gäste-Jukebox) & Live Admin Remote für iPhone / Smartphone  │
│  • 24-D Audio-Analyse, Track/Album-Radio, Smart-Playlists & Synced LRC Lyrics  │
│  • OpenSubsonic (/rest) kompatibel mit Symfonium, Amperfy, Feishin & Supersonic│
└────────────────────────────────────────────────────────────────────────────────┘
```

---

## 1. Schnellstart mit Docker (Empfohlen)

Sonora läuft in einem einzigen, gehärteten Container (`node:22-bookworm-slim` + `ffmpeg`, Non-Root-User `node`). Alle persistenten Daten liegen in `/data`, deine Musikdateien werden schreibgeschützt (`:ro`) unter `/music` eingebunden.

### Schritt 1: Repository klonen & eigene Musik einbinden

```bash
git clone https://github.com/FinnH2008/Sonora---Audio.git
cd Sonora---Audio
mkdir -p music data
```

**Drei flexible Wege, um vorhandene Ordner & gemountete Volumes einzubinden:**

1. **Direkt im Projektordner**: Kopiere deine Audiodateien (`FLAC`, `MP3`, `WAV`, `M4A`, `ALAC`, `Opus`, `OGG`, `AIFF`, `WV`) einfach in den Ordner `./music` (verschachtelte Strukturen wie `Künstler/Album/01 - Song.flac` werden rekursiv erkannt).
2. **Beliebigen Host-/NAS-Ordner als Hauptpfad mounten**: Erstelle eine `.env`-Datei (oder kopiere `.env.example`) und setze `MUSIC_HOST_PATH`:
   ```env
   MUSIC_HOST_PATH="/pfad/zu/deiner/musik"
   ```
3. **Mehrere Volumes & vorhandene Mounts einhängen (`EXTRA_MEDIA_ROOTS`, `/media`, `/mnt`)**:
   In `docker-compose.yml` kannst du beliebig viele Host-/NAS-Pfade schreibgeschützt (`:ro`) unter `/media/*` oder `/mnt/*` einbinden oder über `EXTRA_MEDIA_ROOTS` (kommagetrennt) bekanntmachen. Sonora erkennt lesbare Mounts und direkt darin liegende Audiodateien automatisch im Onboarding und in der Admin-Konsole (`GET /api/v1/admin/fs/roots`).

> [!IMPORTANT]
> **Betrieb im Heimnetz (Portainer / CasaOS per HTTP) vs. HTTPS Reverse-Proxy:**
> Im Standard-Produktionsbetrieb setzt Sonora das `Secure`-Cookie-Attribut sowie `Strict-Transport-Security` (nur HTTPS). Wenn du Sonora direkt im lokalen Heimnetz per **HTTP** (`http://<DEINE-LAN-IP>:3000`, z. B. über Portainer Stack) ohne TLS-Reverse-Proxy aufrufst, setze `ALLOW_INSECURE_LAN_COOKIES="true"`. Hinter einem HTTPS-Reverse-Proxy belasse `ALLOW_INSECURE_LAN_COOKIES="false"` und setze `TRUST_PROXY="true"`.

### Schritt 2: Container starten

```bash
docker compose up -d --build
```

### Schritt 3: Web-App öffnen, Volumes auswählen & Musik scannen

1. Öffne **`http://localhost:3000`** im Browser (oder auf deinem Smartphone im selben WLAN über `http://<DEINE-LAN-IP>:3000`).
2. Schließe beim ersten Start das geführte **First-Run-Onboarding** ab:
   - Administrator-Konto anlegen (danach wird `/api/setup` dauerhaft mit `404 Not Found` gesperrt).
   - Aus den automatisch erkannten gemounteten Volumes (`/music`, `/media/*`, `/mnt/*`, `EXTRA_MEDIA_ROOTS`) per 1-Klick-Karte wählen oder den integrierten Multi-Root-Ordnerbrowser nutzen (inkl. Live-Fortschritt und direktem Berechtigungs-/Rechte-Check für Docker `PUID`/`PGID`).
   - Optionale Auto-Sync-, Audio-Qualitäts- und PWA-Installations-Hinweise prüfen.
3. **Automatische Ersteinbindung & Auto-Sync**: Ist `AUTO_CREATE_DEFAULT_LIBRARY="true"`, bindet Sonora nach abgeschlossener Admin-Einrichtung ein lesbares Mount-Volume mit Audiodateien automatisch ein und hält alle aktiven Mediatheken über den nativen Live-Watcher (`FS_WATCHER_ENABLED="true"`) sowie ein konfigurierbares Scan-Intervall aktuell.

---

## 2. Lokale Entwicklung (Node.js 22)

Voraussetzungen: **Node.js 22+**, **pnpm** (`corepack enable`) und **ffmpeg** im `PATH`.

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm build
pnpm start
```

Für den Entwicklungsmodus mit Hot-Reload:

```bash
pnpm dev
```

---

## 3. Funktionsüberblick & Screenshots

### First-Run Onboarding Wizard

![Sonora First-Run Onboarding Wizard](./docs/screenshots/onboarding-wizard.png)

### Studio Catalog & Gapless Queue Player

![Sonora Studio Catalog and Audio Player](./docs/screenshots/studio-player.png)

### 5-Tab Server Administration Console

![Sonora Server Administration Console](./docs/screenshots/admin-console.png)

| Bereich                                    | Highlights                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apple-Music-UI, Light/Dark & Mobile**    | Durchgängig deutsche Oberfläche (`<html lang="de">`) im Dark- & WCAG-AA-kontrastgeprüften Light-Mode (`Design Tokens v2`), „Heute für dich“-Spotlight-Hero mit `Weiterspielen`-Leiste & `Hi-Res Lossless`-Chips, **Mediathek-Umschalter** für mehrere Bibliotheken, iOS-inspirierte untere Navigationsleiste (`Entdecken`, `Ordner`, `Suche`, `Playlists`, `Mehr`) sowie mobile Touch-Aktionen ohne Hover-Zwang.                                             |
| **Ordner-Browser & Plex-Parität**          | Echter serverseitiger **Ordner-Browser** (`Ordner`) über die Dateistruktur jeder Mediathek mit direktem Album-/Ordner-Abspielen, **Cross-Device-Resume** („Weiterspielen“ + serverseitige Queue-Synchronisation kompatibel mit OpenSubsonic `getPlayQueue`/`savePlayQueue`), Multi-Root-Discovery und Live-Filesystem-Watcher (`FS_WATCHER_ENABLED`).                                                                                                        |
| **Studio Queue Player & DSP Engine**       | Deterministische Warteschlange (`Als Nächstes`, `Zur Warteschlange`, Drag/Move, Shuffle, Repeat), Gapless Preloading, ReplayGain-Normalisierung, einstellbares Crossfading (`0–12 s`), Sleep-Timer sowie **10-Band Parametrischer Equalizer** mit interaktiver Frequenzkurve, Kompressor, Stereo-Widener und 12 Audio-Presets (`Slowed + Reverb`, `Nightcore`, `8D Audio`, `Lo-Fi`, `Concert Hall` u.v.m.) inkl. serverseitigem `ffmpeg`-Download-Rendering. |
| **Party-Modus (QR-Jukebox)**               | Eigene Ansicht für Live-Partys: Erzeugt einen scannbaren QR-Code fürs lokale WLAN. Gäste können ohne Account Lieder suchen (inkl. geladenen Cover-Grafiken über `/api/v1/party/:inviteCode/cover/:id`) und einreihen – mit konfigurierbarem Song-Limit pro Gast (`maxTracksPerGuest`), Cooldown-Timer, Direkt- oder Freigabe-Modus und Gäste-Verwaltung.                                                                                                     |
| **Admin Remote (iPhone-Fernbedienung)**    | Separates Live-Steuerdeck für Hosts & Admins: Echtzeit-Positions-Scrubber, Play/Pause/Skip, Warteschlangen-Sortierung und direkte Übernahme der laufenden Wiedergabe in die gemeinsame Session.                                                                                                                                                                                                                                                              |
| **Audio-Analyse, Radio & Smart-Playlists** | Hintergrund-Analyse (BPM, musikalische Tonart, LUFS-Lautheit, Tanzbarkeit, Energie, 24-D-Audio-Embeddings), 1-Klick **Track- & Album-Radio**, interaktiver **Mix-Builder**, regelbasierte **Smart-Playlists** sowie optionale lokale KI-Playlists über Ollama.                                                                                                                                                                                               |
| **LRC-Lyrics, Scrobbling & Statistik**     | Synchronisierte Echtzeit-Liedtexte (`LRC` aus eingebetteten Tags, `.lrc`-Sidecar-Dateien oder LRCLIB-Cache), ListenBrainz-Scrobbling mit Offline-Warteschlange und persönliche Hörstatistiken (`Year in Review`).                                                                                                                                                                                                                                            |
| **OpenSubsonic API (`v1.16.1`)**           | Volle Unterstützung für native Mobile- und Desktop-Apps (`Symfonium`, `Amperfy`, `Feishin`, `Supersonic`, `DSub`) unter `/rest/*` (JSON & XML) – inkl. `getMusicFolders`, `getIndexes`, `getMusicDirectory`, `getAlbumList2`, `search3`, `getGenres`, `setRating`, `getLyrics`/`getLyricsBySongId`, `getPlayQueue`/`savePlayQueue` und gerätebezogenen API-Keys (`snr_key_...`).                                                                             |
| **Admin-Studio & Sicherheit**              | Multi-Root Mount-Erkennung (`/music`, `/media`, `/mnt`, `EXTRA_MEDIA_ROOTS`), sicherer Ordnerbrowser mit `realpathSync`-Symlinkschutz, inkrementeller Scanner mit Live-Watcher- & Intervall-Status und Fehlerinspektor, Benutzer- & Einladungsverwaltung (72h-Links), API-Key-Widerruf, Server-Settings und Sicherheits-Audit-Log.                                                                                                                           |

---

## 4. Docker-Volumes & Verzeichnisstruktur

| Pfad im Container       | Host-Bind / Volume                      | Umgebungsvariable     | Beschreibung                                                                                                   |
| :---------------------- | :-------------------------------------- | :-------------------- | :------------------------------------------------------------------------------------------------------------- |
| `/music`                | `${MUSIC_HOST_PATH:-./music}:/music:ro` | `MEDIA_ROOT`          | Schreibgeschütztes Hauptverzeichnis deiner Musiksammlung (`FLAC`, `MP3`, `WAV`, `M4A`, `Opus`, `OGG`, `AIFF`). |
| `/media`, `/mnt`        | Optional weitere Host-/NAS-Mounts `:ro` | `EXTRA_MEDIA_ROOTS`   | Zusätzliche lokale/NAS-Mountpoints werden unter `/media`, `/mnt` oder per `EXTRA_MEDIA_ROOTS` erkannt.         |
| `/data/sonora.db`       | `sonora_data:/data`                     | `DATABASE_PATH`       | SQLite-Datenbank im `WAL`-Modus (Nutzer, Katalog, Playlists, Favoriten, Resume-Punkte, Play-Queue, Settings).  |
| `/data/covers`          | `sonora_data:/data`                     | `COVER_CACHE_DIR`     | Extrahierte Original-Cover sowie `256px`- und `512px`-Vorschaubilder.                                          |
| `/data/transcode-cache` | `sonora_data:/data`                     | `TRANSCODE_CACHE_DIR` | Größenbegrenzter LRU-Cache für transkodierte Streams (`opus`, `mp3`, `aac`).                                   |
| `/data/render-cache`    | `sonora_data:/data`                     | `RENDER_CACHE_DIR`    | Größenbegrenzter LRU-Cache für serverseitig gerenderte Audio-Effekt-Presets.                                   |

---

## 5. Konfiguration (`.env`)

Alle Umgebungsvariablen werden beim Start durch `EnvConfigSchema` in `@sonora/core` validiert. Siehe [`.env.example`](./.env.example).

| Variable                      | Standardwert                     | Beschreibung                                                                                                 |
| :---------------------------- | :------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| `APP_NAME`                    | `"Sonora"`                       | Zentraler Anwendungsname für UI, OpenAPI und `/healthz`.                                                     |
| `NODE_ENV`                    | `"development"`                  | `development`, `production` oder `test` (`production` aktiviert `Secure`-Cookies & `HSTS`).                  |
| `HOST`                        | `"0.0.0.0"`                      | HTTP-Bind-Adresse.                                                                                           |
| `PORT`                        | `3000`                           | HTTP-Port.                                                                                                   |
| `TRUST_PROXY`                 | `"false"`                        | Auf `"true"` setzen, wenn Sonora hinter einem Reverse-Proxy (Caddy, Nginx, Traefik) läuft.                   |
| `ALLOW_INSECURE_LAN_COOKIES`  | `"false"`                        | Opt-in für HTTP-LAN-Betrieb (z. B. Portainer `http://<LAN-IP>:3000`); deaktiviert `Secure` & `HSTS`.         |
| `DATABASE_PATH`               | `"./data/sonora.db"`             | Pfad zur SQLite-Datenbankdatei (in Docker: `/data/sonora.db`).                                               |
| `MEDIA_ROOT`                  | `"./music"`                      | Wurzelverzeichnis für Musikdateien (in Docker: `/music`).                                                    |
| `EXTRA_MEDIA_ROOTS`           | `""`                             | Komma-/Semikolon-getrennte Liste zusätzlicher gemounteter Medienordner (z. B. `/media/flac,/mnt/nas`).       |
| `AUTO_CREATE_DEFAULT_LIBRARY` | `"true"`                         | Registriert & scannt beim Start automatisch ein lesbares Mount-Volume, falls noch keine Mediathek existiert. |
| `FS_WATCHER_ENABLED`          | `"true"`                         | Aktiviert den nativen `fs.watch`-Live-Watcher (`LibrarySyncService`) für inkrementelle Auto-Scans.           |
| `FS_WATCHER_DEBOUNCE_MS`      | `4000`                           | Debounce-Verzögerung des Watchers vor Auslösen des Auto-Scans in Millisekunden (`500–300000`).               |
| `MUSIC_HOST_PATH`             | `"./music"`                      | Host-Pfad für `docker-compose.yml`, der nach `/music:ro` gemountet wird.                                     |
| `LOG_LEVEL`                   | `"info"`                         | Pino Log-Level: `fatal`, `error`, `warn`, `info`, `debug`, `trace` oder `silent`.                            |
| `SETUP_TOKEN_REQUIRED`        | `"false"`                        | Wenn `"true"`, wird beim allerersten Start ein Einmal-Setup-Token im Server-Log ausgegeben.                  |
| `SESSION_TTL_HOURS`           | `168`                            | Gültigkeitsdauer von Browser-Sessions in Stunden (`1–8760`, Standard `168` = 7 Tage).                        |
| `MAX_CONCURRENT_TRANSCODES`   | `2`                              | Maximale Anzahl gleichzeitiger `ffmpeg`-Transkodierungsprozesse (`1–32`).                                    |
| `TRANSCODE_CACHE_DIR`         | `"./data/transcode-cache"`       | Verzeichnis für den Transcode-LRU-Cache (in Docker: `/data/transcode-cache`).                                |
| `TRANSCODE_CACHE_MAX_BYTES`   | `536870912`                      | Maximale Größe des Transcode-Caches in Bytes (`512 MiB`, `0` = Cache deaktiviert).                           |
| `COVER_CACHE_DIR`             | `"./data/covers"`                | Verzeichnis für extrahierte Cover-Thumbnails (in Docker: `/data/covers`).                                    |
| `MAX_CONCURRENT_RENDERS`      | `2`                              | Maximale Anzahl gleichzeitiger serverseitiger `ffmpeg`-Effekt-Renderings (`1–32`).                           |
| `MAX_RENDER_QUEUE_SIZE`       | `16`                             | Maximale Größe der Warteschlange für serverseitige DSP-Effekt-Renderings (`1–256`).                          |
| `RENDER_CACHE_DIR`            | `"./data/render-cache"`          | Verzeichnis für gerenderte DSP-Preset-Audiodateien (in Docker: `/data/render-cache`).                        |
| `RENDER_CACHE_MAX_BYTES`      | `536870912`                      | Maximale Größe des Effekt-Render-LRU-Caches in Bytes (`512 MiB`, `0` = flüchtige Einzelauslieferung).        |
| `AUDIO_ANALYSIS_ENABLED`      | `"true"`                         | Aktiviert die Hintergrund-Audioanalyse (BPM, Tonart, LUFS, 24-D-Embeddings).                                 |
| `AUDIO_ANALYSIS_THROTTLE_MS`  | `50`                             | Pause in Millisekunden zwischen analysierten Tracks (`0–60000`) zur CPU-Entlastung.                          |
| `ESSENTIA_BINARY_PATH`        | `""`                             | Optionaler Pfad zum nativen `essentia_streaming_extractor_music`-Binary (`AGPL-3.0`).                        |
| `LRCLIB_ENABLED`              | `"true"`                         | Aktiviert den optionalen Abruf synchronisierter Liedtexte über LRCLIB (mit SQLite-Cache).                    |
| `LRCLIB_BASE_URL`             | `"https://lrclib.net"`           | Basis-URL für den LRCLIB-Liedtextdienst (`http`/`https`, SSRF-validiert).                                    |
| `LISTENBRAINZ_BASE_URL`       | `"https://api.listenbrainz.org"` | Standard-Basis-URL für ListenBrainz-Scrobbling (`http`/`https`, SSRF-validiert).                             |
| `AI_PLAYLISTS_ENABLED`        | `"false"`                        | Aktiviert natürliche Sprach-Playlists über einen lokalen OpenAI-kompatiblen Endpunkt (z. B. Ollama).         |
| `AI_LLM_BASE_URL`             | `"http://127.0.0.1:11434/v1"`    | Basis-URL des OpenAI-kompatiblen LLM-Endpunkts für KI-Playlists.                                             |
| `AI_LLM_MODEL`                | `"llama3.2"`                     | Modellname für KI-Playlist-Übersetzungen auf dem konfigurierten LLM-Endpunkt.                                |
| `AI_LLM_TIMEOUT_MS`           | `15000`                          | Zeitlimit pro LLM-Anfrage in Millisekunden (`500–120000`).                                                   |
| `METRICS_ENABLED`             | `"false"`                        | Stellt bei `"true"` Prometheus-Metriken unter `GET /metrics` bereit.                                         |

---

## 6. Reverse-Proxy-Beispiele (HTTPS & Audio-Streaming)

### Caddy (`Caddyfile`)

```caddyfile
music.example.com {
    header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
    reverse_proxy localhost:3000 {
        flush_interval -1
    }
}
```

### Nginx (`nginx.conf`)

```nginx
server {
    listen 443 ssl http2;
    server_name music.example.com;

    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Proxy-Buffering deaktivieren für verzögerungsfreies HTTP-206-Audio-Streaming & SSE
        proxy_buffering off;
        proxy_request_buffering off;
    }
}
```

---

## 7. Architektur & weiterführende Dokumentation

Das Monorepo ist in 6 klar getrennte `pnpm`-Workspace-Pakete unterteilt:

- **`@sonora/core`**: Zentrale Konstanten (`DEFAULT_APP_NAME`), `zod`-Schemas, OpenAPI-3.1-Definitionen, eingebaute DSP-Presets und typisierte Fehlerklassen (`SonoraError`).
- **`@sonora/db`**: `better-sqlite3`-Datenbankschicht (`WAL`-Modus), vorwärtsgerichtete SQL-Migrationen (`001`–`008`), FTS5-Volltextsuche (`tracks_fts`), SQL-Filterung/Sortierung, Playback-State/Progress und parametrisierte Repositories.
- **`@sonora/scanner`**: Asynchroner, inkrementeller Audio-Scanner (`music-metadata` + `ffmpeg`), SHA-256 Move/Rename-Erkennung, Cover-Thumbnail-Generator und 24-D-Audio-Feature-Extraktor.
- **`@sonora/subsonic`**: OpenSubsonic (`v1.16.1`) Protokoll-Mapper und XML/JSON-Serializer.
- **`@sonora/server`**: Fastify-HTTP-Server (`/api/v1/*`, `/api/stream/*`, `/rest/*`, `/healthz`, `/metrics`), Argon2id-Authentifizierung, Rate-Limiting, `LibrarySyncService` (Auto-Sync & Mount-Discovery), Transcoding-Pipeline und Jam-/Party-SSE-Engine.
- **`@sonora/web`**: React 19 + Vite + TanStack Query Studio-PWA mit Web-Audio-DSP-Graph, 10-Band-EQ, Multi-Root-Ordner-Browser, Mediathek-Umschalter, Party-Modus, Admin-Remote und Design System v2.

### Dokumentations-Index

- [Engineering Charter (`AGENTS.md`)](./AGENTS.md)
- [Contributing Guide (`CONTRIBUTING.md`)](./CONTRIBUTING.md)
- [Architecture Overview](./docs/architecture/overview.md)
- [Data Model & ERD](./docs/architecture/data-model.md)
- [Security Architecture & Hardening](./docs/architecture/security.md)
- [Audio Streaming & Transcoding Pipeline](./docs/architecture/streaming.md)
- [Design System v2 & PWA Client Architecture](./docs/architecture/design-system.md)
- [Operations, Backup & Upgrade Guide](./docs/architecture/operations.md)
- [REST API v1 & OpenAPI 3.1 Reference](./docs/api/rest-v1.md)
- [OpenSubsonic Compatibility Matrix](./docs/api/opensubsonic.md)
- [Third-Party License Inventory (`THIRD-PARTY.md`)](./THIRD-PARTY.md)
- [Changelog (`CHANGELOG.md`)](./CHANGELOG.md)

### Quality Gates

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

---

## 8. Lizenz

Veröffentlicht unter der [GNU Affero General Public License v3.0 (`AGPL-3.0-only`)](./LICENSE).
