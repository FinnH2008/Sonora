<div align="center">

<img src="./packages/web/public/sonora-logo.png" alt="Sonora Logo" width="108" height="108" style="border-radius: 24px;" />

# Sonora

**Self-Hosted Hi-Res Audio Streaming Server · Mobile-First PWA · UPnP/DLNA · Chromecast · Party-QR · OpenSubsonic**

Deine eigene Musiksammlung — kompromisslos lokal, verlustfrei gestreamt und gestaltet wie eine native iOS-/Studio-App.

<p>
  <a href="https://github.com/FinnH2008/Sonora/actions/workflows/ci.yml">
    <img src="https://github.com/FinnH2008/Sonora/actions/workflows/ci.yml/badge.svg" alt="CI Status" />
  </a>
  <a href="https://github.com/FinnH2008/Sonora/actions/workflows/release.yml">
    <img src="https://github.com/FinnH2008/Sonora/actions/workflows/release.yml/badge.svg" alt="Release & Multi-Arch Docker" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/Lizenz-AGPL--3.0--only-fa243c?style=flat" alt="License AGPL-3.0-only" />
  </a>
  <a href="./docs/api/opensubsonic.md">
    <img src="https://img.shields.io/badge/OpenSubsonic-v1.16.1-1f6feb?style=flat" alt="OpenSubsonic v1.16.1" />
  </a>
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ed?style=flat&logo=docker&logoColor=white" alt="Docker Multi-Arch" />
  <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat&logo=node.js&logoColor=white" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat&logo=typescript&logoColor=white" alt="TypeScript Strict" />
</p>

<p>
  <a href="#schnellstart">
    <img src="https://img.shields.io/badge/🚀%20Docker%20Schnellstart-60%20Sekunden-18181b?style=for-the-badge" alt="Docker Schnellstart" />
  </a>
</p>

<p>
  <a href="#videos">Videos</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#highlights">Highlights</a> ·
  <a href="#schnellstart">Docker-Start</a> ·
  <a href="#clients">Clients &amp; UPnP</a> ·
  <a href="#konfiguration">Konfiguration</a> ·
  <a href="#architektur">Architektur</a>
</p>

<br />

<img src="./docs/screenshots/desktop-studio.webp" alt="Sonora am Desktop: Startseite mit schwebender Player-Leiste" width="100%" />

</div>

---

<a id="videos"></a>

## 🎬 Videos

Beide Videos zeigen die echte App in Bewegung. Ein Klick aufs Bild öffnet das Video.

|                                     Sonora in 66 Sekunden                                      |                               Erklärvideo: So funktioniert Sonora                                |
| :--------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------: |
| [![Marketing-Video ansehen](./docs/videos/marketing.webp)](./docs/videos/sonora-marketing.mp4) | [![Erklärvideo ansehen](./docs/videos/erklaervideo.webp)](./docs/videos/sonora-erklaervideo.mp4) |

Das Erklärvideo dauert rund zwei Minuten, führt von der Installation bis zur Party und hat deutsche Untertitel ([SRT](./docs/videos/sonora-erklaervideo.de.srt)). Musik und Cover stehen unter CC0 1.0, die Quellen nennt [THIRD-PARTY.md](./THIRD-PARTY.md#5-demo-videos).

---

<a id="highlights"></a>

## ✨ Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎧 Lossless Streaming &amp; Studio DSP</h3>
      Bit-genaues HTTP-<code>206</code>-Range-Streaming für <code>FLAC</code>, <code>WAV</code>, <code>ALAC</code>, <code>MP3</code>, <code>AAC</code>, <code>Opus</code>, <code>OGG</code> &amp; <code>AIFF</code>, On-the-Fly-<code>ffmpeg</code>-Transcoding mit LRU-Cache, Gapless Playback, 64-Bin-Waveform-Seekbar, ReplayGain (<code>Aus</code>/<code>Titel</code>/<code>Album</code>), <strong>10-Band-EQ</strong> (<code>32 Hz–16 kHz</code>) und <strong>12 Studio-FX-Filter</strong> (<code>Slowed + Reverb</code>, <code>Nightcore</code>, <code>8D Audio</code>, <code>Lo-Fi</code> u.v.m.) inkl. serverseitigem Download-Rendering.
    </td>
    <td width="50%" valign="top">
      <h3>📱 Mobile-First PWA</h3>
      Durchgängig deutsche Oberfläche (<code>&lt;html lang="de"&gt;</code>) in Dunkel und Hell (alle Texte WCAG AA). Jede Seite hat ihre eigene animierte Bühne; wer Bewegung reduziert, bekommt sie still. Schwebende Leiste mit vier Bereichen, konfigurierbare Wischgesten, Offline-Audio-Cache, drei wählbare Logos und sechs Akzentfarben.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎉 Party-QR-Jukebox &amp; Großbild</h3>
      Erzeugt automatisch einen scannbaren <strong>LAN-IP-QR-Code</strong> (<code>http://&lt;LAN-IP&gt;:3000/?party=CODE</code>), der im lokalen WLAN auch bei aktiviertem Tailscale/<code>FORCE_HTTPS</code> direkt auf jedem Smartphone funktioniert — ganz ohne Gast-Account. Mit Song-Limit, Cooldown, Direkt-/Freigabe-Modus und Live-Host-Cockpit via SSE.
    </td>
    <td width="50%" valign="top">
      <h3>🔊 UPnP/DLNA &amp; Geräte-Stile</h3>
      Integrierter UPnP <code>MediaServer:1</code> (SSDP + Dateityp-Ordner) sowie LAN-Control-Point zum direkten Casten &amp; Steuern von Lautsprechern und Receivern – Sonora spielt übertragene Warteschlangen selbst weiter, auch auf Geräten ohne Gapless-Unterstützung. Optional wählt Sonora für erkannte Geräte einen passenden Geräte-Stil für den Vollbild-Player, der bei verbundenem Lautsprecher zu dessen Fernbedienung wird: <strong>Kugel</strong> (Gold-Lautstärkering), <strong>Receiver</strong> (Bernstein-Display &amp; Drehregler), <strong>Tischradio</strong> (Lautsprechergitter &amp; LED-Pegelsäule), <strong>Streamer</strong>, <strong>Graphit</strong> und <strong>Stein</strong>. Läuft auf dem PC die <a href="https://github.com/FinnH2008/sonora-desktop">Windows-App</a>, steht auch er in der Geräteliste und lässt sich samt Filtern vom Handy steuern. <strong>Chromecasts</strong> und andere Cast-Lautsprecher stehen ebenfalls in der Liste; findet die Suche sie nicht (Docker ohne <code>network_mode: host</code>), trägt man die IP-Adresse ein und setzt <code>DLNA_ADVERTISE_HOST</code>.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ 2-Phasen Instant-Ingest &amp; 24-D Analyse</h3>
      <strong>Phase 1</strong> macht zehntausende Tracks in Sekunden abspielbar und per SQLite-FTS5 durchsuchbar; <strong>Phase 2</strong> reichert Tags, <code>256px</code>/<code>512px</code>-Cover, SHA-256-Hashes, Lyrics und Künstlerbilder im Hintergrund an — komplett <code>:ro</code>-sicher mit Datenbank-Metadaten-Overlay. Inkl. 24-D-Audio-Analyse (BPM, Tonart, LUFS), Discovery Hubs, Track-/Album-/Genre-/Jahrzehnt-Radios, Sonic Journey, Smart-Playlists &amp; optionalem Ollama-KI-Playlist-Builder.
    </td>
    <td width="50%" valign="top">
      <h3>🔌 OpenSubsonic, Internet-Radio &amp; Sicherheit</h3>
      Kompatibel mit <strong>OpenSubsonic <code>v1.16.1</code></strong> (<code>/rest/*</code>, JSON &amp; XML, API-Key- &amp; Argon2id-Auth — niemals unsicheres MD5). Dazu SSRF-geschütztes Live-Internet-Radio-Relay (inkl. Radio-Browser-Verzeichnis), LRC-Lyrics, Last.fm und ListenBrainz-Scrobbling, HMAC-Webhooks, Pro-Benutzer-Mediathek-Rechte und gehärteter Non-Root-Docker-Container.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🌌 Musik-Galaxie &amp; Karaoke</h3>
      In der <strong>Galaxie</strong> ist jeder Titel ein Stern, und ähnliche Musik liegt nah beieinander. Tippe einen Stern an oder zieh eine Linie hindurch, und daraus wird eine Playlist. Auf der <strong>Karaoke-Bühne</strong> läuft der Songtext groß mit, und du regelst, wie viel von der Originalstimme bleibt.
    </td>
    <td width="50%" valign="top">
      <h3>⏰ Wecker, Rundgang &amp; kleine Extras</h3>
      Der <strong>Musik-Wecker</strong> spielt auf einem Lautsprecher im Haus und wird langsam lauter. Seiten, Player und Menüs gibt es in zwei Looks, <strong>Neu</strong> und <strong>Klassisch</strong>, beide hell und dunkel; beim ersten Start wischt man zwischen den Vorschauen und wählt. Beim ersten Start führt ein <strong>Rundgang</strong> in sechs Kapiteln durch die App, vieles probierst du dabei gleich aus. Dazu Kleinigkeiten: Das Herz deiner Favoriten schlägt im Takt, die Platte knistert in der Auslaufrille, im Browser-Tab dreht sich das Cover, und an Weihnachten schneit es.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📖 Kopfkino: Podcasts &amp; Hörbücher</h3>
      Ein eigener Raum neben der Musik, mit eigener Leiste und eigenem Player. <strong>Podcasts</strong> suchen und abonnieren, neue Folgen kommen von selbst. <strong>Hörbücher</strong> aus dem eigenen Ordner stehen als Buchrücken im Regal, mit Kapiteln und Cover, dazu kostenlose Klassiker von LibriVox. Sonora merkt sich jede Stelle auf allen Geräten, der Schlaf-Timer ist eine Leselampe.
    </td>
    <td width="50%" valign="top">
      <h3>📼 Sicherung &amp; feste Versionen</h3>
      Jede Nacht und vor jedem Update sichert Sonora Playlists, Favoriten, Verlauf und Einstellungen von selbst. Jeder Stand steht als Kassette im Regal und lässt sich mit einem Tipp zurückholen. Jede Version des Servers bleibt unter ihrer Nummer verfügbar.
    </td>
  </tr>
</table>

---

<a id="screenshots"></a>

## 📸 Screenshots

### Anmeldung

<img src="./docs/screenshots/desktop-login.webp" alt="Anmeldung: sechs Saiten schwingen beim Tippen" width="100%" />

### Menüs: am Handy eine Fläche, am Computer eine Bühne

<img src="./docs/screenshots/desktop-menu.webp" alt="Das Menü „Mehr“ füllt am Computer den ganzen Bildschirm mit großen Namen" width="100%" />

<img src="./docs/screenshots/mobile-menu.webp" alt="Das Menü „Mehr“ am Handy" width="33%" />

### Start, Player & Klang-Labor

|                            Start                            |                                  Player                                  |                                 Klang-Labor                                 |
| :---------------------------------------------------------: | :----------------------------------------------------------------------: | :-------------------------------------------------------------------------: |
| ![Startseite am Handy](./docs/screenshots/mobile-home.webp) | ![Vollbild-Player mit Wellenform](./docs/screenshots/mobile-player.webp) | ![Klang-Labor mit der Filterwelt Lo-Fi](./docs/screenshots/mobile-dsp.webp) |

### Plattenspieler, Party & Lautsprecher

|                       Player als Plattenspieler                        |                       Party mit QR-Code                       |                                 Lautsprecher                                 |
| :--------------------------------------------------------------------: | :-----------------------------------------------------------: | :--------------------------------------------------------------------------: |
| ![Player als Plattenspieler](./docs/screenshots/mobile-turntable.webp) | ![Party mit QR-Code](./docs/screenshots/mobile-party-qr.webp) | ![Lautsprecher für die Musik wählen](./docs/screenshots/mobile-speaker.webp) |

### Galaxie, Karaoke, Wecker & Rundgang

|                                             Galaxie                                              |                                         Karaoke                                         |                                 Wecker                                  |                                        Rundgang                                        |
| :----------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------: | :---------------------------------------------------------------------: | :------------------------------------------------------------------------------------: |
| ![Galaxie: eine Linie durch die Sterne wird zur Playlist](./docs/screenshots/mobile-galaxy.webp) | ![Karaoke-Bühne mit Scheinwerfern und Publikum](./docs/screenshots/mobile-karaoke.webp) | ![Musik-Wecker mit Sonnenaufgang](./docs/screenshots/mobile-alarm.webp) | ![Rundgang: Schritt für Schritt durch den Player](./docs/screenshots/mobile-tour.webp) |

---

<a id="schnellstart"></a>

## 🚀 Schnellstart mit Docker

Sonora läuft in einem einzigen, gehärteten Multi-Arch-Container (`linux/amd64` & `linux/arm64`, `node:22-bookworm-slim` + `ffmpeg`, Non-Root-User `node`). Alle persistenten Daten liegen in `/data`, deine Master-Musikdateien werden schreibgeschützt (`:ro`) unter `/music` eingebunden.

### 1. Starten

Drei Zeilen genügen, ein Klon des Repositorys ist nicht nötig. Trag in der zweiten deinen Musikordner ein:

```bash
mkdir sonora && cd sonora && curl -fsSLO https://raw.githubusercontent.com/FinnH2008/Sonora/main/docker-compose.yml
echo "MUSIC_HOST_PATH='/pfad/zu/deiner/musik'" > .env
docker compose up -d
```

**Mit Portainer:** Stack anlegen, die [docker-compose.yml](./docker-compose.yml) einfügen und unter „Environment variables“ `MUSIC_HOST_PATH` mit deinem Musikordner eintragen, ohne Anführungszeichen.

Der Pfad ist immer der vollständige Pfad auf dem Server:

| System   | Beispiel            |
| :------- | :------------------ |
| Linux    | `/mnt/media/Musik`  |
| Synology | `/volume1/music`    |
| Unraid   | `/mnt/user/musik`   |
| TrueNAS  | `/mnt/tank/musik`   |
| CasaOS   | `/DATA/Media/Music` |
| Windows  | `D:/Musik`          |

Eine Netzwerkfreigabe (`\\nas\musik`) bindest du zuerst auf dem Server ein. Ohne `MUSIC_HOST_PATH` nimmt Sonora den Ordner `./music`. Ändern kannst du ihn jederzeit: Die App zeigt dir bei der Einrichtung und unter `Verwaltung → Musik`, was eingetragen ist, ob der Pfad stimmt und was du kopieren musst.

**Hörbücher** kommen in einen eigenen Ordner, den du genauso unter `AUDIOBOOKS_HOST_PATH` einträgst: ein Ordner je Buch, oder eine einzelne `.m4b`. CD-Ordner darin gehören zusammen, Titel, Sprecher, Kapitel und Cover kommen aus den Dateien. Podcasts und die freien Bücher von LibriVox brauchen keinen Ordner.

- **Aktualisieren:** `docker compose pull && docker compose up -d`. Beim nächsten Öffnen zeigt die App, was neu ist.
- **Feste Version:** Ab 1.8.0 bleibt jede Version unter ihrer Nummer verfügbar. Mit `SONORA_VERSION=1.8.0` (in der `.env` oder in Portainer unter „Environment variables“) bleibt Sonora dort, ohne die Variable kommt immer das Neueste.
- **Zurück nach einem Update:** `SONORA_VERSION` auf die alte Nummer setzen, den Stack neu ausrollen und unter „Verwaltung“ → „Sicherung“ die Kassette „Vor einem Update“ zurückspielen.
- **Sicherung:** Sonora sichert sich jede Nacht und vor jedem Update selbst. Zurück geht es mit einem Tipp unter „Verwaltung“ → „Sicherung“. Ab und zu eine Sicherung herunterladen schützt auch vor einem kaputten Datenträger.
- **Selbst bauen:** Repository klonen und `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`

Öffne danach **`http://localhost:3000`** (oder im Heimnetz `http://<DEINE-LAN-IP>:3000`) und schließe das geführte **First-Run-Onboarding** ab:

1. **Admin-Konto anlegen** (`/api/setup` wird anschließend dauerhaft mit `404` gesperrt).
2. **Musikordner verbinden** — Sonora erkennt `/music`, `/media/*`, `/mnt/*` sowie `EXTRA_MEDIA_ROOTS` automatisch inkl. Berechtigungs-Check.
3. **Sofort loshören** — dank 2-Phasen-Ingest & Live-Watcher (`FS_WATCHER_ENABLED="true"`) bleibt die Mediathek automatisch aktuell.

### 2. Betriebsmodi: Heimnetz (HTTP) vs. Tailscale / Reverse-Proxy (HTTPS)

| Szenario                                                     | Empfohlene Konfiguration                                                                                                                                                                 | Hinweis                                                                                                                                                                                                            |
| :----------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Heimnetz mit eigenem Zertifikat** _(empfohlen ohne Proxy)_ | Schalter in der Einrichtung oder unter `Verwaltung → Einstellungen`                                                                                                                      | Sonora stellt selbst ein Zertifikat aus und ist zusätzlich unter `https://<LAN-IP>:3443` erreichbar. Beim ersten Öffnen warnt der Browser; wer das Zertifikat auf dem Gerät installiert, sieht keine Warnung mehr. |
| **Heimnetz per HTTP** _(Portainer / CasaOS / NAS ohne TLS)_  | Ohne Einstellung, oder `ALLOW_INSECURE_LAN_COOKIES="true"`                                                                                                                               | Läuft sofort, aber unverschlüsselt. Ohne den Schalter vergisst der Browser die Anmeldung, sobald der Tab zu ist; mit ihm bleibt sie erhalten.                                                                      |
| **Tailscale Serve (HTTPS-Only)**                             | `PUBLIC_BASE_URL="https://sonora.<tailnet>.ts.net"`<br>`docker compose -f docker-compose.yml -f docker-compose.tailscale.yml up -d`<br>`sudo tailscale serve --bg http://127.0.0.1:3000` | Automatische Let's-Encrypt-Zertifikate ohne iOS-Warnungen. `/dlna/*`, `/healthz` und direkte RFC-1918-**Party-QR-Gästerouten** bleiben im lokalen WLAN automatisch erreichbar.                                     |
| **Caddy / Nginx / Traefik**                                  | `TRUST_PROXY="true"`, `FORCE_HTTPS="true"`, `PUBLIC_BASE_URL="https://music.example.com"`                                                                                                | Siehe fertige [Reverse-Proxy-Vorlagen](#reverse-proxy) weiter unten.                                                                                                                                               |

> [!TIP]
> **KI-Playlists sind im Stack enthalten:** Ollama startet mit (nur lokal auf `127.0.0.1:11434`) und Sonora lädt beim ersten Start einmalig Googles `gemma4:e2b` (4,6 GB, Apache-2.0). Die Seite „Beschreiben“ zeigt, wie weit der Download ist. Ein Wunsch dauert auf vier CPU-Kernen ohne GPU etwa 10 bis 20 Sekunden und braucht rund 6 GB freien RAM. Mit weniger Speicher wählst du in der Verwaltung unter „KI“ Qwen 3 4B (2,5 GB). Das Ollama-Image belegt zusätzlich rund 9 GB. Ohne KI: `docker compose up -d sonora` und `AI_PLAYLISTS_ENABLED="false"`. Läuft auf dem Server schon ein Ollama, setze `OLLAMA_PORT` auf einen freien Port. Das Modell bekommt nur deinen Wunsch und deine Genres, auf schnellen Rechnern dazu eine Vorauswahl aus der Datenbank. Dateipfade sieht es nie, und Titel erfinden kann es nicht. Danach redest du einfach weiter („finde ich gut, aber am Ende ruhiger“), und die Playlist baut sich vor deinen Augen um. In der [Windows-App](https://github.com/FinnH2008/sonora-desktop) kann die KI auch auf dem eigenen PC laufen, dann braucht der Server gar keine.

> [!TIP]
> **UPnP/DLNA SSDP-Discovery in Docker:** Für automatische Geräte-Erkennung im Heimnetz per UDP-Multicast (`1900`) empfiehlt sich `network_mode: host` (oder das Setzen von `DLNA_ADVERTISE_HOST="<DEINE-HOST-LAN-IP>"` bei Bridge-Networking, damit auch Party-QR-Codes und UPnP-Stream-URLs direkt auf die Host-IP zeigen).

### 3. Lokale Entwicklung (Node.js 22 + pnpm)

Voraussetzungen: **Node.js 22+**, **pnpm** (`corepack enable`) und **`ffmpeg`** im `PATH`.

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm build
pnpm start      # Produktion (dist)
# oder:
pnpm dev        # Entwicklung mit tsx
```

---

<a id="clients"></a>

## 🔌 Clients & Protokolle

| Protokoll / Schnittstelle       | Endpunkt           | Getestete & unterstützte Clients / Geräte                                                                                      |
| :------------------------------ | :----------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| **Sonora Studio PWA**           | `/`                | Safari (iOS/macOS), Chrome/Edge/Firefox (Desktop & Android), installierbare Home-Screen-PWA                                    |
| **OpenSubsonic `v1.16.1`**      | `/rest/*`          | **Symfonium**, **Amperfy**, **Feishin**, **Supersonic**, **DSub** (JSON & XML, Geräte-API-Keys `snr_key_...`)                  |
| **UPnP / DLNA `MediaServer:1`** | `/dlna/device.xml` | Devialet Phantom, Yamaha MusicCast / RX-V, Teufel, WiiM, Denon HEOS, Sonos, mconnect, Smart-TVs¹                               |
| **Sonora REST API v1**          | `/api/v1/*`        | Vollständig typisiert mit OpenAPI 3.1 (`GET /api/v1/openapi.json` & [`docs/api/openapi.v1.json`](./docs/api/openapi.v1.json))  |
| **Scrobbling & Lyrics**         | Hintergrund-Worker | **ListenBrainz** (mit Retry-Queue), **Embedded Tags / `.lrc`-Sidecars / LRCLIB**, **MusicBrainz / Cover Art Archive** (Opt-in) |

¹ Herstellernamen stehen hier nur, um die getestete Kompatibilität zu nennen. Sonora ist ein unabhängiges Projekt und steht in keiner Verbindung zu diesen Herstellern; alle Marken gehören ihren jeweiligen Inhabern.

---

## 📋 Funktionsüberblick im Detail

| Bereich                             | Funktionsumfang                                                                                                                                                                                                                                                                                                                                            |
| :---------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Oberfläche & Mobile UX**          | Dunkel & Hell (WCAG AA), Empfehlung & `Weiterspielen` auf der Startseite, Mediathek-Umschalter, fünf feste Tabs mit „Mehr“-Menü, anpassbare Song-Wischgesten (`TrackRow`), drei wählbare Logos, Keyboard-Shortcuts & `⌘K`-Befehlspalette.                                                                                                                  |
| **2-Phasen-Scanner & `:ro`-Editor** | Instant Skeleton-Ingest + Embedded-First Background-Enrichment, SHA-256 Move/Rename-Tracking, `256px`/`512px`-Cover-Cache, `:ro`-sicherer Metadaten-Overlay-Editor mit Feldsperren (`metadataLockedFields`) für Titel, Alben (`Album`/`EP`/`Single`/`Live`/`Compilation`/`Soundtrack`) und Künstler.                                                       |
| **Player, DSP & 10-Band-EQ**        | Deterministische Queue, Gapless Preloading, 64-Bin Waveform-Seekbar, ReplayGain, Crossfade (`0–8 s`) oder DJ-Automix (Outro-Erkennung, Tempoangleich, Beat-Einsatz, Bass-Tausch), Speed (`0.5×–2.0×`), Sleep-Timer, 10-Band-EQ + 10 EQ-Presets, 12 Studio-FX-Filter, Signalpfad-Overlay, Offline-Audio-Cache und serverseitiges `ffmpeg`-Effekt-Rendering. |
| **Party-QR & Lautsprecher (UPnP)**  | Lokaler LAN-IP-QR-Code ohne Gast-Login, konfigurierbare Gäste-Quoten & Cooldowns, Live-Wunsch-Freigabe, Party-Steuerung, Player als Fernbedienung für Lautsprecher im Haus sowie optionale Geräte-Stile (`Kugel`, `Receiver`, `Tischradio`, `Streamer`, `Graphit`, `Stein`).                                                                               |
| **Discovery, Radio & Playlists**    | 24-D-Audioanalyse (BPM, Tonart, LUFS, Energie, Tanzbarkeit), Discovery Hubs, Track-/Album-/Künstler-/Genre-/Jahrzehnt-Radios, Sonic Journey, Smart-Playlists, M3U/M3U8-Import/Export, lokaler Ollama-KI-Playlist-Generator sowie SSRF-geschütztes Internet-Radio.                                                                                          |
| **Multi-User, Admin & Security**    | Argon2id + SHA-256 Sessions/API-Keys/Invites, IP-Rate-Limiting & Account-Lockout, Pro-Benutzer-Mediathek-Rechte, Multi-Root-Mount-Discovery mit `realpathSync`-Symlinkschutz, SSRF-geschützte HMAC-Webhooks, Prometheus `/metrics` und Audit-Log.                                                                                                          |

---

<a id="konfiguration"></a>

## ⚙️ Konfiguration & Volumes

### Docker-Volumes

| Pfad im Container       | Host-Bind / Volume                                     | Variable              | Beschreibung                                                                 |
| :---------------------- | :----------------------------------------------------- | :-------------------- | :--------------------------------------------------------------------------- |
| `/music`                | `${MUSIC_HOST_PATH:-./music}:/music:ro`                | `MEDIA_ROOT`          | Schreibgeschütztes Hauptverzeichnis deiner Musiksammlung.                    |
| `/media`, `/mnt`        | Optionale weitere Mounts (`:ro`)                       | `EXTRA_MEDIA_ROOTS`   | Zusätzliche lokale/NAS-Mountpoints werden automatisch erkannt.               |
| `/audiobooks`           | `${AUDIOBOOKS_HOST_PATH:-./audiobooks}:/audiobooks:ro` | `AUDIOBOOKS_ROOT`     | Deine Hörbücher, getrennt von der Musik.                                     |
| `/data/sonora.db`       | `sonora_data:/data`                                    | `DATABASE_PATH`       | SQLite-Datenbank im `WAL`-Modus inkl. FTS5-Index.                            |
| `/data/backups`         | `sonora_data:/data`                                    | `BACKUP_DIR`          | Sicherungen der Datenbank, jede Nacht und vor jedem Update.                  |
| `/data/tls`             | `sonora_data:/data`                                    | `LAN_HTTPS_PORT`      | Eigenes Zertifikat samt privatem Schlüssel fürs Heimnetz.                    |
| `/data/covers`          | `sonora_data:/data`                                    | `COVER_CACHE_DIR`     | Extrahierte Original-Cover sowie `256px`/`512px`-Thumbnails.                 |
| `/data/transcode-cache` | `sonora_data:/data`                                    | `TRANSCODE_CACHE_DIR` | Größenbegrenzter LRU-Cache für transkodierte Streams (`opus`, `mp3`, `aac`). |
| `/data/render-cache`    | `sonora_data:/data`                                    | `RENDER_CACHE_DIR`    | Größenbegrenzter LRU-Cache für serverseitig gerenderte Audio-Effekt-Presets. |

<details>
<summary><strong>🔧 Alle Umgebungsvariablen (<code>.env</code>) anzeigen (validiert via <code>EnvConfigSchema</code>)</strong></summary>

<br />

Alle Variablen werden beim Start strikt durch `EnvConfigSchema` in `@sonora/core` validiert. Siehe [`.env.example`](./.env.example).

| Variable                      | Standardwert                     | Beschreibung                                                                                                                                                                                             |
| :---------------------------- | :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_NAME`                    | `"Sonora"`                       | Zentraler Anwendungsname für UI, OpenAPI und `/healthz`.                                                                                                                                                 |
| `NODE_ENV`                    | `"development"`                  | `development`, `production` oder `test` (`production` aktiviert `Secure`-Cookies & `HSTS`).                                                                                                              |
| `HOST`                        | `"0.0.0.0"`                      | HTTP-Bind-Adresse.                                                                                                                                                                                       |
| `PORT`                        | `3000`                           | HTTP-Port.                                                                                                                                                                                               |
| `TRUST_PROXY`                 | `"false"`                        | Auf `"true"` setzen, wenn Sonora hinter einem Reverse-Proxy (Tailscale Serve, Caddy, Nginx, Traefik) läuft.                                                                                              |
| `FORCE_HTTPS`                 | `"false"`                        | Erzwingt HTTPS (`308`/`426` + `HSTS`); lässt `/dlna/*`, `/healthz` und direkte RFC-1918-Party-Gästerouten frei.                                                                                          |
| `PUBLIC_BASE_URL`             | `""`                             | Kanonische HTTPS-Basis-URL (z. B. `"https://sonora.tailnet.ts.net"`) für sichere `FORCE_HTTPS`-Redirects.                                                                                                |
| `ALLOW_INSECURE_LAN_COOKIES`  | `"false"`                        | Opt-in für HTTP-LAN-Betrieb (z. B. Portainer `http://<LAN-IP>:3000`); deaktiviert `Secure` & `HSTS`.                                                                                                     |
| `LAN_HTTPS_PORT`              | `3443`                           | Port der verschlüsselten Adresse mit eigenem Zertifikat. Eingeschaltet wird sie in der App; `0` entfernt sie ganz.                                                                                       |
| `DATABASE_PATH`               | `"./data/sonora.db"`             | Pfad zur SQLite-Datenbankdatei (in Docker: `/data/sonora.db`).                                                                                                                                           |
| `MEDIA_ROOT`                  | `"./music"`                      | Wurzelverzeichnis für Musikdateien (in Docker: `/music`).                                                                                                                                                |
| `EXTRA_MEDIA_ROOTS`           | `""`                             | Komma-/Semikolon-getrennte Liste zusätzlicher gemounteter Medienordner (z. B. `/media/flac,/mnt/nas`).                                                                                                   |
| `AUTO_CREATE_DEFAULT_LIBRARY` | `"true"`                         | Registriert & scannt beim Start automatisch ein lesbares Mount-Volume, falls noch keine Mediathek existiert.                                                                                             |
| `FS_WATCHER_ENABLED`          | `"true"`                         | Aktiviert den nativen `fs.watch`-Live-Watcher (`LibrarySyncService`) für inkrementelle Auto-Scans.                                                                                                       |
| `FS_WATCHER_DEBOUNCE_MS`      | `4000`                           | Debounce-Verzögerung des Watchers vor Auslösen des Auto-Scans in Millisekunden (`500–300000`).                                                                                                           |
| `MUSIC_HOST_PATH`             | `"./music"`                      | Dein Musikordner: Host-Pfad für `docker-compose.yml`, der nach `/music:ro` gemountet wird.                                                                                                               |
| `AUDIOBOOKS_HOST_PATH`        | `"./audiobooks"`                 | Dein Hörbuch-Ordner: Host-Pfad für `docker-compose.yml`, der nach `/audiobooks:ro` gemountet wird.                                                                                                       |
| `AUDIOBOOKS_ROOT`             | `"/audiobooks"`                  | Ordner, in dem Sonora Hörbücher sucht. In der App lässt sich auch ein anderer wählen, zum Beispiel einer mitten in der Musik.                                                                            |
| `BACKUP_DIR`                  | `""`                             | Ordner für Sicherungen; leer = `backups` neben der Datenbank (in Docker: `/data/backups`). Am sichersten ist ein Ordner auf einem anderen Datenträger.                                                   |
| `BACKUP_KEEP`                 | `7`                              | So viele Nächte bleiben gesichert (`0–365`, `0` = keine nächtliche Sicherung).                                                                                                                           |
| `LOG_LEVEL`                   | `"info"`                         | Pino Log-Level: `fatal`, `error`, `warn`, `info`, `debug`, `trace` oder `silent`.                                                                                                                        |
| `SETUP_TOKEN_REQUIRED`        | `"false"`                        | Wenn `"true"`, wird beim allerersten Start ein Einmal-Setup-Token im Server-Log ausgegeben.                                                                                                              |
| `RESET_PASSWORD_FOR`          | `""`                             | Passwort vergessen: Name des Kontos eintragen und neu starten. Das neue Passwort steht einmal im Log, danach die Variable wieder entfernen.                                                              |
| `SESSION_TTL_HOURS`           | `168`                            | Gültigkeitsdauer von Browser-Sessions in Stunden (`1–8760`, Standard `168` = 7 Tage).                                                                                                                    |
| `MAX_CONCURRENT_TRANSCODES`   | `2`                              | Maximale Anzahl gleichzeitiger `ffmpeg`-Transkodierungsprozesse (`1–32`).                                                                                                                                |
| `TRANSCODE_CACHE_DIR`         | `"./data/transcode-cache"`       | Verzeichnis für den Transcode-LRU-Cache (in Docker: `/data/transcode-cache`).                                                                                                                            |
| `TRANSCODE_CACHE_MAX_BYTES`   | `536870912`                      | Maximale Größe des Transcode-Caches in Bytes (`512 MiB`, `0` = Cache deaktiviert).                                                                                                                       |
| `COVER_CACHE_DIR`             | `"./data/covers"`                | Verzeichnis für extrahierte Cover-Thumbnails (in Docker: `/data/covers`).                                                                                                                                |
| `MAX_CONCURRENT_RENDERS`      | `2`                              | Maximale Anzahl gleichzeitiger serverseitiger `ffmpeg`-Effekt-Renderings (`1–32`).                                                                                                                       |
| `MAX_RENDER_QUEUE_SIZE`       | `16`                             | Maximale Größe der Warteschlange für serverseitige DSP-Effekt-Renderings (`1–256`).                                                                                                                      |
| `RENDER_CACHE_DIR`            | `"./data/render-cache"`          | Verzeichnis für gerenderte DSP-Preset-Audiodateien (in Docker: `/data/render-cache`).                                                                                                                    |
| `RENDER_CACHE_MAX_BYTES`      | `536870912`                      | Maximale Größe des Effekt-Render-LRU-Caches in Bytes (`512 MiB`, `0` = flüchtige Auslieferung).                                                                                                          |
| `AUDIO_ANALYSIS_ENABLED`      | `"true"`                         | Aktiviert die Hintergrund-Audioanalyse (BPM, Tonart, LUFS, 24-D-Embeddings).                                                                                                                             |
| `AUDIO_ANALYSIS_THROTTLE_MS`  | `50`                             | Pause in Millisekunden zwischen analysierten Tracks (`0–60000`) zur CPU-Entlastung.                                                                                                                      |
| `ESSENTIA_BINARY_PATH`        | `""`                             | Optionaler Pfad zum nativen `essentia_streaming_extractor_music`-Binary (`AGPL-3.0`).                                                                                                                    |
| `LRCLIB_ENABLED`              | `"true"`                         | Aktiviert den optionalen Abruf synchronisierter Liedtexte über LRCLIB (mit SQLite-Cache).                                                                                                                |
| `LRCLIB_BASE_URL`             | `"https://lrclib.net"`           | Basis-URL für den LRCLIB-Liedtextdienst (`http`/`https`, SSRF-validiert).                                                                                                                                |
| `LISTENBRAINZ_BASE_URL`       | `"https://api.listenbrainz.org"` | Standard-Basis-URL für ListenBrainz-Scrobbling (`http`/`https`, SSRF-validiert).                                                                                                                         |
| `DLNA_ENABLED`                | `"false"`                        | Aktiviert den integrierten UPnP/DLNA `MediaServer:1` (`/dlna/device.xml` & SSDP).                                                                                                                        |
| `DLNA_LAN_ONLY`               | `"true"`                         | Beschränkt DLNA- und SSDP-Zugriffe auf private/lokale Heimnetz-IPs (`true`) oder öffnet alle IPs (`false`).                                                                                              |
| `DLNA_FRIENDLY_NAME`          | `""`                             | Optionaler Gerätename im Heimnetz (Standard: `APP_NAME`).                                                                                                                                                |
| `DLNA_ADVERTISE_HOST`         | `""`                             | Optionale feste LAN-IP für SSDP-`LOCATION`, UPnP-Stream-URLs & LAN-Party-QR-Codes (z. B. `192.168.178.20`).                                                                                              |
| `DLNA_SSDP_PORT`              | `1900`                           | UDP-Multicast-Port für SSDP (`1900`; `0` deaktiviert SSDP bei aktivem HTTP-`/dlna/*`).                                                                                                                   |
| `AI_PLAYLISTS_ENABLED`        | `"false"`                        | Aktiviert natürliche Sprach-Playlists über einen lokalen OpenAI-kompatiblen Endpunkt (z. B. Ollama).                                                                                                     |
| `AI_LLM_BASE_URL`             | `"http://127.0.0.1:11434/v1"`    | Basis-URL des OpenAI-kompatiblen LLM-Endpunkts für KI-Playlists.                                                                                                                                         |
| `AI_LLM_MODEL`                | `"gemma4:e2b"`                   | Modellname auf dem LLM-Endpunkt. Fehlt es in Ollama, lädt Sonora es selbst. Der frühere Standard `qwen2.5:1.5b` gilt hier als „nicht gewählt“; wer ihn will, trägt ihn in der Verwaltung unter „KI“ ein. |
| `AI_LLM_TIMEOUT_MS`           | `120000`                         | Zeitlimit pro LLM-Anfrage in Millisekunden (`500–120000`).                                                                                                                                               |
| `METRICS_ENABLED`             | `"false"`                        | Stellt bei `"true"` Prometheus-Metriken unter `GET /metrics` bereit.                                                                                                                                     |

</details>

<a id="reverse-proxy"></a>

### Reverse-Proxy-Beispiele (Caddy & Nginx)

<details>
<summary><strong>🌐 Caddyfile &amp; Nginx-Konfiguration für verlustfreies HTTP-206-Streaming &amp; SSE</strong></summary>

#### Caddy (`Caddyfile`)

```caddyfile
music.example.com {
    header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
    reverse_proxy localhost:3000 {
        flush_interval -1
    }
}
```

#### Nginx (`nginx.conf`)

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

</details>

---

<a id="architektur"></a>

## 🏗️ Architektur & Dokumentation

Das Monorepo ist sauber in **6 `pnpm`-Workspace-Pakete** mit strikten Paketgrenzen (ADRs 0001–0009) gegliedert:

| Paket                  | Verantwortung                                                                                                                                                                                          |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`@sonora/core`**     | Single-Source-Konstanten (`DEFAULT_APP_NAME`), `EnvConfigSchema`, Zod-Domain-/API-Schemas, OpenAPI-3.1-Generator, 10-Band-EQ- & 12-Studio-FX-Presets, `SonoraError`-Hierarchie (Zero I/O).             |
| **`@sonora/db`**       | Synchrones SQLite via `better-sqlite3` (`WAL`, `foreign_keys = ON`), vorwärtsgerichtete Migrationen (`001`–`013`), FTS5-Volltextsuche (`tracks_fts`) und parametrisierte Repository-Slices.            |
| **`@sonora/scanner`**  | Non-blocking 2-Phasen-Audio-Scanner (`scanLibrary` + `BackgroundEnrichmentManager`), Symlink-Schutz (`realpathSync`), `ffmpeg`-Cover-Resizing und 24-D-Audioanalyse (`analyzer-worker`).               |
| **`@sonora/subsonic`** | OpenSubsonic (`v1.16.1`) XML/JSON-Serializer und Domain-Mapper (`apiKeyAuthentication` + Argon2id).                                                                                                    |
| **`@sonora/server`**   | Fastify-5-HTTP-Server (`/api/v1/*`, `/api/stream/*`, `/rest/*`, `/dlna/*`, `/healthz`, `/metrics`), HTTP-206-Streaming, `ffmpeg`-Transcoding/Rendering, UPnP/DLNA, Radio-Relay & Jam/Party-SSE-Engine. |
| **`@sonora/web`**      | React 19 + Vite + TanStack Query Mobile-First-PWA, Design System v3, Web Audio DSP & 10-Band-EQ, Offline-Cache und adaptive UPnP-Vollbild-Player.                                                      |

### Weiterführende Dokumentation

| Thema                     | Dokument                                                                                                                                                                       |
| :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architektur & Datenmodell | [Architecture Overview](./docs/architecture/overview.md) · [Data Model & ERD](./docs/architecture/data-model.md) · [Streaming & Transcoding](./docs/architecture/streaming.md) |
| Sicherheit & Betrieb      | [Security Architecture](./docs/architecture/security.md) · [Security Policy](./SECURITY.md) · [Operations & Backup](./docs/architecture/operations.md)                         |
| Frontend & PWA            | [Design System v3](./docs/architecture/design-system.md) · [iOS/PWA Limits](./docs/pwa-limits.md)                                                                              |
| API-Referenzen            | [REST API v1](./docs/api/rest-v1.md) · [OpenAPI 3.1 Spec](./docs/api/openapi.v1.json) · [OpenSubsonic Matrix](./docs/api/opensubsonic.md)                                      |
| Rechtliches               | [Urheberrecht & Haftung](./docs/rechtliches.md)                                                                                                                                |
| Projekt & Governance      | [Engineering Charter (`AGENTS.md`)](./AGENTS.md) · [Contributing](./CONTRIBUTING.md) · [Changelog](./CHANGELOG.md) · [Third-Party Licenses](./THIRD-PARTY.md)                  |

### Quality Gates

Vor jedem Release und Pull Request müssen alle 5 Prüfungen fehlerfrei durchlaufen:

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

---

## ⚖️ Rechtliches & Urheberrecht

Sonora bringt **keine Musik** mit. Nutze nur Inhalte, die du verwenden darfst, kopiere nur eigene CDs ohne Kopierschutz für den privaten Gebrauch und gib Zugänge nicht an Fremde weiter. Die Software kommt ohne Gewähr; die Entwickler haften nicht für deine Nutzung, soweit das Gesetz das zulässt.

➡️ Alles dazu: [**Rechtliches, Urheberrecht und Haftung**](./docs/rechtliches.md)

---

## 🤝 Mitwirken & Lizenz

Beiträge, Bug-Reports und Feature-Vorschläge sind jederzeit willkommen — lies dazu kurz [`CONTRIBUTING.md`](./CONTRIBUTING.md) und den [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

Veröffentlicht unter der **[GNU Affero General Public License v3.0 (`AGPL-3.0-only`)](./LICENSE)**.

<div align="center">
  <sub>Gebaut für Musikliebhaber, die ihre eigene Sammlung selbst hosten wollen.</sub>
</div>
