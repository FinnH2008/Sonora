# Sonora Design System v3 — „Plattenladen“ (`design.md`)

Dieses Dokument legt die Gestaltung der Sonora-Weboberfläche (`@sonora/web`) fest. Maßgeblich ist der Code in `packages/web/src/index.css` (Tokens und Komponenten-Klassen) und `packages/web/src/design-system/` (React-Bausteine); dieses Dokument beschreibt die Regeln dahinter.

Sonora lehnt sich an keine bestehende Marke oder App an. Namen, Logos und Gestaltungsmerkmale anderer Hersteller werden nicht übernommen.

---

## 1. Leitprinzipien

1. **Musik zuerst, Oberfläche zurückhaltend.** Cover und Titel tragen die Seite. Flächen sind flach, Rahmen sind Haarlinien, es gibt keine Glas-, Glüh- oder Spiegel-Effekte, keine schwebenden Farbkugeln und keine Neigungs-/Parallax-Animationen.
2. **Eine Akzentfarbe.** Orange (`#f26b3a` dunkel, `#c2410c` hell) markiert Wiedergabe, aktiven Zustand und Fokus — sonst nichts. Wählbar sind sechs feste Akzente (Orange, Rot, Gelb, Grün, Blau, Violett); die Farbe springt nicht mit dem Cover.
3. **Ehrliche Texte.** Keine Werbesprache, keine „Eyebrow“-Kicker über Überschriften, keine Versalien-Sperrschrift als Dekoration, keine Monospace-Zeilen als Technik-Kulisse. Technische Angaben (Codec, Abtastrate) erscheinen dort, wo man sie braucht: in der Signalpfad-Ansicht und als kleiner Hinweis am Player.
4. **Nichts überlappt.** Alle festen Leisten lesen ihre Höhe aus gemeinsamen Variablen (Abschnitt 4), der Inhaltsbereich polstert sich daran.
5. **Bewegung mit eigener Handschrift.** Bewegung erklärt, woher etwas kommt und wohin es geht: gleitende Markierungen, gerichtete Seitenwechsel, fliegende Cover, federndes Feedback. Eigene Kurven statt Standard-Easings, nur `transform` und `opacity`, alles respektiert `prefers-reduced-motion: reduce` (siehe Abschnitt 9).

---

## 2. Farbtokens

Kontrast jeweils gegen `--sn-bg-canvas` des Themes (WCAG 2.x). Die Werte sind zusätzlich in `design-system/theme.ts` (`COLOR_TOKENS_SPEC`) hinterlegt; ein Test gleicht Spezifikation und Stylesheet ab.

| Token                 | Dunkel    | Kontrast | Hell      | Kontrast | Verwendung                                |
| :-------------------- | :-------- | :------- | :-------- | :------- | :---------------------------------------- |
| `--sn-bg-canvas`      | `#0e0e0d` | —        | `#f7f6f3` | —        | Seitenhintergrund (warmes Schwarz/Papier) |
| `--sn-bg-surface`     | `#161615` | —        | `#ffffff` | —        | Karten, Listen, Einstellungsgruppen       |
| `--sn-bg-elevated`    | `#1e1e1c` | —        | `#ffffff` | —        | Menüs, Dialoge, Sheets                    |
| `--sn-bg-interactive` | `#262623` | —        | `#e9e6e0` | —        | Sekundäre Buttons, aktive Navigation      |
| `--sn-text-primary`   | `#f4f2ee` | 17,3 : 1 | `#1c1b19` | 15,9 : 1 | Titel, Tracknamen                         |
| `--sn-text-secondary` | `#b9b5ad` | 9,5 : 1  | `#4d4a45` | 8,2 : 1  | Künstler, Untertitel, Navigation          |
| `--sn-text-muted`     | `#8e8a82` | 5,6 : 1  | `#6b6760` | 5,2 : 1  | Dauer, Metadaten, Hinweise                |
| `--sn-accent`         | `#f26b3a` | 6,4 : 1  | `#c2410c` | 4,8 : 1  | Wiedergabe, aktiver Zustand, Fokus-Ring   |
| `--sn-danger`         | `#f0564a` |          | `#c4291c` |          | Fehler, Löschen                           |
| `--sn-success`        | `#4cc38a` |          | `#1f7a4d` |          | Verbunden, abgeschlossen                  |
| `--sn-warning`        | `#e5b04a` |          | `#8a5a00` |          | Hinweise                                  |

Regeln:

- Komponenten verwenden die Tokens, nie fest verdrahtete Farben. Für ältere Klassen (`text-white`, `bg-white/[x]`, `text-studio-*`) dreht der helle Modus die Tailwind-Variablen um, damit sie lesbar bleiben.
- Die Akzent-Aliase (`--color-brand`, `--sn-focus-ring`) werden pro Theme-Bereich neu deklariert (`:root, [data-theme] { … }`), sonst würde der helle Bereich den dunklen Akzent erben.
- Eine gewählte Akzentfarbe wird über `--sn-user-accent*` gesetzt (`design-system/accent.ts`). `ensureAccentContrast` hebt sie bei Bedarf auf ≥ 4,5 : 1 an; Schrift auf Akzentflächen ist je nach Helligkeit dunkel oder weiß.

---

## 3. Typografie, Radien, Abstände

- **Schrift:** System-Schriften (`system-ui`, `-apple-system`, `Segoe UI`, `Roboto` …). Keine Webfonts, keine externen Requests.
- **Größen:** Seitentitel `.sn-title-lg` 28 px / 700 (mobil 24 px), Abschnitt `.sn-title` 20 px / 650, Listen-Titel 14 px / 500, Untertitel 13 px, Metadaten 12 px. Zahlen und Zeiten mit `tabular-nums`.
- **Keine Versalien als Stil.** Tabellenköpfe und Gruppentitel stehen in normaler Schreibweise.
- **Radien:** 6 px (Chips, kleine Buttons), 8 px (Buttons, Eingabefelder), 12 px (Karten, Cover, Dialoge). Runde Formen nur für Avatare, Künstlerbilder und den Play-Button.
- **Schatten:** nur auf schwebenden Flächen (Menüs, Dialoge, Player-Leiste), nie auf Karten im Fluss.

---

## 4. Rahmen (Shell) — Studio

Der App-Rahmen liegt in `packages/web/src/studio/` und ist auf allen Bildschirmgrößen gleich aufgebaut:

- **Aura (`StudioBackdrop`, `StudioAura`)**: fester Hintergrund aus zwei driftenden Farbfeldern. Die Farben mischen Cover-Palette und aktive Filterwelt (`filter-worlds.ts`); der Audio-Puls (`audio-pulse.ts`) lässt sie mit dem Bass atmen.
- **Kopfleiste (`StudioTopBar`)**: anfangs durchsichtig, beim Scrollen Glas. Zurück erscheint nur, wenn es ein Zurück gibt; der Bereichstitel blendet erst beim Scrollen ein (auf Detailseiten sofort). Rechts: Abgleichen mit Einlese-Fortschrittsring (Admins), Befehle (`⌘K`, ab `sm`) und Profil.
- **Katalog-Bausteine (`CatalogParts`, `CatalogToolbar`, `MoodTile`)**: `CoverTile` für Raster und Regale (farbiger Schein nur in Regalen), `Shelf` läuft bis an den Bildschirmrand, `DetailHero` flutet den Seitenkopf mit den Cover-Farben und lässt das Cover beim Scrollen schrumpfen. `CatalogToolbar` bündelt Suche, Sortierung und Filter in einer Zeile. Stimmungen haben feste Farben (`MOOD_FIELD_BY_ID`).
- **Glas-Dock (`GlassDock`)**: schwebt unten, vereint Mini-Player und Navigation (Jetzt hören, Mediathek, Suche, Mehr). Wischen nach oben öffnet den Player, seitlich wechselt den Titel. Der Fortschritt leuchtet in der Farbe der Filterwelt.
- **Mediathek-Segmente (`LibrarySegments`)**: wischbare Pillen für Alben, Künstler, Titel, Playlists, Sammlungen, Ordner, Hörverlauf.
- **„Mehr“-Blatt (`MoreSheet`)**: Radio, Party, Lautsprecher, Hörverlauf, Konto & Zugänge, Verwaltung (Admins), Abgleichen, Befehle, Tastenkürzel, Darstellung, Akzentfarbe, Logo, Abmelden.
- Inhalt hält per `.st-shell-main` unten Abstand zum Dock (`--st-dock-height`).

---

## 5. Bausteine

`design-system/components.tsx` enthält die wiederverwendbaren Elemente: `Button`, `IconButton`, `Input`, `Select`, `Switch`, `SegmentedControl`, `Slider`, `Tabs` (Unterstrich-Tabs), `Disclosure`, `Sheet` (unten auf Mobil, zentriert ab 640 px), `ConfirmDialog`, `SectionHeader`, `TrackRow`, `SettingsGroup`/`SettingsRow`, `FormAlert`, `EmptyState`, `ErrorState`, Skelette und `ToastProvider` (eigene Datei `toast.tsx`). Das Qualitätssiegel auf Covern ist `studio/QualitySeal.tsx`: Gold für Hi-Res, Silber für Lossless, Graphit für Lossy, unten links und nie als Knopf.

- **Filter-Chips** (`.sn-filter-pill`): aktiv = invertiert (Textfarbe als Fläche), nicht in Akzentfarbe.
- **Ersatz-Cover** (`Cover` ohne Bild): ruhiges Farbfeld aus acht gedeckten Tönen (`FALLBACK_COVER_COLORS`, per Titel-Hash gewählt), kleines Rillen-Motiv und bis zu zwei Initialen unten links (`computeCoverInitials`). Kein Zufall, keine Verläufe, kein doppelter Titeltext.
- **Bewegung** (`components/MotionPrimitives.tsx`, `components/CoverFlight.ts`): siehe Abschnitt 9.

---

## 6. Logo

`components/BrandLogo.tsx` liefert drei wählbare Varianten als in sich geschlossenes SVG (keine externen Dateien):

| ID      | Name  | Motiv                                                        |
| :------ | :---- | :----------------------------------------------------------- |
| `rille` | Rille | Dunkle Schallplatte mit hellem Etikett auf Orange (Standard) |
| `welle` | Welle | Orange Schwingung in Form eines „S“ auf Dunkel               |
| `pegel` | Pegel | Fünf Pegelbalken, der mittlere hell                          |

PWA-Icons, Favicon und `sonora-logo.png` in `packages/web/public` sind aus der Standardvariante gerendert (maskierbare Icons vollflächig, Motiv innerhalb der sicheren Zone). Die Wahl wird in den UI-Einstellungen (`prefs.ts`, `logoVariant`) gespeichert, ist im Profilmenü und unter „Konto & Zugänge“ umschaltbar und setzt auch das Favicon.

---

## 7. Geräte-Stile (Lautsprecher & Vollbild-Player)

Für Lautsprecher und den Vollbild-Player gibt es eigenständige Stile, die an typische Hi-Fi-Geräteklassen erinnern. Sie tragen neutrale Namen; ohne eigene Wahl passt er zum erkannten Gerät. Das Geräte-Blatt („Wo spielt die Musik?“) zeichnet jedes Gerät mit eigener Farbe und merkt sich das Aussehen je Gerät. Beim Verbinden laufen Schallwellen vom Cover weg, und die Lautstärke gleitet in den Player; den Stil des Players wählt man im Player oben rechts oder unter „Konto & Zugänge“.

| Stil         | Look                                                 | Vollbild-Player   |
| :----------- | :--------------------------------------------------- | :---------------- |
| `Kugel`      | Glasorb mit Cover, goldene Membranen und Regelring   | ja (`kugel`)      |
| `Tischradio` | Warmes Holz, Lautsprechergitter, rote LED-Pegelsäule | ja (`tischradio`) |
| `Receiver`   | Aluminiumfront, Bernsteinanzeige, zwei Zeiger        | ja (`receiver`)   |
| `Streamer`   | Dunkelgraues Aluminium, cyanfarbenes Display         | nein              |
| `Graphit`    | Champagner auf Graphit, blaues Display               | nein              |
| `Stein`      | Helle Steinoptik, reduziert                          | nein              |
| `Standard`   | Sonora-Design                                        | —                 |

**Leben im Player:** Membranen, Zeiger und Lichter hängen am Audio-Puls (`--st-level`, `--st-bass`, `--st-beat`). Die Leuchtfarbe (`--lk-light`) gehört dem Gerät, bis eine Filterwelt sie umfärbt. Spielt ein Lautsprecher im Heimnetz, fehlt das Klangsignal; dann atmen die Geräte gleichmäßig. Wo das Gerät die Lautstärke nicht setzen darf (iOS), steuert der große Regler die Stelle im Titel. Bei reduzierter Bewegung stehen alle Ansichten still.

**Regel zu Marken:** In der Oberfläche erscheinen keine Herstellernamen, Logos oder Schriftzüge — weder als Stilname noch auf den Geräte-Flächen. Herstellernamen sind nur dort erlaubt, wo sie sachlich nötig sind: in der internen Geräteerkennung (Profil-IDs der API, z. B. `devialet-phantom`), bei der Anzeige des vom Gerät selbst gemeldeten Namens und in der Kompatibilitätsliste des README mit dem Hinweis, dass keine Verbindung zu den Herstellern besteht (zulässige beschreibende Nennung, vgl. Art. 14 Abs. 1 lit. c UMV / § 23 MarkenG). Frühere, nach Herstellern benannte Stil-IDs in gespeicherten Einstellungen werden beim Laden auf die neuen IDs umgestellt.

## 7a. Klang-Labor

Der Tab „Klang“ im Vollbildplayer (`EffectsStudioPanel`) macht das Cover zum Bedienfeld. Jeder der zwölf Filter ist eine **Filterwelt** (`studio/filter-worlds.ts`) mit eigener Farbe, eigenem Bewegungsbild und einem prägenden Regler (`heroParameter`).

- **Cover** (`WorldCover`): verformt sich nach den echten Filterwerten (`resolveWorldVisual` liefert Stärke und Zyklusdauer aus dem Audiographen), nicht nach Zufall. Mehr Bass heißt mehr Ausschlag, eine niedrigere Grenzfrequenz heißt trüberes Wasser. Bei 8D kreist das Licht im Tempo des Klangs; die genaue Position zeigt es nicht an. Karaoke zeigt den mitlaufenden Songtext.
- **Klangpunkt** (`SoundPuck`): ziehbarer Punkt auf dem Cover, der zwei Werte zugleich steuert. Tastatur: Pfeiltasten, mit Umschalt größere Schritte, Pos1 setzt zurück.
- **Raum** (`WorldAtmosphere`): dieselbe Welt füllt den Hintergrund des Players; beim Filterwechsel läuft eine Farbwelle durch die App (`launchWorldFlood`), und das Cover im Dock übernimmt den Look.
- **Aufbau**: Name, ein Hauptregler, Filterleiste, darunter „Feinschliff“, „Equalizer“ und „Eigene“. „Original“ vergleicht jederzeit mit dem unbearbeiteten Klang.
- **Equalizer** (`EqCurveStage`): Live-Spektrum mit der Gesamtkurve aus Filter und 10-Band-Equalizer. Zehn ziehbare Punkte, per Tastatur ±0,5 dB, mit Umschalt ±3 dB, Pos1 = 0 dB.
- Nichts blinkt schneller als dreimal pro Sekunde. „Bewegung reduzieren“ hält alle Welten an; Farbe und Form bleiben.

---

## 7b. Kopfkino

Podcasts und Hörbücher wohnen in einem eigenen Raum (`features/spoken/`), nicht zwischen der Musik. Die Tür steht als breiter Knopf unter „Mehr“ (`RoomDoor`). Beim Eintreten geht das Licht aus und eine Lampe an, „Zur Musik“ führt genau dahin zurück, wo man war. Musik läuft beim Stöbern weiter und hält erst an, wenn jemand vorliest; umgekehrt genauso (`player/audio-turn.ts`).

- **Leselicht**: `.kk` überschreibt die `--st-*`-Farben, solange `:root[data-room='kopfkino']` gesetzt ist. Dunkel ist es ein grüner Lesesaal mit warmem Licht, hell ein Zimmer am Vormittag. Überschriften stehen in der Buchschrift des Systems (`ui-serif`, `New York`, `Georgia`), alles andere bleibt in der Systemschrift.
- **Lampe** (`Lamp`): steht auf der Startseite und im Player. Sie ist auch der Schlaf-Timer: Ein Tipp zieht an der Kette, danach wird es bis zum Ende langsam dunkler (`lampLight`).
- **Buch** (`OpenBook`): Links liegen die gehörten Seiten, rechts die restlichen, die Stapel wachsen und schrumpfen mit der Stelle. Bei jedem neuen Kapitel blättert eine Seite um. Podcasts sind dünner, wie ein Heft.
- **Regal** (`Spine`, `Shelf`): Buchrücken in zehn gedeckten Einbandstoffen (`cloth.ts`), je länger das Buch, desto dicker. Angefangene haben ein Lesebändchen. Quadratische Cover werden nicht beschnitten, sondern sitzen auf einem Einband mit dem Namen des Autors.
- **Leiste**: vier Bereiche (Weiterhören, Bücher, Podcasts, Stöbern), der aktive trägt ein Lesezeichen. Darüber liegt der Streifen mit dem, was gerade läuft. In der Musik schwebt stattdessen eine kleine Pille.

---

## 8. Barrierefreiheit

- Globaler `:focus-visible`-Ring in Akzentfarbe für alle Bedienelemente.
- Auf groben Zeigern (Touch) mindestens 44 px hohe Buttons, Icon-Buttons, Filter-Chips und Auswahlfelder (Tabs 40 px); Eingabefelder mit 16 px Schrift, damit iOS nicht hineinzoomt.
- Alle Aktionen sind ohne Hover erreichbar (`···`-Menü pro Titel).
- Dialoge mit Fokusfalle, `Escape` schließt nur die oberste Ebene.
- Oberflächentexte durchgehend Deutsch.

---

## 9. Bewegung

Eigenes Bewegungssystem ohne zusätzliche Abhängigkeit (`motion/react` war bereits vorhanden). CSS-Tokens in `index.css` und die TypeScript-Konstante `MOTION` in `components/MotionPrimitives.tsx` sind gespiegelt:

| Token                                  | Wert                                         | Einsatz                                 |
| -------------------------------------- | -------------------------------------------- | --------------------------------------- |
| `--sn-ease-out` / `MOTION.easeOut`     | `cubic-bezier(0.22, 1, 0.36, 1)`             | Eintritte, Karten, Listen               |
| `MOTION.easeIn`                        | `cubic-bezier(0.5, 0, 0.75, 0)`              | Austritte                               |
| `--sn-ease-glide` / `MOTION.easeGlide` | `cubic-bezier(0.16, 1, 0.3, 1)`              | Seitenwechsel, Cover-Flug, Bottom-Sheet |
| `--sn-ease-spring`                     | `linear(…)`-Feder mit leichtem Überschwingen | Dialoge, Menüs, Toasts, Druckgefühl     |
| `--sn-duration-fast/normal/slow`       | 140 / 220 / 360 ms                           |                                         |
| `MOTION.glide` / `pop` / `sheet`       | Federn (Steifigkeit 520 / 640 / 360)         | Markierungen / Menüs / große Flächen    |

**Regeln:** Bewegt werden vor allem `transform` und `opacity`; Unschärfe nur kurz beim Wechsel. Dauerbewegung gibt es bei der Wiedergabe und auf den Bühnen, sie muss zum Inhalt der Seite gehören. `MotionConfig reducedMotion="user"` (in `main.tsx`) schaltet alle `motion`-Transformationen bei „Bewegung reduzieren“ ab, der globale CSS-Block setzt Animationsdauern auf ~0 und hebt das Druckgefühl auf.

**Wo sich etwas bewegt:**

- **Glas-Dock:** Die Pille des aktiven Tabs gleitet per `layoutId` zum Ziel, das Symbol hebt sich federnd; Titel und Künstler wechseln mit kurzer Unschärfe, Play/Pause morpht mit Drehung, das Cover pulsiert mit dem Schlag (`--st-beat`).
- **Segmente & Tabs:** Die Segment-Pille der Mediathek und der Unterstrich der `Tabs` gleiten per `layoutId` zum neuen Ziel.
- **Ansichtswechsel (`ViewStage`):** tiefer hinein von rechts, zurück von links, zwischen gleichrangigen Bereichen steigt die Ansicht leicht auf; jeweils mit kurzer Unschärfe. Bei Cover-Flügen wird nur überblendet.
- **Seitenwechsel innerhalb von Ansichten (`TabPanelTransition`):** `forward` gleitet von rechts herein (Album, Künstler, Sammlung, Playlist öffnen), `back` nach rechts hinaus, `none` steigt leicht auf, `fade` blendet nur — für Übergänge mit Cover-Flug.
- **Cover-Flug (`CoverFlight.ts`):** Beim Antippen eines Albumcovers (Raster, Startseite) bzw. des Covers in der Studio-Leiste fliegt eine Kopie per FLIP an die Stelle des großen Covers (460 ms, `easeGlide`) und beim Schließen des Players wieder zurück; der Player selbst klappt per `clip-path` aus der Leiste auf und in sie zurück. Beim Öffnen von Songtext, Klang oder „Als Nächstes“ schrumpft das Cover auf dem Handy in die Kopfzeile (`LAYOUT_ID.playerCover`). Im Vollbildplayer gleiten Titel, Suchleiste, Transport und Fußleiste gestaffelt hinterher. Wechselt der Titel, gleitet das Cover seitlich in Sprungrichtung.
- **Start der App (`studio/start/`):** Schon im ersten Bild liegt eine Schallplatte da (Aufbau in `index.html`, Helligkeit aus `public/start.js`). Ihre fünf Rillen leuchten von außen nach innen auf, je eine pro echtem Schritt: Programm, Sitzung, Ansicht, erste Hälfte der Daten, alle Daten. Danach öffnet sich das Label wie eine Blende, und man fliegt durch die Platte in die App. Beim Neuladen im selben Fenster geht es kürzer, spätestens nach 4 Sekunden geht sie auf, und bei „Bewegung reduzieren“ blendet sie nur aus.
- **Neuigkeiten (`features/news/`):** Jede Version ist eine Schallplatte mit eigener Hülle in flachen Farben. Beim Öffnen gleitet die Platte heraus und dreht sich, die Änderungen erscheinen gestaffelt als Titelliste mit Seite A (Neu) und Seite B (Verbessert). Darunter stehen alle Versionen in einer Plattenkiste, die gewählte ragt heraus; Wischen blättert. Neues lässt sich dort ausprobieren (`demo`) oder direkt öffnen (`place`). Eine neue Version braucht in `SleeveArt.tsx` ein eigenes Motiv und eine Etikettfarbe.
- **Herunterziehen (`studio/pull-strings/`):** Fünf Saiten zwischen Kopfleiste und Seite, gespannt vom Finger. Ihre Schwingung ist gerechnet (Fourier-Reihe der gezupften Saite, hohe Obertöne verklingen zuerst). Beim Laden spielen sie Akkorde. Gezeichnet wird nur, solange sich etwas bewegt.
- **Bühnen der Playlist-Seiten (`features/playlists/stages.css`):** Jede Seite hat eine eigene Bewegung, die etwas über ihren Inhalt sagt: Coverregal (Übersicht), atmende Collage (Playlist), Umlaufbahn (Mix), Lichtweg mit Komet (Klangreise), Coverwand (Regeln), Stimmungslicht (Beschreiben). Die Musik wirkt über `--st-bass`, `--st-beat` und `--st-level` mit; bei „Bewegung reduzieren“ stehen die Bühnen still.
- **Bühnen von Favoriten und Hörverlauf (`features/favorites/heart.css`, `features/history/history.css`):** Herzschlag aus Covern (Favoriten), Flug durch gestaffelte Cover (Zuletzt), Tagesuhr mit den Farben des Himmels (Rückblick), Jahres-Geschichte in Vollbild und die Verbindungslinie zu ListenBrainz.
- **Bühnen von Sammlungen, Ordnern und Radio (`features/collections/`, `features/folders/`, `features/radio/`):** Kartenfächer, der sich öffnet (Sammlungen), Sog in die Tiefe mit Karteikarten als Rückweg (Ordner), Senderskala mit Rauschen zwischen den Sendern (Radio).
- **Listen & Raster:** Karten (`.sn-card-enter`) und Listenzeilen (`List` → `.sn-list-reveal`) erscheinen beim Laden gestaffelt, nur für den ersten Bildschirm (12 Karten, 16 Zeilen) — beim Scrollen wird nichts nachanimiert.
- **Feedback:** Play/Pause morpht mit Drehung, das Herz zieht sich zusammen und federt nach, Icon-Buttons/Chips/Cover sinken beim Drücken ein und federn zurück; Dialoge und Menüs federn auf, Meldungen kommen als kleine Platte von oben, rollen zur Seite und ziehen den Text auf, Bottom-Sheets schieben sich auf dem Handy von unten herein.
