# Sonora Design System — Apple Music Liquid Glass Edition (`design.md`)

Dieses Dokument definiert die verbindliche Design-Sprache für **Sonora** (orientiert am aktuellen **Apple Music Design** aus macOS Sequoia, iOS 18 und `music.apple.com`). Alle Ansichten, Komponenten, Animationen und Layouts folgen diesen Prinzipien.

---

## 1. Leitprinzipien (Design-Philosophie)

1. **Artwork-First & Rahmenlose Klarheit**:
   - Alben und Playlists werden **nicht** in klobige, umrandete Karten-Container (`border + background box`) eingesperrt.
   - Das **Album-Cover selbst ist das primäre Objekt**: Quadratisch (`1:1`), `12px`–`14px` Eckradius (`rounded-xl`), ein hauchdünner innerer Lichtkanten-Schimmer (`ring-1 ring-white/10`) und ein weicher Tiefenschatten.
   - Direkt unter dem Cover stehen ruhig und ohne Rahmen nur **Titel** (`14px`, `font-medium`, primäre Textfarbe) und **Künstler** (`13px`, sekundäre Textfarbe).
2. **Liquid Glass & Vibrancy (Transluzenz statt flacher Boxen)**:
   - Navigation, Seitenleiste, Player-Leiste, Menüs und Vollbild-Player nutzen mehrschichtige **Frosted-Glass-Oberflächen** (`backdrop-filter: blur(48px) saturate(195%)`) über einem tiefschwarzen OLED-Canvas (`#000000` / `#09090b`) bzw. klarem Alabaster-Weiß (`#F5F5F7`) im Light-Mode.
3. **Dynamisches Artwork-Mesh im Vollbild-Player**:
   - Im Vollbild-Player („Now Playing“) verschmilzt das Album-Artwork zu einem langsam atmenden, mehrfarbigen **Mesh-Hintergrund** (`blur(110px) saturate(210%)`).
   - Das Cover-Artwork skaliert wie in Apple Music organisch mit dem Wiedergabestatus (`scale(1.0)` mit tiefem Schatten bei _Play_, `scale(0.88)` bei _Pause_).
4. **Reduktion auf das Wesentliche (Kein Technik-Ballast im Alltag)**:
   - Keine technischen Monospace-Badges (`WAV 16/16`, `940 kbps`, `USB DAC`) auf Startseiten-Karten oder in der oberen Leiste.
   - Ein dezentes Apple-Music-typisches **„Lossless“**-Emblem erscheint ausschließlich in der Player-Leiste, im Vollbild-Player und in der Album-Detailansicht.

---

## 2. Farb- & Material-Tokens

### Dark Mode (Standard — OLED Obsidian & Liquid Glass)

| Token                 | Wert                      | Verwendung                                                             |
| :-------------------- | :------------------------ | :--------------------------------------------------------------------- |
| `--sn-bg-canvas`      | `#09090b`                 | Primärer Hintergrund (Deep Obsidian)                                   |
| `--sn-bg-surface`     | `#141417`                 | Sekundäre Fläche / Listen-Container                                    |
| `--sn-bg-elevated`    | `#1c1c21`                 | Erhöhte Sheets, Popovers & Modals                                      |
| `--sn-bg-glass`       | `rgba(22, 22, 26, 0.74)`  | Frosted Glass für Sidebar, Header & Dock (`blur(48px) saturate(195%)`) |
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
| `--sn-bg-glass`       | `rgba(255, 255, 255, 0.78)` | Frosted White Glass (`blur(48px) saturate(180%)`)                    |
| `--sn-text-primary`   | `#1d1d1f`                   | Primärer Text (Kontrast `16.8:1`)                                    |
| `--sn-text-secondary` | `#515154`                   | Sekundärer Text (Kontrast `7.5:1`)                                   |
| `--sn-text-muted`     | `#6e6e73`                   | Tertiärer Text (Kontrast `4.8:1`)                                    |
| `--sn-accent`         | `#d70015`                   | **Apple Music Crimson (Light)** — WCAG-AA-geprüfter Akzent (`5.3:1`) |

---

## 3. Typografie & Hierarchie

- **Primäre Schriftfamilie (`--sn-font-sans`)**:
  `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Plus Jakarta Sans", "Inter", system-ui, sans-serif`
- **Seiten-Titel (Hero Heading)**: `30px`–`34px` (`font-bold`, `tracking-tight: -0.025em`), direkt über einer feinen Haarlinie (`border-white/[0.07]`), wie in Apple Music („Startseite“, „Alben“, „Künstler“).
- **Sektions-Überschriften**: `20px` (`text-xl font-bold tracking-tight`) mit optionalem dezentem Chevron `›`.
- **Album- & Track-Beschriftung**:
  - Titel: `14px` (`text-sm font-medium text-white truncate`)
  - Künstler: `13px` (`text-[13px] text-studio-muted truncate`)
- **Zahlen & Zeiten (`--sn-tabular`)**: `font-variant-numeric: tabular-nums` innerhalb der Sans-Serif-Schrift (kein technischer Schreibmaschinen-Look für normale Track-Dauern).

---

## 4. Layout-Architektur (Apple Music 3-Zonen-Aufbau)

1. **Durchgehende Frosted-Glass-Sidebar links (`240px` Breite)**:
   - Reicht auf Desktop von ganz oben bis zur unteren Player-Leiste.
   - Enthält oben das **Sonora**-Emblem (mit Apple-Music-typischem Crimson-Verlauf), direkt darunter das **integrierte Suchfeld** (`Alben, Künstler, Titel suchen`) und die 6 klaren Alltags-Einträge:
     - **Start**
     - **Suche**
     - **Alben**
     - **Künstler**
     - **Titel**
     - **Playlists**
   - Der aktive Eintrag erhält die charakteristische **Apple-Music-Kapsel** (`bg-[#fa243c] text-white shadow-sm` bzw. dezentes Transluzenz-Highlight).
2. **Ruhige obere Leiste & Hauptbühne**:
   - Oben links dezente Vor-/Zurück-Chevrons, oben rechts nur der runde **Profil- & Einstellungs-Button** (`AD`), über den sekundäre Bereiche (_Hi-Res Radios & Jam_, _Statistiken & Verlauf_, _API Keys & Konto_, _Admin Studio_, _Bibliothek synchronisieren_, _Darstellung wechseln_, _Abmelden_) erreichbar sind.
   - Großzügige Abstände (`px-6 sm:px-10 py-8`) und ein rahmenloses 4er-/5er-Cover-Raster.
3. **Feste Liquid-Glass Player-Leiste am unteren Rand (`h-20`)**:
   - Schließt bündig am unteren Fensterrand ab (`left-0 right-0 bottom-0`) mit `backdrop-filter: blur(50px) saturate(200%)`.
   - Links: Cover-Miniatur (`48×48px`, `rounded-lg`), Songtitel, Künstler und Favoriten-Herz.
   - Mitte: Apple-Music-Transport-Steuerung (Shuffle, Zurück, Play/Pause, Weiter, Repeat) und ein feiner Fortschrittsbalken mit `Lossless`-Indikator.
   - Rechts: Schnellzugriff auf **Lyrics**, **Warteschlange**, **Lautstärke** und **Vollbild-Player**.

---

## 5. Apple Music Vollbild-Player („Now Playing“)

- **Zweigeteilte Bühne (`lg:grid-cols-12`) über animiertem Artwork-Mesh**:
  - **Linke Spalte**: Großes, frei schwebendes Album-Cover (`rounded-[24px]`, tiefer Ambient-Schatten, dynamische Play/Pause-Skalierung), darunter Songtitel, Künstler, Favoriten-Stern, weicher Scrubber mit vergangener und verbleibender Zeit (`-02:14`), große weiße Transport-Icons und Lautstärke-Regler.
  - **Rechte Spalte**: Umschaltbar zwischen:
    1. **Live-Lyrics**: Große, weich scrollende Liedtext-Zeilen (`text-2xl sm:text-3xl font-bold`), bei denen die aktive Zeile klar weiß leuchtet und inaktive Zeilen sanft abgedunkelt/weichgezeichnet (`opacity-35 blur-[0.4px]`) zurücktreten.
    2. **Als Nächstes (Warteschlange)**: Übersichtliche Liste der kommenden Titel inkl. Shuffle/Repeat und Klangprofil-Schnellwahl.
    3. **Audio FX / DSP Studio**: Echtzeit-Web-Audio-Presets und parametrischer Equalizer.

---

## 6. iPhone Party-Modus (QR-Code) & Admin Remote

- **Party-Gastansicht (`/?party=<CODE>`)**:
  - Optimiert für iPhone-Displays (`min-h-[100dvh]`, `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`, große Touch-Ziele `>= 44px`).
  - Gäste scannen den QR-Code ohne Benutzerkonto, sehen live das aktuelle Cover + Fortschritt, ihr verbleibendes Song-Kontingent (`Noch X von Y Liedern frei`) sowie einen sekundengenauen Countdown bei aktivem Cooldown (`Timeout: 00:45`).
- **iPhone Admin Remote (`Party & Remote`)**:
  - Vier daumenfreundliche Segmente: **Admin Remote** (Master-Transport, Scrubber, Lautstärke, DSP-Preset-Schnellwahl, Live-Cockpit), **Warteschlange** (Sortieren per `↑`/`↓`, Sofort-Start, Song-Wünsche annehmen/ablehnen), **Party-Regeln** (Song-Limit pro Gast, Cooldown-Timeout, Direkt- vs. Freigabe-Modus, Gast-Transportrechte) und **QR-Code & Gäste** (Vollbild-QR-Code, Kontingent-Reset, Gäste sperren/entfernen).

---

## 7. Studio Onboarding & Sign-In (Dynamisch Skalierendes Einzel-Fenster)

- **Ein einziges zentriertes Liquid-Glass-Fenster (`rounded-[28px]`) ohne externe Zusatzspalten**:
  - **Dynamische Breiten- & Höhen-Animation**: Das einzelne Fenster passt seine Breite (`460px` bis `680px`) und seine Höhe (über `ResizeObserver` + `cubic-bezier(0.16, 1, 0.3, 1)`) bei jedem Klick auf „Weiter“ oder „Zurück“ fließend an den jeweiligen Schritt-Inhalt an.
  - **Durchgehende 2px-Fortschrittslinie**: Am oberen Fensterrand verläuft im Setup-Assistenten eine dünne Crimson-Fortschrittslinie (`h-0.5 bg-brand`), die sich von Schritt 1 bis 6 füllt.
  - **Anmelde-Modus im selben Einzel-Fenster (`460px`)**: Integrierter 3-Wege-Umschalter (_Anmelden_ · _Party-Code_ · _Einladung_) sowie direkter Schnellstart für die Studio-Vorschau und den 6-Schritte-Setup-Assistenten.
