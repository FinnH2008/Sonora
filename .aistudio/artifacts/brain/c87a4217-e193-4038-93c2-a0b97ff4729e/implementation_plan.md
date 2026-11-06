# Sonora — Dynamisch Skalierendes Einzel-Fenster-Setup & Login

Neugestaltung der kompletten Anmeldung und Ersteinrichtung als **ein einziges, zentriertes Liquid-Glass-Fenster**, das sich ohne seitliche Zusatzspalten Schritt für Schritt weiterklicken lässt und seine Breite sowie Höhe flüssig an den jeweiligen Schritt-Inhalt anpasst.

### User Review & Critical Decisions

> [!IMPORTANT]
> Alle drei Kernentscheidungen aus deinen Antworten sind verbindlich in diesen Plan übernommen:

- **Bestätigte Entscheidung 1 (Dynamische Größen-Animation)**: Es gibt immer **nur ein einziges Fenster** auf dem Bildschirm. Beim Klick auf „Weiter“ oder „Zurück“ skaliert dieses Fenster seine Breite (z. B. kompakt `460px` bei Login/Willkommen, mittel `540px` beim Admin-Konto/Scan, breit `680px` beim Ordner-Browser & den Audio-Karten) und seine Höhe sanft per Feder-/Cubic-Bezier-Übergang passend zum jeweiligen Inhalt.
- **Bestätigte Entscheidung 2 (Fortschrittsanzeige)**: Am oberen Rand des Fensters verläuft eine **dünne, durchgehende Fortschrittslinie** (`2px` hoch, Apple-Music-Crimson `#fa243c`), die sich beim Weiterklicken fließend von Schritt 1 bis 6 füllt — ohne überladene Schritt-Tabellen oder Seitenleisten.
- **Bestätigte Entscheidung 3 (Fokussiertes Login-Fenster)**: Auch die normale Anmeldung verzichtet komplett auf eine zweite Spalte und erscheint als **ein einzelnes, fokussiertes Fenster** mit integriertem Umschalter für *Anmelden*, *Party-Code* und *Einladung* sowie direktem Einstieg in den Setup-Assistenten.

---

### 1. Overview & Core Concept

- **Was es tut**: Statt mehrerer nebeneinanderliegender Boxen oder einer permanenten Kapitel-Seitenleiste schwebt ein einzelnes, edles Apple-Music-Glasfenster mittig über dem dunklen Studio-Hintergrund. Jede Aktion führt über einen klaren „Weiter“-Button im unteren Fensterrand nahtlos zum nächsten Schritt, während das Fenster organisch mitwächst oder sich zusammenzieht.
- **Zielgruppe & Kontext**: Administratoren bei der Ersteinrichtung ihres selbstgehosteten Musikservers sowie wiederkehrende Hörer und Party-Gäste auf Desktop, iPad und iPhone.
- **Kernmehrwert**: Maximale Ruhe und Konzentration auf genau eine Aufgabe pro Schritt — wie beim Einrichten eines neuen Mac, iPhones oder Apple-Music-Profils.

---

### 2. User Experience & Visual Design

- **Schritt-für-Schritt-Ablauf im Einzel-Fenster**:
  1. **Anmelde-Modus (Kompakt · `460px` Breite)**:
     - Ein einzelnes Fenster mit dezenter Marken-Kopfzeile, einem 3-Wege-Segment-Umschalter (*Anmelden* · *Party-Code* · *Einladung*), den jeweiligen Eingabefeldern, dem primären Crimson-Button sowie zwei ruhigen Fußzeilen-Aktionen (*Studio-Vorschau starten* und *Setup-Assistent starten*).
  2. **Schritt 1 — Willkommen (Kompakt · `480px` Breite)**:
     - Dünne Fortschrittslinie oben bei `16 %`. Kurze, einladende Vorstellung von Sonora mit drei klaren Kernpunkten und einem einzigen großen Button **„Einrichtung starten →“**.
  3. **Schritt 2 — Administrator-Konto (Mittel · `520px` Breite)**:
     - Das Fenster wächst sanft auf `520px`. Fortschrittslinie bei `33 %`. Eingabe für Benutzername & Passwort (inkl. 1-Klick-Passphrase-Generator und 5-Segment-Sicherheitsanzeige) sowie eine auswählbare Karte für die automatische CC0-Referenzmediathek. Unten: **„← Zurück“** und **„Konto erstellen & weiter →“**.
  4. **Schritt 3 — Musikordner verbinden (Breit · `680px` Breite)**:
     - Für den `MEDIA_ROOT`-Ordner-Explorer weitet sich das Fenster geschmeidig auf `680px` (`50 %` Fortschritt). Übersichtliche Ordnerliste mit Audio-Zähler, direkter Pfad-Übernahme und einer Liste bereits verbundener Ordner. Unten: **„← Zurück“** und **„Weiter zum Scan →“**.
  5. **Schritt 4 — Mediathek indizieren (Mittel · `540px` Breite)**:
     - Das Fenster zieht sich wieder fokussiert auf `540px` zusammen (`66 %` Fortschritt). Großer Scan-Auslöser mit Echtzeit-Ergebnisanzeige (geprüfte Dateien, neu hinzugefügte Titel, Cover-Art) und **„Weiter zu Klang & Streaming →“**.
  6. **Schritt 5 — Klang & Streaming (Breit · `640px` Breite)**:
     - Das Fenster öffnet sich auf `640px` (`83 %` Fortschritt) für die drei nebeneinanderliegenden Audio-Qualitätskarten (*High-Efficiency Opus*, *Bit-Perfect Lossless*, *Universal MP3*), die Bitraten-Auswahl und Metadaten-Schalter. Unten: **„← Zurück“**, **„Überspringen“** und **„Speichern & weiter →“**.
  7. **Schritt 6 — Bereit zum Abspielen (Mittel · `520px` Breite)**:
     - Fortschrittslinie erreicht `100 %`. Kompakte Abschluss-Ansicht mit Hinweisen zur iPhone-/Android-/Desktop-Installation (PWA) und dem finalen Button **„Sonora Studio öffnen →“**.

- **Visual Identity & Theme**:
  - *Ästhetische Richtung*: Apple Music / macOS Setup Assistant — ein einzelnes, tiefenscharfes Frosted-Glass-Fenster (`backdrop-filter: blur(48px) saturate(190%)`, `rounded-[28px]`) vor einem ruhigen, dunklen Ambient-Hintergrund (`#0a0a0c`).
  - *Farbverteilung (60-30-10)*: 60 % tiefschwarze Studio-Bühne, 30 % transluzente Glas-Oberfläche mit feinen Haarlinien (`border-white/[0.08]`), 10 % Apple-Music-Crimson (`#fa243c`) für die obere Fortschrittslinie und den primären „Weiter“-Button.
  - *Typografie & Hierarchie*: Klare Sans-Serif-Überschriften (`text-2xl sm:text-3xl font-bold tracking-tight`), ruhiger Fließtext und tabellarische Ziffern (`tabular-nums`) für Dateizähler und Bitraten.
  - *Interaktive Skalierung & Motion*: Das zentrale Fenster nutzt sanfte CSS-/Motion-Übergänge (`transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]`) für `max-width` sowie eine animierte Höhenanpassung über einen internen `ResizeObserver`-Wrapper, sodass das Fenster beim Schrittwechsel flüssig atmet, statt hart zu springen.

---

### 3. Key Product Decisions & Trade-Offs

- **Entscheidung 1: Ein einziges selbstskalierendes Fenster statt Split-Screen**
  - *Gewählter Ansatz*: Entfernen aller linken Seitenleisten, Marketing-Spalten und separaten Zusatzkarten außerhalb des Hauptfensters.
  - *Warum*: Mehrere gleichzeitige Boxen lenken das Auge ab. Ein einzelnes zentriertes Fenster, das je nach Aufgabe seine optimale Breite und Höhe annimmt, wirkt deutlich hochwertiger und führt den Nutzer zwingend durch den Prozess.
  - *Verworfene Alternative*: Feste Fenstergröße für alle Schritte (wäre für den Login zu klobig und für den Ordner-Browser zu eng).
- **Entscheidung 2: Durchgehende 2px-Fortschrittslinie im oberen Fensterrand**
  - *Gewählter Ansatz*: Eine nahtlos in die obere Fensterkante eingelassene Fortschrittslinie (`h-0.5 bg-brand transition-all duration-500`) kombiniert mit einer dezenten Textzeile (`Schritt X von 6`) über dem Fenstertitel.
  - *Warum*: Zeigt jederzeit klar an, wie weit man im Setup ist, ohne Platz für klickbare Schritt-Tabellen zu verschwenden.
- **Entscheidung 3: Party-Code direkt als Tab im Einzel-Fenster**
  - *Gewählter Ansatz*: Statt einer separaten Karte außerhalb des Login-Fensters wird *Party-Code* direkt als dritter Tab neben *Anmelden* und *Einladung* in das einzelne Fenster integriert.
  - *Warum*: Bewahrt das strikte Ein-Fenster-Prinzip auch auf dem Anmeldebildschirm, ohne die Schnellbeitritts-Funktion für Party-Gäste zu verlieren.

---

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architektur- & Komponenten-Diagramm**:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    Vollbild-Hintergrundbühne (100dvh)                   │
│                                                                         │
│         ┌─────────────────────────────────────────────────────┐         │
│         │  ═══ Durchgehende 2px Fortschrittslinie (0–100%) ═  │         │
│         │  [ Sonoras Emblem ]                [ Hell/Dunkel ]  │         │
│         ├─────────────────────────────────────────────────────┤         │
│         │                                                     │         │
│         │     Dynamisch skalierender Inhalts-Container        │         │
│         │     (ResizeObserver-Höhenübergang + Schritt-Breite) │         │
│         │                                                     │         │
│         │     • Login / Party-Code / Einladung (460px)        │         │
│         │     • Schritt 1: Willkommen          (480px)        │         │
│         │     • Schritt 2: Admin-Konto         (520px)        │         │
│         │     • Schritt 3: Ordner-Browser      (680px)        │         │
│         │     • Schritt 4: Mediathek-Scan      (540px)        │         │
│         │     • Schritt 5: Klang & Streaming   (640px)        │         │
│         │     • Schritt 6: App & Abschluss     (520px)        │         │
│         │                                                     │         │
│         ├─────────────────────────────────────────────────────┤         │
│         │  [ ← Zurück ]            [ Überspringen ] [ Weiter ]│         │
│         └─────────────────────────────────────────────────────┘         │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Datenmodell & State**:
  - `wizardStep` (`1..6`): Steuert den aktiven Einrichtungsschritt, die Zielbreite des Fensters (`STEP_WIDTH_CLASS[wizardStep]`) und den Füllstand der oberen Fortschrittslinie (`(wizardStep / 6) * 100`).
  - `authMode` (`'login' | 'party' | 'invite'`): Steuert den aktiven Tab im Einzel-Fenster, wenn sich die Ansicht im Anmeldemodus befindet.
  - `contentHeight` (`number | 'auto'`): Gemessen über einen `ResizeObserver` auf dem inneren Schritt-Inhalt, damit die Höhe des äußeren Glas-Fensters bei jedem Klick auf „Weiter“ oder „Zurück“ weich per CSS-Transition interpoliert wird.

- **Interaktives State-Mapping**:
  - **Klick auf „Weiter“ / Formular-Submit**: Validiert die Eingaben des aktuellen Schritts (z. B. Admin-Konto in Schritt 2 über `POST /api/setup`, Ordner-Auswahl in Schritt 3 über `POST /api/v1/admin/libraries`, Scan in Schritt 4 über `POST /api/v1/admin/libraries/:id/scan`, Audio-Vorgaben in Schritt 5 über `PUT /api/v1/admin/settings/:key`) und schaltet `wizardStep` um `+1` weiter.
  - **Klick auf „← Zurück“**: Schaltet `wizardStep` um `-1` zurück (sofern Schritt 2 noch nicht dauerhaft gesperrt ist bzw. ab Schritt 3 zurück bis Schritt 3), wobei sich das Fenster wieder auf die Zielgröße des vorherigen Schritts anpasst.
  - **Party-Code-Tab**: Prüft den 6-stelligen Code und wechselt direkt in die mobile Party-Gastansicht (`/?party=<CODE>`).
