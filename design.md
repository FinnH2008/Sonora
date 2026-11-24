# Sonora Design System — Apple Music Liquid Glass Edition (`design.md`)

Dieses Dokument definiert die verbindliche Design-Sprache für **Sonora** (orientiert am aktuellen **Apple Music Design** aus macOS Sequoia, iOS 18 und `music.apple.com`). Alle Ansichten, Komponenten, Animationen und Layouts folgen diesen Prinzipien.

---

## 1. Leitprinzipien (Design-Philosophie)

1. **Artwork-First & Rahmenlose Klarheit**:
   - Alben und Playlists werden **nicht** in klobige, umrandete Karten-Container (`border + background box`) eingesperrt.
   - Das **Album-Cover selbst ist das primäre Objekt**: Quadratisch (`1:1`), `12px`–`14px` Eckradius (`rounded-xl`), ein hauchdünner innerer Lichtkanten-Schimmer (`ring-1 ring-white/10`) und ein weicher Tiefenschatten.
   - Direkt unter dem Cover stehen ruhig und ohne Rahmen nur **Titel** (`14px`, `font-medium`, `--sn-text-primary`) und **Künstler** (`13px`, `--sn-text-secondary`).
2. **Liquid Glass & Vibrancy (Transluzenz statt flacher Boxen)**:
   - Navigation, Seitenleiste, Player-Leiste, Menüs und Vollbild-Player nutzen mehrschichtige **Frosted-Glass-Oberflächen** (`backdrop-filter: blur(22px) saturate(180%)` / `sn-sidebar-luxury`) über einem tiefschwarzen OLED-Canvas (`#09090b`) bzw. klarem Alabaster-Weiß (`#f5f5f7`) im Light-Mode.
3. **Dynamisches Artwork-Mesh & Canvas-Farbextraktion**:
   - Aus dem laufenden Cover extrahiert ein Offscreen-Canvas (`16×16` Pixel-Sampling in `cover-colors.ts` inkl. begrenztem LRU-Cache und deterministischem String-Hash-Fallback bei fehlenden oder geschützten Bildern) die dominanten Primär- und Sekundärtöne.
   - Diese speisen live `--sn-mesh-1..3` und `--sn-art-tint` sowohl für die beiden Zero-Filter-Radial-Orbs (`.sn-ambient-orb-primary` / `.sn-ambient-orb-secondary`) als auch für den Vollbild-Player.
   - Das Cover-Artwork skaliert organisch mit dem Wiedergabestatus (`scale(1.0)` mit tiefem Schatten bei _Play_, `scale(0.88)` bei _Pause_).
4. **Reduktion auf das Wesentliche (Progressive Disclosure statt Technik-Ballast)**:
   - Keine überladenen Technik-Badges auf Startseiten-Karten (`.sn-carousel` & „Heute für dich“). Sekundäre Metadaten, Filter, Experten-EQ-Bühne und Admin-Formulare öffnen sich erst bei Bedarf über `Disclosure`, `SignalPathPopover` oder `TrackActionSheet`.
   - Ein dezentes Apple-Music-typisches **„Hi-Res“ / „Lossless“**-Emblem erscheint in der Player-Leiste, im Vollbild-Player und in Album-/Track-Kontexten.

---

## 2. Farb- & Material-Tokens

### Dark Mode (Standard — OLED Obsidian & Liquid Glass)

| Token                 | Wert                      | Verwendung                                                             |
| :-------------------- | :------------------------ | :--------------------------------------------------------------------- |
| `--sn-bg-canvas`      | `#09090b`                 | Primärer Hintergrund (Deep Obsidian)                                   |
| `--sn-bg-surface`     | `#141417`                 | Sekundäre Fläche / Listen-Container                                    |
| `--sn-bg-elevated`    | `#1c1c21`                 | Erhöhte Sheets, Popovers & Modals                                      |
| `--sn-bg-glass`       | `rgba(22, 22, 26, 0.74)`  | Frosted Glass für Sidebar, Header & Dock (`blur(22px) saturate(180%)`) |
| `--sn-text-primary`   | `#f5f5f7`                 | Primäre Überschriften, Album- & Songtitel (Kontrast `17.4:1`)          |
| `--sn-text-secondary` | `#a1a1aa`                 | Künstlernamen, Untertitel, Navigation (Kontrast `7.6:1`)               |
| `--sn-text-muted`     | `#7e7e87`                 | Zeitangaben, sekundäre Metadaten (Kontrast `4.8:1`)                    |
| `--sn-accent`         | `#fa243c`                 | **Apple Music Crimson** — Primärer Akzent, aktive Navigation, CTAs     |
| `--sn-accent-hover`   | `#ff3b52`                 | Hover-Zustand für primäre Aktionen                                     |
| `--sn-accent-soft`    | `rgba(250, 36, 60, 0.14)` | Sanfte Akzent-Hinterlegung                                             |

### Light Mode (Apple Alabaster & Frosted White)

| Token                 | Wert                        | Verwendung                                                           |
| :-------------------- | :-------------------------- | :------------------------------------------------------------------- |
| `--sn-bg-canvas`      | `#f5f5f7`                   | Primärer Hintergrund (Apple System Gray 6)                           |
| `--sn-bg-surface`     | `#ffffff`                   | Reine Karten- & Tabellen-Oberfläche                                  |
| `--sn-bg-elevated`    | `#ffffff`                   | Popovers & Sheets                                                    |
| `--sn-bg-glass`       | `rgba(255, 255, 255, 0.78)` | Frosted White Glass (`blur(22px) saturate(180%)`)                    |
| `--sn-text-primary`   | `#1d1d1f`                   | Primärer Text (Kontrast `16.8:1`)                                    |
| `--sn-text-secondary` | `#515154`                   | Sekundärer Text (Kontrast `7.5:1`)                                   |
| `--sn-text-muted`     | `#6e6e73`                   | Tertiärer Text (Kontrast `4.8:1`)                                    |
| `--sn-accent`         | `#d70015`                   | **Apple Music Crimson (Light)** — WCAG-AA-geprüfter Akzent (`5.3:1`) |

---

## 3. Typografie & Hierarchie

- **Primäre Schriftfamilie (`--sn-font-sans`)**:
  `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Plus Jakarta Sans", "Inter", system-ui, sans-serif` (vollständig lokal, null externe Font- oder CDN-Requests).
- **Seiten-Titel (Hero Heading)**: `30px`–`36px` (`.sn-title-lg`, `font-bold`, `tracking-tight: -0.025em`) über einer feinen Haarlinie (`.sn-hairline-b`).
- **Sektions-Überschriften**: `22px` (`.sn-title font-bold tracking-tight`) über `SectionHeader` mit optionalem `actionLabel`.
- **Album- & Track-Beschriftung**:
  - Titel: `14px` (`text-sm font-medium text-[var(--sn-text-primary)] truncate`)
  - Künstler: `13px` (`text-[13px] text-studio-muted truncate`)
- **Zahlen & Zeiten (`.sn-tabular`)**: `font-variant-numeric: tabular-nums` innerhalb der Sans-Serif-Schrift.

---

## 4. Layout-Architektur (Liquid-Glass Shell & Befehlspalette)

1. **Einklappbare Frosted-Glass-Sidebar links (`StudioSidebar`, `264px` / `80px` per `⌘B`)**:
   - Reicht auf Desktop (`lg+`) von ganz oben bis zur unteren Player-Leiste (`bottom-20`).
   - Enthält oben das **Sonora**-Emblem, den schnellen **Befehlspaletten-Trigger (`⌘K`)**, die drei klaren Gruppen (_Entdecken_: Start, Suche · _Mediathek_: Alben, Künstler, Sammlungen, Ordner, Titel, Playlists, Hörverlauf · _Live & Studio_: ein einziger vereinheitlichter **Party & Remote**-Eintrag ohne doppelte Navigationspfade sowie optional Admin Studio), Katalogzähler sowie eine kompakte **„Jetzt läuft“**-Live-Vorschau.
2. **Ruhige obere Leiste (`StudioTopbar`), Live-Ingest-Indikator & kontextbezogener Mediathek-Umschalter**:
   - Oben links Vor-/Zurück-Chevrons und animierter Breadcrumb-Pfad (mit direktem Klick zurück aus Album-/Künstlerdetails); während laufender 2-Phasen-Scans oder Hintergrund-Enrichments erscheint eine dezente, nicht blockierende Live-Fortschrittskapsel (`GET /api/v1/library/ingest-status`); auf Mobilgeräten kompakte Direkt-Suche; oben rechts Befehle-Kapsel (`⌘K`), Design-Umschalter und das runde **Profilmenü** (Konto & API-Schlüssel, Admin Studio, Sync, Befehlspalette `⌘K`, Tastenkürzel `?`, Abmelden).
   - Bei mehr als einer Mediathek erscheint in Katalog-/Playlist-/Verlaufsansichten die **`LibrarySwitcherBar`** (inkl. direktem Ordner-Sprung).
3. **Globale Befehlspalette (`CommandPalette`, `⌘K` / `Strg+K`) & Tastenkürzel (`ShortcutsHelpDialog`, `?`)**:
   - Barrierefreie `role="dialog"`-Overlays mit Fokusfalle und `Escape`-Schließen, ohne darunter geöffnete Ansichten versehentlich zu schließen.
   - Die Befehlspalette durchsucht lokal und per Live-API Titel, Alben, Künstler, alle **12 Studio-Klangprofile**, Studio-Aktionen (`A/B-Bypass`, `Signalpfad`, `Dark/Light`, `Vollbild`) sowie direkt erkannte **`?party=CODE`** / **`party:CODE`**-Einladungen.
4. **Feste Liquid-Glass Player-Leiste (`MiniPlayer`, `h-20`) & Mobile Bottom Tabs (`StudioMobileBottomTabs`)**:
   - Schließt bündig am unteren Rand ab, unterstützt Dual-Deck-Equal-Power-Crossfade, direkte Favoriten-/Shuffle-/Repeat-/Lautstärke-Steuerung, **ReplayGain-Modi (`Aus` / `Titel` / `Album`)**, **Wiedergabegeschwindigkeit (`0.5×–2.0×`)** sowie Schnellzugriff auf **Signalpfad & Schlaf-Timer (`SignalPathPopover`)**, **Lyrics**, **Warteschlange**, **Audio FX (10-Band-EQ & 12 Studio-FX)** und den **Vollbild-Player**.
   - Alle Track-Listen nutzen das einheitliche mobile und Desktop-sichere **`TrackActionSheet`** (`···`) inkl. Original-Datei-Download (`?download=1`), PWA-Offline-Speicherung (`sonora-offline-audio-v1`), Sammlungs-Zuordnung und `:ro`-sicherem Metadaten-Overlay-Editor (`MetadataEditSheet` mit Feldsperren für Admins).

---

## 5. Apple Music Vollbild-Player („Now Playing“)

- **Zweigeteilte Bühne (`lg:grid-cols-12`) über dynamischem Canvas-Artwork-Mesh**:
  - **Linke Spalte (3-fach umschaltbare Artwork-Bühne)**:
    1. **Cover**: Großes, frei schwebendes Album-Cover mit Play/Pause-Skalierung und weichem Lichtschimmer.
    2. **Plattenspieler (`VinylTurntableStage`)**: Rotierender Vinyl-Teller mit Rillen, Mittel-Label-Cover und schwenkendem Tonarm passend zum Wiedergabestatus.
    3. **Live-Spektrum (`SpectrumCanvas`)**: Hi-DPI-Canvas mit 48-Band-FFT-Balken und feiner Oszilloskop-Wellenform direkt aus den Web-Audio-Analysator-Daten.
    - Darunter: Songtitel, Künstler, Favoriten-Herz, interaktive **64-Bin Waveform Seekbar (`WaveformSeekbar`)** mit vergangener/verbleibender Zeit (`-02:14`), ReplayGain-/Geschwindigkeits-Anzeige, Transport-Steuerung und Lautstärke-Regler.
  - **Rechte Spalte (`Lyrics` · `Warteschlange` · `Audio FX`)**:
    1. **Live-Lyrics (`LyricsPanel`)**: Große, weich scrollende Liedtext-Zeilen (Embedded-First vor `.lrc`-Sidecar & LRCLIB), optional manuell über LRCLIB nachladbar.
    2. **Warteschlange (`QueuePanel`)**: Kommende Titel inkl. Verschieben, Entfernen, Leeren und Crossfade-Vorschau.
    3. **Audio FX / DSP Studio (`EffectsStudioPanel`)**: Zwei-Tab-Werkbank (**10-Band-EQ** mit `32 Hz–16 kHz`-Oktavbändern, Preamp, 10 integrierten EQ-Profilen & interaktiver SVG-Kurve vs. **Studio-FX (12)** mit 12 Klangprofilen, Intensität, A/B-Bypass, Parameter-Feinreglern, interaktiver 5-Punkt-EQ-SVG-Bühne inkl. Pfeiltasten-Steuerung & `Pos1`-Reset sowie eigenen gespeicherten Presets).

---

## 6. Party & Remote, Discovery Hubs, Sammlungen & `:ro`-Metadaten-Editor

- **Vereinheitlichtes Party- & Remote-Studio (`JamView` + `HostSessionCockpit`)**:
  - Ein einziger Navigationspunkt **Party & Remote** bündelt den **Party-Modus** (QR-Code, Direkt-/Freigabe-Regeln, Gast-Kontingente, Cooldown-Timer, Wunsch-Eingang) und das **Admin Remote** (Master-Transport, Scrubber, Lautstärke, DSP-Preset-Schnellwahl, Warteschlangen-Steuerung) über einen direkten In-View-Umschalter.
- **Mobile Party-Gastansicht (`/?party=<CODE>`, `PartyGuestMobileView`)**:
  - Optimiert für Smartphone-Displays ohne Anmeldepflicht (`min-h-[100dvh]`, Safe-Area-Insets, Touch-Ziele `>= 44px`, sauber isolierte Gast-Session ohne Zurück-Button für nicht angemeldete Gäste).
- **Discovery Hubs, Radios, Sammlungen & Sonic Journey**:
  - **`HomeCatalogView` & `CollectionsView`**: Kuratierte **Sammlungen (`Sammlungen`)** für Alben, Künstler und Titel, Discovery-Shelves (`Neu hinzugefügt`, `Vergessene Schätze wiederentdecken`, `Stimmungs-Hubs`, `Jahrzehnte-Hubs`) sowie 1-Klick **Track-, Album-, Künstler-, Genre- & Jahrzehnt-Radios**.
  - **`StandardPlaylistsTab`**: **M3U/M3U8-Import & -Export**, **Sonic Journey** (24-D-Klangreise zwischen Start- und Ziel-Track), Stimmungs- & Tempo-Verlauf-Sparkline (`buildPlaylistFlowProfile`) plus Camelot-Rad-gestütztes **„Harmonisch sortieren“** (`sortPlaylistEntriesHarmonically`).
  - **`MetadataEditSheet` (`:ro`-sicherer Metadaten-Overlay-Editor)**: Admins bearbeiten Titel-, Album- (`releaseType`: Album/EP/Single/Live/Compilation/Soundtrack) und Künstler-Metadaten (`bio`, `sortName`) direkt in SQLite mit expliziten Feldsperren (`metadataLockedFields`), die bei jedem Rescan erhalten bleiben.
  - **`PlayHistoryStatsView`**: 24-Stunden-Aktivitäts-Heatmap (lokale Zeitzonen-Umrechnung), Jahresrückblick mit wählbarem Jahr, Top-Künstler/-Alben/-Genres und ListenBrainz-Scrobble-Status.

---

## 7. Studio Onboarding & Sign-In (Dynamisch Skalierendes Einzel-Fenster)

- **Ein einziges zentriertes Liquid-Glass-Fenster (`rounded-[28px]`) im 6-Schritte-Assistenten**:
  1. **Willkommen**: Sprach- und Server-Überblick plus optionaler Quick-Import/Bestandskonto-Pfad.
  2. **Admin-Konto**: Einrichtung inkl. Live-Passwortstärke-Indikator und Setup-Token-Unterstützung.
  3. **Volumes & Ordner (`MountDiscoveryStep`)**: Erkennung aller gemounteten Ordner (`/music`, `EXTRA_MEDIA_ROOTS`, `/media`, `/mnt`) mit Diagnose bei Zugriffsrechten und optionalem Einzelordner-Browser.
  4. **Mediathek-Scan (`ScanProgressStep`)**: Nicht blockierender Hintergrund-Scan mit Live-Fortschritt und sicherem Weiterklicken ohne Sackgasse.
  5. **Klang- & Transcoding-Profil (`QualityProfileStep`)**: Drei klare Ausgangsprofile (_Studio Lossless_, _Hi-Fi Ausgewogen_, _Datensparsam_) sowie optionale Feineinstellungen im eingeklappten `Disclosure`-Bereich.
  6. **Abschluss & PWA (`SetupSummaryStep`)**: Zusammenfassung aller eingerichteten Mounts/Regeln sowie direkte PWA-Installationshinweise (`beforeinstallprompt` & iOS Safari).
- **Anmelde-Modus im selben Einzel-Fenster**: 3-Wege-Umschalter (_Anmelden_ · _Party-Code_ · _Einladung_) inklusive Theme-Umschalter.
