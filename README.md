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

> [!TIP]
> **Interaktive UI-Vorschau (iOS 26 Liquid Glass Ultra):**
> Du kannst das komplette Sonora-Interface (iPhone & Desktop, OLED Dark & Alabaster Light, Vollbild-Player mit Beat-Hintergrund, Synced Lyrics, 12 Studio-FX-Filter & 10-Band-EQ, Warteschlange, anpassbare Song-Wischgesten, Party-QR & adaptive UPnP-Geräte-UIs für Devialet, Yamaha & Teufel) direkt im Browser testen:
> **[Interaktiven Prototyp öffnen (`docs/demo/index.html`)](docs/demo/index.html)** · **[Live via GitHub Pages](https://finnh2008.github.io/Sonora---Audio/demo/)** _(GitHub Pages auf Branch `main` / Ordner `/docs` aktivieren)_.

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
> **Betrieb im Heimnetz (Portainer / CasaOS per HTTP) vs. HTTPS Reverse-Proxy / Tailscale:**
> Im Standard-Produktionsbetrieb setzt Sonora das `Secure`-Cookie-Attribut sowie `Strict-Transport-Security` (nur HTTPS). Wenn du Sonora direkt im lokalen Heimnetz per **HTTP** (`http://<DEINE-LAN-IP>:3000`, z. B. über Portainer Stack) ohne TLS-Reverse-Proxy aufrufst, setze `ALLOW_INSECURE_LAN_COOKIES="true"`. Hinter einem HTTPS-Reverse-Proxy oder **Tailscale Serve** (`docker-compose.tailscale.yml`) belasse `ALLOW_INSECURE_LAN_COOKIES="false"` und setze `TRUST_PROXY="true"`, `FORCE_HTTPS="true"` sowie `PUBLIC_BASE_URL="https://<host>.<tailnet>.ts.net"` (`/dlna/*` und `/healthz` bleiben dabei automatisch im lokalen Heimnetz per HTTP für UPnP/DLNA-Lautsprecher wie Devialet, Yamaha oder Teufel erreichbar).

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

### Desktop Studio (OLED Dark & Liquid Glass)

![Sonora Desktop Studio (OLED Dark)](./docs/screenshots/desktop-studio.png)

### Mobile PWA — Start, Vollbild-Player & Klang-Studio

|              Start & Liquid-Glass-Navigation               |                   Vollbild-Player & Waveform                    |                12 Studio-FX-Filter & 10-Band-EQ                 |
| :--------------------------------------------------------: | :-------------------------------------------------------------: | :-------------------------------------------------------------: |
| ![Sonora Mobile Start](./docs/screenshots/mobile-home.png) | ![Sonora Vollbild-Player](./docs/screenshots/mobile-player.png) | ![Sonora Klang-Studio & DSP](./docs/screenshots/mobile-dsp.png) |

### Party-QR (LAN-WLAN) & Adaptive UPnP-Geräte-UIs

|                     Party & Remote (LAN-IP QR-Code)                     |                        Devialet Phantom II (360°-Ring)                        |                    Teufel 3sixty (LED-Pegelsäule)                     |
| :---------------------------------------------------------------------: | :---------------------------------------------------------------------------: | :-------------------------------------------------------------------: |
| ![Sonora Party & Remote LAN QR](./docs/screenshots/mobile-party-qr.png) | ![Sonora Devialet Phantom II UI](./docs/screenshots/mobile-upnp-devialet.png) | ![Sonora Teufel 3sixty UI](./docs/screenshots/mobile-upnp-teufel.png) |

| Bereich                                    | Highlights                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Liquid-Glass-UI, Light/Dark & Mobile**   | Durchgängig deutsche Oberfläche (`<html lang="de">`) in reinem OLED-Schwarz (`#000000`) & WCAG-AA-kontrastgeprüftem Alabaster-Light-Mode, „Heute für dich“-Spotlight-Hero mit `Weiterspielen`-Leiste & `Hi-Res Lossless`-Chips, schwebende iOS-26-Liquid-Glass-Tab-Bar (`Start`, `Mediathek`, `Radio`, `Mehr` mit aufklappendem Inline-Tray + abgesetzter Daumen-Schnellsuche), anpassbare Song-Wischgesten sowie optionale adaptive UPnP-Geräte-UIs (`Devialet`, `Yamaha`, `Teufel`).                                                                                                                                                                                                                                      |
| **2-Phasen Instant-Ingest & `:ro`-Editor** | **Phase 1 (Skeleton-Ingest)** macht zehntausende Tracks in Sekunden sofort abspielbar und per FTS5 durchsuchbar (`metadataStatus: 'discovered'`). **Phase 2 (`BackgroundEnrichmentManager`)** liest mit strikter **Embedded-First**-Priorität eingebettete Tags, Cover (`256px`/`512px`), SHA-256-Hashes, Lyrics-Vorab-Cache und Künstler-Sidecars (`artist.nfo`/`artist.jpg`) ein und ergänzt bei aktiviertem Opt-In (`metadata.lookup_enabled`) fehlende Album-Cover/Jahre/Biografien via MusicBrainz & Cover Art Archive. Inkl. `:ro`-sicherem **Metadaten-Overlay-Editor** mit Feldsperren (`metadataLockedFields`) für Titel, Alben (`releaseType`: Album/EP/Single/Live/Compilation/Soundtrack) und Künstler (`bio`). |
| **Ordner-Browser & Kuratierte Sammlungen** | Echter serverseitiger **Ordner-Browser** (`Ordner`) über die Dateistruktur jeder Mediathek, kuratierte **Sammlungen (`Collections`)** für Alben, Künstler und Titel, **Cross-Device-Resume** („Weiterspielen“ + serverseitige Queue-Synchronisation kompatibel mit OpenSubsonic `getPlayQueue`/`savePlayQueue`), **M3U/M3U8-Playlist-Import & -Export**, **Original-Datei-Download (`?download=1`)** und **PWA Offline-Audio-Cache (`sonora-offline-audio-v1`)**.                                                                                                                                                                                                                                                           |
| **Studio Queue Player, 10-Band-EQ & DSP**  | Deterministische Warteschlange (`Als Nächstes`, `Zur Warteschlange`, Drag/Move, Shuffle, Repeat), Gapless Preloading, **64-Bin Waveform Seekbar**, **ReplayGain-Modi (`Aus` / `Titel` / `Album`)**, **Wiedergabegeschwindigkeit (`0.5×–2.0×`)**, einstellbares Crossfading (`0–12 s`), Sleep-Timer sowie **10-Band Equalizer (`32 Hz–16 kHz` + 10 EQ-Presets)** und **12 Studio-FX-Klangprofile** (`Slowed + Reverb`, `Nightcore`, `8D Audio`, `Lo-Fi`, `Concert Hall` u.v.m.) inkl. serverseitigem `ffmpeg`-Download-Rendering.                                                                                                                                                                                            |
| **Party & Remote (QR-Jukebox & Cockpit)**  | Vereinheitlichtes **Party & Remote**-Studio: Erzeugt einen scannbaren QR-Code fürs lokale WLAN. Gäste können ohne Account Lieder suchen (inkl. Cover-Grafiken über `/api/v1/party/:inviteCode/cover/:id`) und einreihen (mit Song-Limit, Cooldown-Timer, Direkt- oder Freigabe-Modus), während Hosts & Admins im Live-Remote-Cockpit Transport, Position, Lautstärke, DSP-Profile und Warteschlange steuern.                                                                                                                                                                                                                                                                                                                |
| **Discovery Hubs, Radios & Sonic Journey** | Hintergrund-Analyse (BPM, musikalische Tonart, LUFS-Lautheit, Tanzbarkeit, Energie, 24-D-Audio-Embeddings & 64-Bin-Wellenformen), **Discovery Hubs** (`Neu hinzugefügt`, `Wiederentdecken`, `Stimmungs-Hubs`, `Jahrzehnte`), 1-Klick **Track-, Album-, Künstler-, Genre- & Jahrzehnt-Radios**, **Sonic Journey** (`/api/v1/mix/journey` Klangreise zwischen Start- und Ziel-Track), regelbasierte **Smart-Playlists** sowie optionale lokale KI-Playlists über Ollama.                                                                                                                                                                                                                                                      |
| **LRC-Lyrics, Scrobbling & Statistik**     | Synchronisierte Echtzeit-Liedtexte (`LRC` mit Embedded-First-Priorität vor `.lrc`-Sidecars und LRCLIB-Cache), ListenBrainz-Scrobbling mit Offline-Warteschlange und persönliche Hörstatistiken (`Year in Review`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **OpenSubsonic API (`v1.16.1`)**           | Volle Unterstützung für native Mobile- und Desktop-Apps (`Symfonium`, `Amperfy`, `Feishin`, `Supersonic`, `DSub`) unter `/rest/*` (JSON & XML) – inkl. `getMusicFolders`, `getIndexes`, `getMusicDirectory`, `getAlbumList2`, `search3`, `getGenres`, `setRating`, `getLyrics`/`getLyricsBySongId`, `getPlayQueue`/`savePlayQueue`, gerätebezogenen API-Keys (`snr_key_...`) sowie 1-Klick-Verbindungskarte unter **Konto & API-Schlüssel**.                                                                                                                                                                                                                                                                                |
| **DLNA / UPnP & Dateityp-Filter**          | Integrierter UPnP `MediaServer:1` (`/dlna/device.xml`, SSDP-Discovery, LAN-Only-Schutz) für Hi-Fi-Receiver, Smart-TVs & DLNA-Clients – mit direktem Hauptordner **„Nach Dateityp“** (`FLAC`, `WAV`, `MP3`, `AAC`, `Opus`, `Vorbis` jeweils nach Titeln, Alben & Künstlern gefiltert), UPnP-`res@protocolInfo`-Suche, Format-Chips in `Titel` sowie `GET /api/v1/codecs`.                                                                                                                                                                                                                                                                                                                                                    |
| **Admin-Studio, Webhooks & Sicherheit**    | Multi-Root Mount-Erkennung (`/music`, `/media`, `/mnt`, `EXTRA_MEDIA_ROOTS`), Datenschutz-Trennung (`GET /api/v1/libraries` verbirgt Host-`rootPath` vor Standardnutzern), **pro Benutzer steuerbare Mediathek-Zugriffsrechte (`GET/PUT /api/admin/users/:id/libraries`)**, sicherer Ordnerbrowser mit `realpathSync`-Symlinkschutz, 2-Phasen-Scanner & Enrichment-Monitor, live konfigurierbarer DLNA-Server (`DlnaSection`), **SSRF-geschützte Webhooks** (`track.play`, `track.scrobble`, `scan.completed` mit HMAC-SHA256), Einladungsverwaltung, API-Key-Widerruf und Audit-Log.                                                                                                                                       |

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

| Variable                      | Standardwert                     | Beschreibung                                                                                                                                     |
| :---------------------------- | :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_NAME`                    | `"Sonora"`                       | Zentraler Anwendungsname für UI, OpenAPI und `/healthz`.                                                                                         |
| `NODE_ENV`                    | `"development"`                  | `development`, `production` oder `test` (`production` aktiviert `Secure`-Cookies & `HSTS`).                                                      |
| `HOST`                        | `"0.0.0.0"`                      | HTTP-Bind-Adresse.                                                                                                                               |
| `PORT`                        | `3000`                           | HTTP-Port.                                                                                                                                       |
| `TRUST_PROXY`                 | `"false"`                        | Auf `"true"` setzen, wenn Sonora hinter einem Reverse-Proxy (Tailscale Serve, Caddy, Nginx, Traefik) läuft.                                      |
| `FORCE_HTTPS`                 | `"false"`                        | Erzwingt HTTPS (`308`-Redirect auf `PUBLIC_BASE_URL` bzw. `426 Upgrade Required` + `HSTS`); lässt `/dlna/*` und `/healthz` für LAN-Geräte frei.  |
| `PUBLIC_BASE_URL`             | `""`                             | Kanonische HTTPS-Basis-URL (z. B. `"https://sonora.tailnet.ts.net"`) für sichere `FORCE_HTTPS`-Weiterleitungen ohne Host-Header-Manipulation.    |
| `ALLOW_INSECURE_LAN_COOKIES`  | `"false"`                        | Opt-in für HTTP-LAN-Betrieb (z. B. Portainer `http://<LAN-IP>:3000`); deaktiviert `Secure` & `HSTS`.                                             |
| `DATABASE_PATH`               | `"./data/sonora.db"`             | Pfad zur SQLite-Datenbankdatei (in Docker: `/data/sonora.db`).                                                                                   |
| `MEDIA_ROOT`                  | `"./music"`                      | Wurzelverzeichnis für Musikdateien (in Docker: `/music`).                                                                                        |
| `EXTRA_MEDIA_ROOTS`           | `""`                             | Komma-/Semikolon-getrennte Liste zusätzlicher gemounteter Medienordner (z. B. `/media/flac,/mnt/nas`).                                           |
| `AUTO_CREATE_DEFAULT_LIBRARY` | `"true"`                         | Registriert & scannt beim Start automatisch ein lesbares Mount-Volume, falls noch keine Mediathek existiert.                                     |
| `FS_WATCHER_ENABLED`          | `"true"`                         | Aktiviert den nativen `fs.watch`-Live-Watcher (`LibrarySyncService`) für inkrementelle Auto-Scans.                                               |
| `FS_WATCHER_DEBOUNCE_MS`      | `4000`                           | Debounce-Verzögerung des Watchers vor Auslösen des Auto-Scans in Millisekunden (`500–300000`).                                                   |
| `MUSIC_HOST_PATH`             | `"./music"`                      | Host-Pfad für `docker-compose.yml`, der nach `/music:ro` gemountet wird.                                                                         |
| `LOG_LEVEL`                   | `"info"`                         | Pino Log-Level: `fatal`, `error`, `warn`, `info`, `debug`, `trace` oder `silent`.                                                                |
| `SETUP_TOKEN_REQUIRED`        | `"false"`                        | Wenn `"true"`, wird beim allerersten Start ein Einmal-Setup-Token im Server-Log ausgegeben.                                                      |
| `SESSION_TTL_HOURS`           | `168`                            | Gültigkeitsdauer von Browser-Sessions in Stunden (`1–8760`, Standard `168` = 7 Tage).                                                            |
| `MAX_CONCURRENT_TRANSCODES`   | `2`                              | Maximale Anzahl gleichzeitiger `ffmpeg`-Transkodierungsprozesse (`1–32`).                                                                        |
| `TRANSCODE_CACHE_DIR`         | `"./data/transcode-cache"`       | Verzeichnis für den Transcode-LRU-Cache (in Docker: `/data/transcode-cache`).                                                                    |
| `TRANSCODE_CACHE_MAX_BYTES`   | `536870912`                      | Maximale Größe des Transcode-Caches in Bytes (`512 MiB`, `0` = Cache deaktiviert).                                                               |
| `COVER_CACHE_DIR`             | `"./data/covers"`                | Verzeichnis für extrahierte Cover-Thumbnails (in Docker: `/data/covers`).                                                                        |
| `MAX_CONCURRENT_RENDERS`      | `2`                              | Maximale Anzahl gleichzeitiger serverseitiger `ffmpeg`-Effekt-Renderings (`1–32`).                                                               |
| `MAX_RENDER_QUEUE_SIZE`       | `16`                             | Maximale Größe der Warteschlange für serverseitige DSP-Effekt-Renderings (`1–256`).                                                              |
| `RENDER_CACHE_DIR`            | `"./data/render-cache"`          | Verzeichnis für gerenderte DSP-Preset-Audiodateien (in Docker: `/data/render-cache`).                                                            |
| `RENDER_CACHE_MAX_BYTES`      | `536870912`                      | Maximale Größe des Effekt-Render-LRU-Caches in Bytes (`512 MiB`, `0` = flüchtige Einzelauslieferung).                                            |
| `AUDIO_ANALYSIS_ENABLED`      | `"true"`                         | Aktiviert die Hintergrund-Audioanalyse (BPM, Tonart, LUFS, 24-D-Embeddings).                                                                     |
| `AUDIO_ANALYSIS_THROTTLE_MS`  | `50`                             | Pause in Millisekunden zwischen analysierten Tracks (`0–60000`) zur CPU-Entlastung.                                                              |
| `ESSENTIA_BINARY_PATH`        | `""`                             | Optionaler Pfad zum nativen `essentia_streaming_extractor_music`-Binary (`AGPL-3.0`).                                                            |
| `LRCLIB_ENABLED`              | `"true"`                         | Aktiviert den optionalen Abruf synchronisierter Liedtexte über LRCLIB (mit SQLite-Cache).                                                        |
| `LRCLIB_BASE_URL`             | `"https://lrclib.net"`           | Basis-URL für den LRCLIB-Liedtextdienst (`http`/`https`, SSRF-validiert).                                                                        |
| `LISTENBRAINZ_BASE_URL`       | `"https://api.listenbrainz.org"` | Standard-Basis-URL für ListenBrainz-Scrobbling (`http`/`https`, SSRF-validiert).                                                                 |
| `DLNA_ENABLED`                | `"false"`                        | Aktiviert den integrierten UPnP/DLNA `MediaServer:1` (`/dlna/device.xml` & SSDP).                                                                |
| `DLNA_LAN_ONLY`               | `"true"`                         | Beschränkt DLNA- und SSDP-Zugriffe auf private/lokale Heimnetz-IPs (`true`) oder öffnet alle IPs (`false`).                                      |
| `DLNA_FRIENDLY_NAME`          | `""`                             | Optionaler Gerätename im Heimnetz (Standard: `APP_NAME`).                                                                                        |
| `DLNA_ADVERTISE_HOST`         | `""`                             | Optionale feste LAN-IP oder Basis-URL für SSDP-`LOCATION`- und Stream-Links (z. B. `192.168.178.20:3000`).                                       |
| `DLNA_SSDP_PORT`              | `1900`                           | UDP-Multicast-Port für SSDP (`1900`; `0` deaktiviert SSDP bei aktivem HTTP-`/dlna/*`; in Docker `network_mode: host` für SSDP-Multicast nutzen). |
| `AI_PLAYLISTS_ENABLED`        | `"false"`                        | Aktiviert natürliche Sprach-Playlists über einen lokalen OpenAI-kompatiblen Endpunkt (z. B. Ollama).                                             |
| `AI_LLM_BASE_URL`             | `"http://127.0.0.1:11434/v1"`    | Basis-URL des OpenAI-kompatiblen LLM-Endpunkts für KI-Playlists.                                                                                 |
| `AI_LLM_MODEL`                | `"llama3.2"`                     | Modellname für KI-Playlist-Übersetzungen auf dem konfigurierten LLM-Endpunkt.                                                                    |
| `AI_LLM_TIMEOUT_MS`           | `15000`                          | Zeitlimit pro LLM-Anfrage in Millisekunden (`500–120000`).                                                                                       |
| `METRICS_ENABLED`             | `"false"`                        | Stellt bei `"true"` Prometheus-Metriken unter `GET /metrics` bereit.                                                                             |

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

- **`@sonora/core`**: Zentrale Konstanten (`DEFAULT_APP_NAME`), `zod`-Schemas, OpenAPI-3.1-Definitionen, eingebaute 10-Band-EQ- & 12-Studio-FX-Presets und typisierte Fehlerklassen (`SonoraError`).
- **`@sonora/db`**: `better-sqlite3`-Datenbankschicht (`WAL`-Modus), vorwärtsgerichtete SQL-Migrationen (`001`–`010`), FTS5-Volltextsuche (`tracks_fts`), pro Benutzer steuerbare Mediathek-Zugriffsrechte (`user_library_access`), SQL-Filterung/Sortierung, Sammlungen (`collections`), Webhooks (`webhooks`), Metadaten-Overlay-Sperren (`metadataLockedFields`), Playback-State/Progress und parametrisierte Repositories.
- **`@sonora/scanner`**: 2-Phasen Instant-Playable Audio-Scanner (`scanLibrary` + `BackgroundEnrichmentManager`) mit strikter Embedded-First-Metadaten- & Lyrics-Priorität, optionalem MusicBrainz- & Cover-Art-Archive-Fallback (`metadata.lookup_enabled`), SHA-256 Move/Rename-Erkennung, Cover-Thumbnail-Generator (`256px`/`512px`) und 24-D-Audio-Feature-/64-Bin-Wellenform-Extraktor (`BackgroundAnalysisManager`).
- **`@sonora/subsonic`**: OpenSubsonic (`v1.16.1`) Protokoll-Mapper und XML/JSON-Serializer.
- **`@sonora/server`**: Fastify-HTTP-Server (`/api/v1/*`, `/api/stream/*`, `/rest/*`, `/dlna/*`, `/healthz`, `/metrics`), Argon2id-Authentifizierung, Pro-Benutzer-Mediathek-Autorisierung, Rate-Limiting, `LibrarySyncService` (Auto-Sync & Mount-Discovery), UPnP/DLNA `MediaServer:1` & SSDP (`dlna.ts`), SSRF-geschützter Webhook-Dispatcher, Transcoding-Pipeline und Jam-/Party-SSE-Engine.
- **`@sonora/web`**: React 19 + Vite + TanStack Query Studio-PWA mit Web-Audio-DSP-Graph, 10-Band-EQ (`32 Hz–16 kHz`), 64-Bin-Waveform-Seekbar, ReplayGain-Modi (`Aus`/`Titel`/`Album`), Wiedergabegeschwindigkeit, kuratierten Sammlungen, Discovery Hubs, Künstler-/Genre-/Jahrzehnt-Radios, Sonic Journey, M3U8-Import/Export, Offline-Audio-Cache und Design System v2.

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
