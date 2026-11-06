# Zweifach Einklappbare Linke Studio-Navigation mit Glas-Reiter

Dieser Plan ersetzt alle überladenen horizontalen Zusatz-Navigationsleisten durch eine einzige, ruhige und luxuriös animierte linke Seitenleiste, die sich über einen dezenten vertikalen Glas-Reiter mittig am Rand zweifach einklappen lässt: von der vollen Ansicht über kompakte kleine Symbole bis zum vollständigen Ausblenden.

## User Review & Critical Decisions

> [!IMPORTANT]
> Die folgenden Architekturentscheidungen setzen Ihre bestätigten Vorgaben aus der Rückfrage-Runde direkt um:

- **Bestätigte Entscheidung 1 — Zweifach einklappbarer 3-Stufen-Zyklus (`Voll` ↔ `Icons` ↔ `Komplett weg`)**: Die linke Leiste schaltet schrittweise zwischen **Stufe 1 (Voll, 236 px)**, **Stufe 2 (Kleine Symbole, 64 px)** und **Stufe 3 (Komplett ausgeblendet, 0 px)** und von dort wieder schrittweise zurück (`0 px` → `64 px` → `236 px`).
- **Bestätigte Entscheidung 2 — Vertikaler Glas-Reiter mittig am linken Rand**: Direkt an der rechten Außenkante der Seitenleiste sitzt auf mittlerer Bildschirmhöhe (`top-1/2 -translate-y-1/2`) ein schlanker, vertikaler Liquid-Glass-Reiter. Gleitet die Leiste komplett nach links weg (`0 px`), haftet dieser Reiter dezent am linken Bildschirmrand, sodass die Navigation jederzeit mit einem Klick wieder hervorgeholt werden kann.
- **Bestätigte Entscheidung 3 — Radikale Entschlackung & Minimal-Kopfzeile**: Der mehrzeilige horizontale Reiter-Block über dem Inhalt (siehe Ihr Screenshot) sowie das mittige Topbar-Dock werden vollständig entfernt. Oben verbleiben lediglich ein kleiner Such-Button (`⌘K`) und der Profil-Button.

---

## 1. Overview & Core Concept

- **What It Does**: Bündelt die gesamte App-Navigation in einer einzigen, aufgeräumten linken vertikalen Leiste mit 3 Breitenstufen (`236 px`, `64 px`, `0 px`) und einem mitfahrenden seitlichen Reiter-Griff.
- **Target Audience / Persona**: Hörerinnen und Hörer, die eine aufgeräumte, fokussierte High-End-Musikoberfläche wünschen, bei der Album-Cover und Musik im Mittelpunkt stehen und die Navigation bei Bedarf komplett aus dem Sichtfeld verschwinden kann.
- **Key Value**: Kein doppeltes oder mehrzeiliges Navigations-Chaos mehr; maximale Bühnenfläche für Alben und Player bei gleichzeitig sofortiger Erreichbarkeit über den seitlichen Glas-Reiter.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Stufe 1 — Vollansicht (`expanded`, 236 px)**: Zeigt das Sonora-Logo oben, eine klare, vertikale Liste der Bereiche (*Start*, *Suche*, *Alben*, *Künstler*, *Titel*, *Playlists*, *Hörverlauf*, *Party & Remote*, *Admin Studio*) mit gleitender Karmesin-Aktiv-Pille und einen kompakten Status am unteren Rand.
  2. **Erster Klick auf den Reiter → Stufe 2 — Kleine Symbole (`compact`, 64 px)**: Die Leiste zieht sich per sanfter Federphysik (`motion`) auf eine schmale Symbol-Schiene zusammen. Textlabels und Zähler blenden weich aus; es bleiben nur die präzisen, kleineren Symbole (mit Tooltip beim Überfahren) sowie die gleitende Aktiv-Pille.
  3. **Zweiter Klick auf den Reiter → Stufe 3 — Komplett ausgeblendet (`hidden`, 0 px)**: Die Symbol-Leiste gleitet vollständig nach links aus dem Sichtfeld (`width: 0`). Der Hauptinhalt nutzt nun 100 % der Bildschirmbreite. Am linken Bildschirmrand bleibt mittig nur der dezente vertikale Glas-Reiter (`18 px` breit, `64 px` hoch) mit animiertem Chevron-Pfeil und feiner Karmesin-Akzentlinie sichtbar.
  4. **Rückweg über den Reiter (`hidden` → `compact` → `expanded`)**: Ein Klick auf den Reiter am linken Rand holt zuerst die dezente Symbol-Leiste (`64 px`) hervor; der nächste Klick öffnet wieder die volle Ansicht (`236 px`). Zusätzlich zeigt der Reiter einen feinen Stufen-Indikator (3 Mikro-Punkte für die aktuelle Stufe).
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Minimalistisches High-End-Audio-Studio – ruhig, dunkel-transluzent, frei von doppelten Menüleisten oder verschachtelten Boxen.
  - *Color Palette & Mood*: Tiefes Obsidian-Glas (`--sn-bg-canvas: #09090b`, Sidebar `rgba(18, 18, 22, 0.9)`) mit feiner vertikaler Haarlinie (`rgba(255, 255, 255, 0.07)`) und Karmesin-Akzent (`#fa243c`) für den aktiven Bereich.
  - *Typography & Hierarchy*: Einzelzeilige, ruhige Beschriftungen (`13 px`, `font-medium`), tabellarische Zähler (`tabular-nums`) nur in der ausgeklappten Stufe, kein Umbruch in zwei Zeilen.
  - *Component Styling & Layout*: Die Hauptbühne (`<main>`) passt ihren linken Abstand (`padding-left` / `margin-left`) synchron zur aktuellen Stufe (`236 px` → `64 px` → `0 px`) mit derselben Feder-Charakteristik an.
- **Interactive Feedback & Motion**:
  - Federanimierte Breiten- und Positionsübergänge (`type: 'spring', stiffness: 360, damping: 34`) für Seitenleiste, Reiter und Hauptinhalt.
  - Gleitende Aktiv-Markierung (`layoutId="sn-sidebar-active-pill"`) sowohl im Vollmodus als auch im kompakten Symbol-Modus.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Bidirektionaler 3-Stufen-Reiter (`expanded` → `compact` → `hidden` → `compact` → `expanded`)**:
  - *Chosen Approach*: Eine deterministische Zustandsmaschine mit Modus (`expanded` | `compact` | `hidden`) und Schaltrichtung (`shrinking` | `expanding`), sodass jeder Klick auf den mittigen Reiter exakt eine Stufe weiter schaltet (Voll → Kleine Symbole → Komplett weg → Kleine Symbole → Voll). Zusätzlich erlaubt das Tastenkürzel `⌘B` / `Ctrl+B` jederzeit denselben Stufenwechsel.
  - *Why*: Ein einziger, aufgeräumter Reiter ohne mehrere verwirrende Einzel-Buttons erfüllt exakt das gewünschte „zweimal einklappen und wieder zurück“-Verhalten.
  - *Alternatives Considered*: Zwei separate Pfeil-Buttons am Reiter wurden verworfen, da ein einzelner eleganter Griff ruhiger und intuitiver wirkt.
- **Decision 2 — Vereinheitlichung für alle Bildschirmbreiten**:
  - *Chosen Approach*: Entfernung des mehrzeiligen `<Tabs>`-Blocks über dem Hauptinhalt und des Topbar-Docks. Auch auf schmaleren Fenstern wird ausschließlich die linke 3-Stufen-Leiste genutzt (die sich dort bei Bedarf auf kleine Symbole oder komplett auf `0 px` einklappen lässt).
  - *Why*: Verhindert das im Screenshot gezeigte Umbruch-Chaos vieler Reiter und sorgt für ein konsistentes, ruhiges Erscheinungsbild.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Component Diagram**:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                       StudioShellFrame (App State)                      │
│  • sidebarMode: 'expanded' (236px) | 'compact' (64px) | 'hidden' (0px)  │
│  • cycleDirection: 'shrinking' | 'expanding'                            │
└───────────────────┬─────────────────────────────────┬───────────────────┘
                    │                                 │
                    ▼                                 ▼
┌───────────────────────────────────────┐ ┌───────────────────────────────┐
│   Left Collapsible Sidebar + Reiter   │ │    Minimal Top Header Bar     │
│  ┌─────────────────────────────────┐  │ │  • Rechts: Kleiner Such-Btn   │
│  │ Panel (236px / 64px / 0px)      │──┼─┤    (⌘K Overlay) & Profil-Menü │
│  │  • Brand Header                 │  │ └───────────────┬───────────────┘
│  │  • 1-Spalten Nav-Liste          │  │                 │
│  │    mit Spring Active Pill       │  │                 ▼
│  └─────────────────────────────────┘  │ ┌───────────────────────────────┐
│  ┌─────────────────────────────────┐  │ │   Main Stage Content Area     │
│  │ Mittiger Vertikaler Glas-Reiter │  │ │  • Synchrones Links-Offset    │
│  │  • Sitzt an rechter Leistenkante│  │ │    (236px -> 64px -> 0px)     │
│  │  • Bleibt bei 0px am linken Rand│  │ │  • AnimatePresence View-Swap  │
│  └─────────────────────────────────┘  │ └───────────────────────────────┘
└───────────────────────────────────────┘
```

- **Data Model & State**:
  - `SidebarCollapseStage`: `'expanded' | 'compact' | 'hidden'`
  - `SidebarCycleState`: `{ stage: SidebarCollapseStage; direction: 'shrinking' | 'expanding' }`
  - Reine Übergangsfunktion `advanceSidebarStage(current: SidebarCycleState): SidebarCycleState`:
    - `expanded` → `{ stage: 'compact', direction: 'shrinking' }`
    - `compact` (wenn `shrinking`) → `{ stage: 'hidden', direction: 'expanding' }`
    - `hidden` → `{ stage: 'compact', direction: 'expanding' }`
    - `compact` (wenn `expanding`) → `{ stage: 'expanded', direction: 'shrinking' }`
- **Interactive Component & State Mapping**:
  - **Mittiger Glas-Reiter (`<button aria-label="...">`)**: Ruft `advanceSidebarStage` auf, zeigt je nach nächster Schaltrichtung einen feinen linken (`‹`) oder rechten (`›`) Chevron sowie 3 dezente Stufen-Punkte und besitzt einen vollwertigen Touch-Hitbox-Bereich.
  - **Kompakter Such-Trigger oben rechts**: Öffnet bzw. fokussiert die Suche (`activeNav = 'search'`) ohne dauerhafte Suchleisten-Überladung in der Kopfzeile.
  - **Profil-Menü oben rechts**: Kompakter Avatar-Button für Konto, Admin-Studio, Theme-Wechsel und Abmeldung.
