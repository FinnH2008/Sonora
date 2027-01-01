# Changelog

All notable changes to **Sonora** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.22.0] - 2027-01-01

### Neu

- Sammlungen erklären sich selbst: eine bewegte leere Seite und Vorschläge, die ein Tipp anlegt.
- „In Sammlung legen“ auf Album- und Künstlerseite und im Titelmenü, mit Flug-Animation und neuer Sammlung direkt im Blatt.

### Geändert

- Breitbild: „Mehr“ und Profil öffnen sich als kompaktes Feld am Knopf, das Cover im Player ist gedeckelt.
- Handy: Die KI-Zeile schwebt ohne dunklen Kasten, solange nichts läuft; der Knopf für Feuerwerk und Schnee steht oben.
- Albumseite: „Zufällig abspielen“ ist ein runder Knopf.

## [1.21.0] - 2027-01-01

### Neu

- Breitbild: Seiten nutzen die volle Breite, Cover werden größer, die Menüs füllen ab 1024 px den Bildschirm und der Player ordnet Cover und Regler nebeneinander.
- KI-Felder haben einen umlaufenden Leuchtrand, ihre Knöpfe einen Flüssigmetall-Stil.
- Die Bandmaschine in der Verwaltung ist neu gezeichnet (Metallspulen, Tonkopf, Pegelanzeigen).

---

## [1.20.0] - 2027-01-01

### Neu

- Neuer Look für Seiten, Player und Menüs, auch im hellen Design. „Klassisch“ (wie bisher) bleibt wählbar; beim ersten Start fragt eine Wisch-Vorschau, was man möchte. Ein Schalter ersetzt den bisherigen Menü-Schalter.

---

## [1.19.0] - 2027-01-01

### Neu

- Chromecast: Cast-Geräte im Heimnetz finden (mDNS) oder per IP-Adresse eintragen und wie andere Lautsprecher steuern, mit Warteschlange, Lautstärke und Schlaftimer. Ohne neue Abhängigkeit.

### Sicherheit

- Cast-Geräte weisen sich mit einem Zertifikat aus, das sich nicht prüfen lässt; Sonora verbindet sich deshalb nur mit Adressen aus dem Heimnetz. Die Geräte holen Titel über zufällige Adressen, die nur für genau ein Stück gelten und verfallen.

---

## [1.18.0] - 2026-12-31

### Neu

- AcoustID: Titel am Klang erkennen (Chromaprint aus ffmpeg), auf Knopfdruck im Metadaten-Editor und beim Einlesen für Titel ohne jeden Künstler.

---

## [1.17.0] - 2026-12-31

### Neu

- Last.fm: „Läuft gerade“ und Scrobbeln je Konto, mit Warteschlange und Wiederholung (Migration `025_lastfm.sql`).
- Verwaltung „Dienste“: Schlüssel werden in der App eingetragen und nie wieder angezeigt.

---

## [1.16.3] - 2026-12-31

### Neu

- `docs/rechtliches.md` zu Urheberrecht, Kopierschutz, Teilen, Diensten und Haftung, verlinkt in README und Hilfe.

---

## [1.16.2] - 2026-12-31

### Geändert

- Alle Blätter (Lautsprecherwahl, Titelmenüs, Auswahlen, Rückfragen, Suche) haben im Menü-Stil „Farbe“ denselben Look wie das Menü. „Klassisch“ lässt sie unverändert.

---

## [1.16.1] - 2026-12-31

### Behoben

- Menü „Farbe“: Ein langer Gerätename kürzt „Lautsprecher“ nicht mehr ab, sondern steht vollständig darunter.

---

## [1.16.0] - 2026-12-31

### Geändert

- **Neue Startanimation „Name aus Licht“**: Lichtspuren kreisen, bis die Mediathek geladen ist, werden zum Namen und fliegen in die App. Ein Tipp überspringt, beim Neuladen läuft eine kurze Fassung, bei abgeschalteter Bewegung steht nur der Name da.

---

## [1.15.0] - 2026-12-31

### Neu

- **Menü „Farbe“**: Die Leiste unten und das Profil oben wachsen zu einem Menü in den Farben des laufenden Covers. Unten liegt alles zum Hören, hinter dem Profil alles zum Einrichten.
- Beide Menüs, auch das klassische, schließen sich mit einem kräftigen Wisch von überall.
- **Konto**: Unter „Menü“ lässt sich wieder das klassische Blatt wählen.

---

## [1.14.0] - 2026-12-31

### Neu

- **Hilfe**: Unter „Mehr“ erklärt eine neue Seite alle Funktionen, mit Suche.
- **Nur Symbole** (Einstellung): Leiste unten und Knöpfe zum Abspielen ohne Beschriftung, oben rechts eine gemeinsame Pille.
- Schnee und Feuerwerk lassen sich direkt dort ausschalten, wo sie erscheinen.

### Geändert

- Alle Texte sind neutraler und erklärender formuliert.
- Die Galaxie ruckelt weniger und flackert nicht mehr so stark. Die Achsen sind erklärt, jeder Stern zeigt seine Energie.
- **Windows-App**: Das Menü zum Brennen ist aufgeräumt.

### Behoben

- **Windows-App**: „Nach Updates suchen“ zeigt jetzt bei jedem Drücken, dass gesucht wurde.

## [1.13.1] - 2026-12-30

### Geändert

- **Windows-App**: Mit einem Rohling im Laufwerk steht schon vor dem Brennen da, ob der Brenner Titelnamen schreiben kann.

## [1.13.0] - 2026-12-30

### Neu

- **CDs einlesen (Windows-App)**: Eigene Musik-CDs ohne Kopierschutz als FLAC, MP3 oder AAC in die Sammlung holen, mit Namen und Cover von MusicBrainz.
- **Nach dem Brennen prüfen (Windows-App)**: Die App liest die CD zurück und vergleicht Titel, Längen, Ton und CD-Text.

### Geändert

- Kann ein Brenner keine Titelnamen schreiben, sagt die App das jetzt.
- Die Galaxie hat einen sichtbaren Zurück-Knopf. Nach einem Besuch dort führt „Mediathek“ wieder zur Mediathek statt erneut in die Galaxie.
- Der helle Rand um den Party-Code ist nur noch halb so breit.

## [1.12.2] - 2026-12-29

### Geändert

- **KI im CD-Regal (Windows-App)**: Neben „Neue CD“ und in „Was soll auf die CD?“ führt ein Knopf direkt zur KI.

## [1.12.1] - 2026-12-29

### Geändert

- **Von der leeren CD-Seite zur KI (Windows-App)**: Neben „Musik aussuchen“ steht „Von der KI zusammenstellen“.

## [1.12.0] - 2026-12-29

### Hinzugefügt

- **Der PC als Lautsprecher (`@sonora/core`, `@sonora/server`)**: Eine Sonora-App kann sich den anderen Geräten desselben Kontos als Lautsprecher anbieten. Sie hält dafür einen Ereignis-Strom offen (`GET /api/v1/remote-players/{id}/orders`), meldet, was sie spielt (`PUT …/report`), und steht dann in `GET /api/v1/upnp/renderers` mit dem Profil `sonora-app`. Alle Befehle für Lautsprecher gelten auch für sie, dazu kommt `sound` für den Filter. Andere Konten sehen sie nicht.
- **PC vom Handy steuern (`@sonora/web`)**: Läuft auf dem PC die Windows-App, steht er unter „Wo spielt die Musik?“ mit eigener Zeichnung in der Liste. Spielt er, während es hier still ist, fährt oben aus der Leiste ein Streifen heraus: Ein Tipp auf „Steuern“ übernimmt Warteschlange, Stelle, Lautstärke, Schlaf-Timer und Filter. Das Klang-Labor verstellt dann den Filter am PC, der eigene kommt zurück, sobald die Musik wieder hier spielt. Der PC zeigt mit einem kleinen Zeichen, welches Gerät gerade mitsteuert.
- **Leitung mit Netz (`@sonora/server`, `@sonora/web`)**: Antwortet eine App nicht mehr oder wird ihre Sitzung widerrufen, nimmt der Server sie aus der Liste, und die App verbindet sich nach Aussetzern von selbst neu. Titel aus Bibliotheken, die einem Konto nicht freigegeben sind, verrät auch der Status eines Lautsprechers nicht.

### Geändert

- **Knöpfe in Akzentfarbe (`@sonora/web`)**: Die Schrift darauf richtet sich nach der Akzentfarbe und bleibt auch im hellen Design gut lesbar.
- **Einsteigen beim Radio (`@sonora/web`)**: Wer still ist und einen Lautsprecher wählt, auf dem schon Radio läuft, steigt dort ein, statt den Sender mit der eigenen Warteschlange zu überspielen.

## [1.11.0] - 2026-12-29

### Added

- **Mit der KI weiterarbeiten (`@sonora/{core,db,server}`)**: `POST /api/v1/ai-playlists/refine` ändert eine Playlist auf Zuruf, etwa „finde ich gut, aber am Ende ruhiger und ohne Adele“. Das Modell kreuzt auf einem kurzen Formular nur an, was der Satz verlangt; ausgesucht wird in der Datenbank. Was passt, bleibt an seinem Platz, und die Antwort nennt nur, was sich wirklich geändert hat.
  - Ruhiger, kräftiger, fröhlicher, länger, kürzer, andere Jahre, mehr oder weniger von einem Genre, Künstler rein oder raus, ruhiges Ende, Höhepunkt in der Mitte, einzelne Titel nach Nummer oder Name. Aussortiertes kommt nicht zurück.
  - Das geht auch mit Playlists, die nicht von der KI stammen.
  - `PUT /api/v1/playlists/:id/tracks/all` ersetzt den Inhalt einer Playlist in einem Rutsch.
- **Die KI darf auf dem Gerät der App laufen (`@sonora/{core,server}`)**: Mit `engine: 'client'` stellt der Server seine Fragen der App statt dem eigenen Modell (`POST /api/v1/ai-playlists/questions/:id/answer`). Das geht auch, wenn der Server gar keine KI hat.
- **Ein Gespräch neben der Playlist (`@sonora/web`)**: Nach dem Wunsch bleibt das Magische Auge neben der Playlist stehen und hört weiter zu. Jeder Satz macht einen neuen Take: Titel rutschen heraus, neue kommen herein, der Rest rückt sichtbar an seinen Platz. Frühere Takes sind einen Tipp entfernt.
  - „Mit der KI weiterarbeiten“ steht jetzt auch bei jeder gesicherten Playlist mit bis zu 200 Titeln. Beim Sichern wählst du, ob sie sich ändert oder eine neue entsteht.
- **Eigene KI in der Windows-App (`@sonora/web`)**: „Beschreiben“ und die Verwaltung führen dort zur Wahl, wo die KI läuft (Modul `utils/own-ai`, das die App austauscht). Im Browser bleibt alles bei der KI des Servers. Ist noch keine KI da, schläft auf der Seite das magische Auge und träumt von Wünschen.
- **Neuigkeiten zu 1.11 (`@sonora/web`)**: Die neue Platte heißt „Im Gespräch“.

## [1.10.0] - 2026-12-27

### Added

- **„Auf CD brennen“ in der Windows-App (`@sonora/web`)**: Alben und Playlists haben dort einen neuen Menüpunkt, der sie zum Brenntisch der App bringt. Im Browser fehlt er, denn der kommt an kein Laufwerk. Das Brennen selbst steckt in `sonora-desktop` (Modul `utils/burn-disc`, das die App austauscht).
- **Neuigkeiten zu 1.10 (`@sonora/web`)**: Die neue Platte heißt „Selbst gebrannt“.

## [1.9.0] - 2026-12-26

### Added

- **Kopfkino, ein eigener Raum für Podcasts und Hörbücher (`@sonora/web`)**: Unter „Mehr“ gibt es eine neue Tür. Dahinter ist alles anders: Leselicht, eigene Leiste, eigener Player. „Zur Musik“ bringt dich zurück, genau dahin, wo du warst.
  - Weiterhören, Bücherregal, Podcasts und eine Suche für Podcasts und die freien Hörbücher von LibriVox. Bücher stehen als Buchrücken im Regal, je länger, desto dicker.
  - Player mit Kapiteln, 30 Sekunden vor und zurück, Tempo von 0,7 bis 2,5 und Schlaf-Timer auf Zeit oder bis zum Kapitelende. Nach einer Pause geht es ein paar Sekunden früher weiter.
  - Musik und Gesprochenes wechseln sich ab: Was zuletzt gestartet wurde, spielt und gehört auf den Sperrbildschirm. Wer in der Musik weiterstöbert, hat das Buch als kleine Pille dabei.
  - Die Verwaltung wählt unten im Regal einen anderen Ordner für Hörbücher.
- **Unterbau für Podcasts und Hörbücher (`@sonora/{core,db,scanner,server}`)**: Eigene Tabellen und Endpunkte unter `/api/v1/spoken/*`, getrennt von der Musik.
  - Podcasts: Suche im offenen Verzeichnis von Apple, Abos, neue Folgen kommen stündlich von selbst. Der Ton läuft mit Vorspulen durch Sonora hindurch und wird nicht gespeichert.
  - Hörbücher: aus einem eigenen Ordner (`AUDIOBOOKS_HOST_PATH`, `AUDIOBOOKS_ROOT`), mit Kapiteln, Sprecher und Cover. CD-Ordner gehören zusammen. Der Ordner darf auch mitten in der Musik liegen, dort taucht er dann nicht mehr auf.
  - Freie Hörbücher von LibriVox lassen sich suchen und ins Regal stellen. Vorleser, Kapitelnamen und Beschreibung kommen aufgeräumt aus dem Archiv.
  - Die Stelle in jedem Buch und jeder Folge merkt sich Sonora je Konto, auch wenn ein Buch umzieht oder eine Weile fehlt.

## [1.8.0] - 2026-12-25

### Added

- **Passwort ändern und zurücksetzen (`@sonora/{server,web}`)**: Unter „Konto“ steht jetzt ein Schloss: Fünf Stifte zeigen beim Tippen, wie sicher das neue Passwort ist, beim Sichern schnappt es zu. Alle anderen Geräte werden dabei abgemeldet (`POST /api/auth/password`).
  - Unter „Personen“ gibt die Verwaltung jemandem ein neues Passwort (`POST /api/admin/users/:id/password`). Es wird erzeugt und genau einmal gezeigt.
  - Notausgang, wenn niemand mehr hineinkommt: `RESET_PASSWORD_FOR` in Portainer auf den Namen des Kontos setzen und neu starten. Das neue Passwort steht einmal im Log. Solange die Variable stehen bleibt, passiert beim nächsten Start nichts weiter.
- **Automatische Sicherung (`@sonora/{core,db,server,web}`)**: Sonora sichert seine Datenbank jede Nacht um vier und vor jedem Update von selbst, im laufenden Betrieb und gepackt nach `/data/backups`. Die letzten sieben Nächte bleiben (`BACKUP_KEEP`), der Ordner ist wählbar (`BACKUP_DIR`).
  - Unter „Verwaltung“ → „Sicherung“ steht jeder Stand als Kassette im Regal. Ein Tipp holt ihn zurück: Sonora sichert den jetzigen Stand, prüft den alten, startet sich selbst neu und öffnet die App wieder.
  - Dazu „Jetzt sichern“, Herunterladen, Löschen und Hochladen, zum Beispiel für den Umzug auf einen neuen Server. Musikdateien sind nie dabei.
  - Klappt eine Sicherung nicht, etwa weil der Datenträger voll ist, steht der Grund in der App und im Log.
- **Feste Versionen des Servers**: Jede Version erscheint jetzt zusätzlich unter ihrer Nummer, zum Beispiel `ghcr.io/finnh2008/sonora:1.8.0`, und wird nie überschrieben. `SONORA_VERSION` hält den Stack dort fest, zusammen mit der Sicherung vor dem Update kommt man auch wieder zurück.

### Fixed

- **Beenden kurz nach dem Start (`@sonora/server`)**: Lief die Vorbereitung der KI noch, konnte der Server beim Herunterfahren mit einem Fehler abbrechen.

## [1.7.2] - 2026-12-25

### Fixed

- **Hörverlauf zählt richtig (`@sonora/{db,web}`)**: Ein ganz gehörter Titel landete doppelt im Verlauf, und jedes Öffnen der App trug den pausierten Titel noch einmal ein. „Zuletzt“, Statistik und Rückblick zeigten dadurch zu viel.
  - Einmal hören ist jetzt ein Eintrag. Gezählt wird, was wirklich lief: 30 Sekunden oder die halbe Länge. Vorspulen und Öffnen zählen nicht.
  - Vorhandene Doppel räumt der Server beim ersten Start beiseite (Tabelle `play_history_repeats`), gelöscht wird nichts.
- **Sampler zeigen die richtigen Künstler (`@sonora/web`)**: In der Albumansicht stand unter jedem Titel der Künstler des Albums. Jetzt steht dort, wer den Titel singt, und nichts, wenn es derselbe ist.
- **Adresse des Projekts (`@sonora/server`)**: Anfragen an LRCLIB, ListenBrainz und Radiosender sowie die Angaben für Fernseher nennen jetzt das richtige Repository.

### Changed

- **Schnee und Feuerwerk nur noch auf der Bühne (`@sonora/web`)**: Sie erscheinen auf „Jetzt hören“ und hinter dem Cover im Player, nicht mehr zwischen Listen, Texten und Einstellungen. Die Flocken sind weicher und schmelzen auf halber Höhe.
- **Neues liegt obenauf (`@sonora/web`)**: Kam seit dem letzten Besuch nur ein Teil einer Platte dazu, steht er in den Neuigkeiten als „Zugabe“ ganz oben.
- **Leerer Songtext (`@sonora/web`)**: Statt einer technischen Meldung laufen stumme Zeilen durchs Bild, dazu ein Knopf „Noch einmal suchen“.
- **Aufgeräumt (`@sonora/web`)**: Überall dasselbe Zeichen für Zufall, Zeiten als 3:48 statt 03:48, „Jetzt hören“ heißt auch oben so, die Kachel „Nightcore“ ist nie mehr leer, und die Schalter unter „Geräte & Apps“ stehen in einer Linie.

## [1.7.1] - 2026-12-25

Alles seit 1.0.0. Server und Windows-App tragen ab hier dieselbe Versionsnummer; 1.1 bis 1.7.0 gab es nur für die Windows-App, der Server erschien in dieser Zeit als `latest`.

### Added

- **Neuigkeiten nach jedem Update (`@sonora/web`)**: Beim ersten Öffnen nach einem Update zeigt die App, was neu ist. Jede Version ist eine Schallplatte mit eigener Hülle, die Änderungen sind ihre Titel. Manches lässt sich gleich ausprobieren, anderes mit „Ansehen“ öffnen, und alle früheren Versionen bis 1.0 stehen darunter in der Kiste.
  - Jederzeit unter „Mehr“ → „Neuigkeiten“, dort steht auch die Versionsnummer.
  - Wer zum ersten Mal da ist, bekommt den Rundgang und Neuigkeiten erst ab dem nächsten Update. Was nur Administratoren betrifft, sehen nur sie.
- **App bleibt von selbst aktuell (`@sonora/web`)**: Beim Zurückkommen fragt sie den Server nach einer neuen Fassung und lädt sich neu, sobald sie wieder im Hintergrund liegt. Das klappt auch im Heimnetz ohne HTTPS und wartet, solange Musik läuft, ein Fenster offen ist oder jemand etwas eingetippt hat.
- **Bereiche der Verwaltung in der Adresse (`@sonora/web`)**: `#/admin/ai` öffnet zum Beispiel direkt den Bereich „KI“.

- **Startanimation (`@sonora/web`)**: Beim Öffnen liegt sofort eine Schallplatte da, deren fünf Rillen mit dem echten Ladefortschritt aufleuchten. Ist die Mediathek da, öffnet sich das Label wie eine Blende, und man fliegt durch die Platte in die App; Kopfleiste und Dock gleiten dazu.
  - Neuladen im selben Fenster geht schneller, und spätestens nach 4 Sekunden ist die App zu sehen (ohne Antwort des Servers nach 12).
  - Die Platte liegt von Anfang an in der gewählten Helligkeit da; vorher blitzte die helle Ansicht beim Laden kurz dunkel auf.
  - Bei „Bewegung reduzieren“ blendet sie nur aus.

- **Playlist-Ansicht mit Verlauf als Skyline (`@sonora/{core,db,server,web}`)**: Jede Playlist ab drei Titeln zeigt eine Skyline bei Nacht. Jeder Titel ist ein Haus, so breit wie seine Dauer und so hoch wie sein Tempo, wahlweise nach Energie oder Stimmung. Darunter stehen Uhrzeiten, ein Lichtpunkt wandert mit der Musik und pulst im Takt. Mit der Maus oder dem Finger lässt sich jeder Titel ansteuern und abspielen. Das gilt auch für automatische Playlists, Feste und die Ergebnisse von „Beschreiben“, „Mix“ und „Reise“.
- **Einblicke in Playlists (`@sonora/web`)**: Künstler und Jahrzehnte filtern die Titelliste per Antippen, und die Skyline hebt die passenden Titel hervor. Der Quintenzirkel zeigt, wie viele Übergänge wie gemischt klingen. „Umsortieren“ ersetzt „Übergänge glätten“ im Menü und lässt sich zurücknehmen. In der Liste steht bei jedem Titel das Tempo.
- **Erscheinungsjahre im Stapelabruf (`@sonora/{core,db,server}`)**: `POST /api/v1/tracks/features/batch` liefert zusätzlich `years`.

- **Automatische Playlists bunt gemischt (`@sonora/{core,db,web}`)**: Neue Reihenfolge „Bunt gemischt, jeden Tag neu“ (`sortBy: mixed`), die Künstler und Alben verteilt. Sie ist bei neuen Playlists voreingestellt.

- **Eigener Bereich „KI“ in der Verwaltung (`@sonora/{core,server,web}`)**: Ein magisches Auge, die Anzeigeröhre alter Radios, zeigt, wie es der KI geht. Es wärmt sich beim Einschalten auf, schließt sich mit dem Download, wandert beim Nachdenken und zwinkert, wenn die Antwort da ist.
  - Modell wählen: Gemma 4 E2B, Qwen 3 4B, Gemma 4 E4B und alles, was schon auf dem Server liegt. Fehlt eines, lädt es sofort; nicht mehr gebrauchte lassen sich löschen.
  - „Ausprobieren“ stellt der KI einen Beispielwunsch und zeigt Ergebnis und Dauer.
  - Gründlichkeit (Schnell, Automatisch, Gründlich) und wie lange das Modell nach einem Wunsch im Arbeitsspeicher bleibt (5 Minuten, 1 Stunde, Immer). Ausschalten gibt den Speicher sofort frei.
  - Adresse, Schlüssel und Wartezeit für eigene KI-Server liegen unter „Für Fortgeschrittene“.
  - Neue Endpunkte: `GET`/`PATCH /api/v1/admin/ai`, `POST /api/v1/admin/ai/models/remove`, `POST /api/v1/ai-playlists/wake`.

- **Alles neu taggen (`@sonora/{core,db,scanner,server,web}`)**: Der neue Knopf unter Verwaltung → Musik liest alle Dateien frisch und vergleicht danach jedes Album mit MusicBrainz.
  - Verglichen wird das ganze Album: Name, Reihenfolge und Länge aller Titel. Studio und Konzert, Original und Remix werden so auseinandergehalten. Passt es nicht eindeutig, ändert Sonora nichts.
  - Ein bestätigtes Album bekommt Art (Album, EP, Single, Konzert, Sampler, Soundtrack), Jahr, richtige Titelnummern und seine Kennungen. Titel, die nur aus dem Dateinamen stammen, bekommen ihren echten Namen.
  - Ist die Online-Suche eingeschaltet, passiert das von selbst: einmal für alles, danach für neue Musik.
  - Von Hand geänderte Angaben bleiben, Musikdateien werden nie geändert.
  - `POST /api/v1/admin/enrichment/run` kennt dafür `retag: true`, der Status zeigt unter `albums`, wie viele Alben bestätigt sind.

- **Playlists für Feste (`@sonora/core`, `@sonora/db`, `@sonora/server`, `@sonora/web`)**: Weihnachten, Silvester, Geburtstag, Karneval, Valentinstag und Halloween füllen sich von selbst aus der eigenen Mediathek und mischen sich jeden Tag neu.
  - Gesucht wird in Titel und Genre, bei Weihnachten und Karneval auch im Albumnamen. Silvester und Geburtstag bekommen tanzbare Musik dazu.
  - Rund um ein Fest steht die Playlist groß auf „Jetzt hören“, das ganze Jahr unter „Playlists“. Sie lässt sich als normale Playlist sichern.
  - Neu: `GET /api/v1/occasions` und `GET /api/v1/occasions/{id}`.

- **Album prüfen (`@sonora/web`, `@sonora/scanner`, `@sonora/server`)**: Landen Titel aus verschiedenen Alben in einem Topf, etwa unter „[standalone recordings]“, zeigt die Albumseite den Knopf „Prüfen“. Für jedes andere Album steht er im Menü.
  - Sonora sucht jeden Titel bei MusicBrainz und schlägt sein richtiges Album mit Jahr, Nummer und Cover vor. Das eigentliche Album geht vor Single, Sampler und Konzert.
  - Jeder Vorschlag lässt sich ändern: anderer Treffer, eigene Suche oder ein selbst eingetippter Albumname.
  - Geändert wird erst auf Knopfdruck und nur in Sonora. Die Musikdateien bleiben, wie sie sind, und ein neuer Scan macht nichts rückgängig.
  - `POST /api/v1/admin/metadata/search` kennt dafür `kind: "track"`.

- **Qualitätssiegel auf den Covern (`@sonora/{core,db,web}`)**: Unten links zeigt jedes Album und jede Single, wie gut sie vorliegt: Hi-Res in Champagnergold, Lossless in Silber, Lossy in mattem Graphit.
  - In der Albumansicht stehen Bit-Tiefe und Abtastrate gleich daneben. Ein gemischtes Album trägt das Siegel seines schwächsten Titels.
  - Hi-Res heißt verlustfrei mit mindestens 24 Bit oder 88,2 kHz. Vorher galt jede FLAC-Datei als Hi-Res.
  - Die Schnittstelle liefert dazu `quality` (`hires`, `lossless`, `lossy`) an jedem Album.

- Progress in percent for every job under Verwaltung → Musik (looking for new
  music, missing covers, re-reading tags, artist pictures, sound analysis), with
  "x of y" and a remaining time once the speed is reliable. The pressed key of
  the tape machine stays down and shows the same number. The API reports it as
  `progress` in the enrichment and analysis status, and the scan progress has
  `totalFilesExpected`.

- **Der Player ist die Fernbedienung (`@sonora/{core,server,web}`)**: Unter „Gerät“ im Player wählst du einen Lautsprecher, und die Musik zieht samt Warteschlange an derselben Stelle um. Danach steuert der normale Player den Lautsprecher, in jeder Ansicht und auch in der kleinen Leiste. Die Lautstärke gleitet erst dann ein, auch am iPhone. „Dieses Gerät“ holt die Musik an derselben Stelle zurück.
  - Zufall, Wiederholen, Springen, Umsortieren und der Schlaf-Timer gelten am Lautsprecher. Der Schlaf-Timer läuft auf dem Server weiter, auch wenn das Handy schläft.
  - Steuert jemand anderes denselben Lautsprecher, folgt der Player. Nach dem Neuladen und nach einem Neustart des Servers geht es weiter.
  - Neue Schnittstellen: `GET` und `PUT /api/v1/upnp/renderers/{id}/queue`, dazu die Befehle `jump`, `mode`, `sleep` und `release`. Eine Warteschlange fasst 500 Titel.

- **Ausführlicher Rundgang (`@sonora/web`)**: Statt zehn sind es rund dreißig Schritte in sechs Kapiteln, vom Finden über Player und Klang bis zu Lautsprecher, Party, Radio, Wecker und Rückblick. Am Anfang kannst du direkt zu einem Kapitel springen.
  - Vieles probierst du sofort aus: in die Wellenform tippen, die Platte drehen, eine Filterwelt wechseln. Der Rundgang führt Plattenspieler und Unterwasser-Klang vor und stellt danach alles wieder zurück.

- **Musikordner als Umgebungsvariable (`@sonora/{core,server,web}`)**: `MUSIC_HOST_PATH` trägst du in Portainer unter „Environment variables“ ein oder in die `.env`. Die App zeigt bei der Einrichtung und unter `Verwaltung → Musik`, was eingetragen ist und ob dort Musik liegt.
  - Du wählst dein System (Linux, Synology, Unraid, TrueNAS, CasaOS, Windows) und siehst, wie der Pfad aussehen muss. Freigaben, abgekürzte und unvollständige Pfade erkennt die App und sagt, was zu tun ist.
  - `GET /api/v1/admin/fs/roots` liefert dazu `musicHostPath`.

### Changed

- **Herunterziehen zum Neuladen neu gestaltet (`@sonora/web`)**: Statt der kleinen Platte spannt der Finger fünf leuchtende Saiten zwischen Kopfleiste und Seite, genau dort, wo er zieht. Die Seite gibt mit. Losgelassen schwingen die Saiten physikalisch richtig aus, beim Laden spielen sie Akkorde, und am Ende läuft einmal Licht über die Seite. Die Farben kommen aus dem Hintergrund, bei „Bewegung reduzieren“ bleiben die Saiten ruhig. Das Neuladen ist jetzt von Haus aus an und heißt in den Einstellungen „Saiten ziehen“.
- **Klang wird neu gemessen (`@sonora/{scanner,db}`)**: Akustisch, Energie, Tanzbarkeit und Stimmung stammen jetzt aus einem kleinen Modell, geeicht an rund 7.900 frei lizenzierten Titeln. Bisher galt Metal als fast so akustisch wie Folk. Gemessen wird um die Mitte des Titels statt am Anfang, und die Wellenform zeigt den ganzen Titel. Nach dem Update misst Sonora die Mediathek einmal im Hintergrund nach; bis dahin richten sich KI-Playlists nach Genre und Künstler. Details: `docs/architecture/sound-model.md`.
- **KI-Playlist: neue Bühne beim Erstellen (`@sonora/{core,server,web}`)**: Auf der Seite „Beschreiben“ hat die KI jetzt ein Gesicht, das magische Auge. Es antwortet beim Tippen, erkennt Künstler aus der Mediathek und liest danach den Wunsch Wort für Wort mit. Die Cover kreisen dabei als Ring um das Auge. Sobald der Name der Playlist feststeht, erscheint er zusammen mit den Titeln der engeren Wahl, noch bevor die Reihenfolge fertig ist. Zum Schluss fächern sich die Cover auf.
- **Stand des KI-Wunsches (`@sonora/{core,server}`)**: `GET /api/v1/ai-playlists/status` liefert mit `wish`, was die KI gerade mit dem eigenen Wunsch macht (`waking`, `reading` oder `choosing`), dazu Name, Zahl der Titel und Cover der engeren Wahl.
- **Fest-Playlists reichen für einen Abend (`@sonora/{core,db,server,web}`)**: Bis zu 120 Titel, und auf Knopfdruck neu gemischt.
  - Drin ist alles, was vom Fest handelt; die Wortlisten kennen jetzt deutlich mehr Lieder. Dazu kommt Musik, die passend klingt: Gemütliches zu Weihnachten, Tanzbares zu Silvester, Geburtstag und Karneval, Zärtliches zum Valentinstag, Düsteres zu Halloween.
  - „Neu mischen“ bringt zuerst die Titel, die in den letzten Mischungen fehlten. Das Cover wird dabei durchgeschüttelt wie eine Schneekugel.
  - Wer nur Weihnachtslieder will, wählt „Nur Weihnachtslieder“. Die Seite sagt, woraus die Mischung besteht und bis wann sie läuft.
  - Dasselbe Lied kommt nur einmal vor, auch wenn es auf mehreren Samplern liegt. Künstler sind über den Abend verteilt, Hörspiele bleiben draußen.
  - `GET /api/v1/occasions/{id}` kennt dafür `mix` und `only=matches`, die Antwort nennt `matchCount`.
- **KI-Playlists mit Gemma 4 E2B (`@sonora/{core,db,server,web}`)**: Das neue Standardmodell von Google versteht Wünsche deutlich besser als das bisherige und läuft ohne Grafikkarte.
  - Ein Wunsch dauert auf vier CPU-Kernen etwa 11 bis 18 Sekunden. Sonora fragt nur noch das Nötige: passende Genres, Stimmung und was sonst im Wunsch steht. Künstlernamen und Lieblingslieder erkennt es selbst.
  - „Aber keine Klassik“ wird verstanden: Ausgeschlossene Genres kommen nicht vor.
  - Fehlt das Modell, lädt Sonora es selbst über Ollama. „Beschreiben“ zeigt den Fortschritt und sagt in klaren Worten, wenn etwas hakt. Der Dienst `ollama-pull` im Stack entfällt.
  - Das Modell erfährt nur noch Genres, keine Künstler, Alben oder Titel.
  - Bestehende Stacks wechseln von allein, auch wenn dort noch `qwen2.5:1.5b` als Umgebungsvariable steht. Ein in den Einstellungen eingetragenes Modell bleibt.
- **Neue Meldungen (`@sonora/web`)**: Eine kleine Platte fällt von oben herein, rollt zur Seite und zieht dabei den Text auf. Bei Favoriten, Playlist und Warteschlange trägt sie das Cover und ein passendes Zeichen.
  - Gleiches ersetzt sich, statt sich zu stapeln: Herz an, Herz aus bleibt eine Meldung. Nach oben wischen schließt sie, lange Texte bleiben länger stehen.
- IDs embedded in the files are now used directly: MusicBrainz release, release
  group, recording, artist and album artist IDs, plus barcode and ISRC. A
  missing cover, year or genre is looked up with them first and by name only
  when there is none or it leads nowhere.
- Filter, Equalizer, Tempo und Übergänge rechnet das eigene Gerät. Solange ein Lautsprecher verbunden ist, sind sie ausgeblendet.
- Bei laufender Musik braucht die Oberfläche deutlich weniger Rechenleistung: Der Audio-Puls geht nur noch an die Teile, die sich im Takt bewegen, statt mit jedem Bild die ganze Seite neu berechnen zu lassen.

### Fixed

- **Nachmessen nach einem Update (`@sonora/{db,scanner}`)**: Titel mit einer älteren Klangmessung zählen jetzt als offen. Sonora beginnt damit beim Start von selbst, und die Verwaltung zeigt den Fortschritt. Bisher passierte das erst, wenn neue Musik dazukam.
- **KI-Playlists mit Titeln, die nicht passen (`@sonora/{core,db,server,web}`)**: Zu „Etwas Warmes und Akustisches“ kam auch Metal. Jetzt geht Passung vor Abwechslung: Titel, die weit neben dem Wunsch klingen, bleiben draußen, bei ruhigen Wünschen auch Künstler mit lauten Genres. Die KI sortiert nicht mehr um, sondern streicht, was nicht passt. Lieber ist die Playlist kürzer als beliebig.
- **KI-Playlists spielten ganze Alben am Stück (`@sonora/{core,db,server}`)**: Bei gleich guten Treffern gewann immer das zuletzt hinzugefügte Album. Jetzt wechseln sich Künstler und Alben ab, auch wenn im Wunsch Künstler beim Namen stehen. Genannte Künstler füllen etwa 60 % der Playlist, bei „nur …“ alles. Dasselbe Lied kommt nur einmal vor, und derselbe Wunsch ergibt jedes Mal eine neue Mischung.
- **KI-Playlists hörten bei 80 Titeln auf (`@sonora/server`)**: Die gewünschte Länge gilt jetzt immer, bis 120 Titel.
- **Erster Wunsch nach einer Pause lief in die Wartezeit (`@sonora/server`)**: Von langsamen Platten braucht das Modell Minuten in den Arbeitsspeicher. Es lädt jetzt schon beim Öffnen von „Beschreiben“, und die Wartezeit beginnt erst danach.
- **KI-Schalter zeigte „aus“, obwohl die KI lief (`@sonora/web`)**: Die Verwaltung zeigt jetzt, was wirklich gilt, auch wenn es aus den Umgebungsvariablen kommt.
- **KI-Playlists blieben hängen (`@sonora/server`)**: Das kleine Modell schrieb manchmal endlos weiter, bis die Zeit ablief. Jede Antwort hat jetzt eine Obergrenze.
- **Alben fallen nicht mehr auseinander (`@sonora/{db,scanner}`)**: Trugen die Titel eines Albums verschiedene MusicBrainz-Kennungen oder Gastkünstler, entstanden mehrere gleiche Alben. Sonora führt sie jetzt zusammen, auch in bestehenden Mediatheken beim nächsten Start. Favoriten und Sammlungen ziehen mit um. Zwei vollständige Ausgaben, etwa Original und Neuauflage, bleiben getrennt.
- **Sampler werden erkannt (`@sonora/{db,scanner}`)**: Ein Ordner mit einem Albumnamen und vielen Künstlern wird ein Sampler statt vieler Alben mit je einem Titel. „Verschiedene Interpreten“, „V.A.“ und ähnliche Schreibweisen gelten als dasselbe.
- **Leere Seite beim schnellen Blättern (`@sonora/web`)**: Fiel ein Wechsel genau auf das Ende des vorherigen, blieb die neue Ansicht unsichtbar, bis man noch einmal wechselte.
- **Kein Ton auf dem iPhone (`@sonora/web`)**: Nach dem ersten Filter, auch dem aus dem Rundgang, lief die Musik für immer durch den Klang-Teil des Browsers. Verstummte der, blieb alles stumm, während das Lied weiterlief.
  - Ohne Filter läuft die Musik jetzt wieder direkt. Verstummt der Klang-Teil bei einem Filter, setzt der Player ihn neu auf.
  - Eine anderswo gespeicherte Lautstärke oder Stummschaltung gilt auf dem iPhone nicht mehr, dort zählen die Tasten am Gerät.
  - Sperrbildschirm und Dynamic Island zeigen „vorheriger“ und „nächster Titel“ statt „10 Sekunden“.
- **Wiedergabe bleibt beim Titelwechsel nicht mehr hängen (`@sonora/{server,web}`)**:
  - In AAC umgewandelte Titel (auf dem iPhone etwa OGG und Opus) beginnen sofort. Bisher kam der erste Ton erst, wenn das ganze Lied fertig umgewandelt war.
  - Wer pausiert oder langsam lädt, blockiert das Umwandeln nicht mehr für alle anderen. Bisher genügten zwei solche Hörer, und der nächste Titel bekam nie eine Antwort.
  - Kommt vom Server nichts mehr, lädt der Player den Titel von selbst an derselben Stelle neu. Ist er auf dem Gerät gesichert, spielt er von dort. Nach einem Fehler hilft auch wieder ein Tipp auf Play.
  - Musik läuft online am Service Worker vorbei direkt zum Browser.
- Several MusicBrainz artist IDs in one tag are assigned to the right artists
  instead of being stored as one broken ID, IDs written as web addresses are
  understood, and MP3 tags from other programs (`MUSICBRAINZ_ALBUMID`) are
  recognised. Broken IDs from earlier are cleared once; "Angaben neu lesen"
  fills in the real ones.
- The sound analysis no longer gets stuck on a track whose file cannot be
  opened; it is marked as failed and the rest carries on.
- "Fehlende Cover holen" says when it only looks in the music folders because
  the online search is switched off.
- Reihen wie „Vergessene Schätze“ ziehst du mit gedrückter Maustaste zur Seite. Cover lassen sich nicht mehr als Bild wegziehen.
- Titel wischst du auch mit der Maus: gedrückt halten und nach links oder rechts ziehen.
- Beim Wischen über die untere Leiste steht „Nächster Titel“ allein in der Mitte statt zwischen den Symbolen, und der Player öffnet sich beim Loslassen nicht mehr.
- Hinter dem großen Player lässt sich die Seite nicht mehr scrollen.
- Im Klang-Labor bleiben alle Knöpfe beim Wechsel zwischen den Filtern an ihrem Platz, und die Farbe wandert nicht mehr über den ganzen Bildschirm.
- **Songtexte laufen von selbst mit (`@sonora/{core,db,scanner,server,web}`)**: Steckt im Titel nur Text ohne Zeitangaben, erscheint er sofort, und die App sucht dazu von allein die mitlaufende Fassung. Bisher ging das nur über „Songtext neu suchen“. Findet sich nichts, fragt der Server erst nach 30 Tagen wieder.
- Beim Wechsel zwischen Bereichen konnte in seltenen Fällen die alte Seite stehen bleiben. Der Wechsel hängt nicht mehr vom Ende der Animation ab.

### Removed

- Die eigene Seite „Fernbedienung“. Suche, Hinzufügen per Adresse und das Aussehen der Geräte stehen jetzt im Blatt „Wo spielt die Musik?“.

---

## [1.0.0] - 2026-12-23

### Security

- `@fastify/static` 11 schließt vier mittlere Meldungen in `glob` und `minimatch` (`pnpm audit --prod` ist leer).
- **Party-Gäste sehen nur noch, was sie brauchen (`@sonora/server`)**: Die Gast-Schnittstelle schickt pro Titel nur Name, Interpret, Album, Länge und ob es ein Cover gibt. Dateipfade, Prüfsummen, Roh-Tags, Mitglieder und Wünsche anderer Gäste verlassen den Server nicht mehr.
- Gäste können nur in den Bibliotheken suchen und wünschen, auf die der Gastgeber selbst Zugriff hat. Das gilt auch für Cover.
- Interne Serverfehler zeigen keine Pfade, SQL-Texte oder ffmpeg-Ausgaben mehr. Einzelheiten stehen nur noch im Protokoll.

### Fixed

- Kurze Hinweise am oberen Rand hatten keinen Hintergrund und waren über Bildern schlecht zu lesen.
- Die farbige Aura lag auf allen normalen Seiten hinter dem Seitenhintergrund und war nur im großen Player zu sehen.
- Die `docker-compose.yml` enthielt einen fest eingetragenen Musikpfad, der `MUSIC_HOST_PATH` überschrieb. Wer sich darauf verlassen hat, trägt den Pfad jetzt in die `.env` ein.
- **Volle Partys hinter einer Adresse (`@sonora/server`)**: Gäste im selben WLAN teilen sich oft eine Internetadresse und bremsten sich gegenseitig aus. Die Grenzen gelten jetzt zusätzlich je Gast und lassen ein volles Haus zu.
- **Klangfilter (`@sonora/web`, `@sonora/core`)**: Umschalten und Ziehen an den Reglern knackt nicht mehr. Lo-Fi und Radio waren 8 bis 10 dB lauter als das Original und sind jetzt angeglichen. Hallregler bringen die App nicht mehr zum Ruckeln, und das Plattenknistern verstummt in der Pause. Der Bitcrusher von Lo-Fi wurde von der eigenen Sicherheitsregel (CSP) blockiert und läuft jetzt.
- **KI-Playlists (`docker-compose.yml`, `@sonora/web`)**: Ollama gehört fest zum Stack und lädt sein Modell selbst, ein Extra-Profil ist nicht mehr nötig. Die Wartezeit im Stack beträgt 120 Sekunden, und die App nennt den wirklichen Grund, wenn etwas nicht klappt.
- **Party mit gelöschten Titeln**: Verschwand ein Titel aus der Mediathek, der in der Party-Schlange stand, galt danach der falsche als laufend und „Entfernen“ traf den Nachbarn. War es der laufende Titel, blieb die Party stehen. Jetzt rückt die Schlange auf und der nächste übernimmt (`@sonora/db`, `@sonora/server`).
- **Der Server löscht nichts mehr im Musikordner (`@sonora/server`)**: Der alte Aufräumschritt, der beim Start einen Ordner `demo-studio-library` entfernt hat, ist weg.
- **Fehlermeldungen auf Deutsch (`@sonora/core`, `@sonora/db`, `@sonora/server`)**: Meldungen, die in der App ankommen, sind verständliche deutsche Sätze, auch bei falschen Eingaben.
- Antwortet ein Radiosender, das Senderverzeichnis, die lokale KI oder ein Lautsprecher nicht, meldet der Server `502` (`UPSTREAM_ERROR`) statt fälschlich `400`. Kaputtes JSON ergibt `400` statt `500`.

- Die Statistik zeigt bei langem Hörverlauf die letzten 24 Monate. Bisher blieben die ersten 24 stehen und neue Monate fehlten (`@sonora/db`).
- „Ähnliche Titel“, „Ähnliche Künstler“ und das Titel-Radio füllen sich bei Konten mit eingeschränkten Bibliotheken ganz. Bisher belegten gesperrte Titel Plätze und wurden danach gestrichen.

### Performance

- **Schnellerer Start (`@sonora/web`, `@sonora/server`)**: Die App steht beim Öffnen sofort da, auch wenn der Server träge oder nicht erreichbar ist, und bestätigt die Sitzung im Hintergrund. Der zuletzt gehörte Titel lädt erst beim Abspielen ganz. Programmdateien liegen fertig gepackt (Brotli und gzip) bereit und werden nach dem ersten Laden nicht mehr abgefragt.
- **Große Mediatheken (`@sonora/web`)**: Alben und Künstler zeichnen sich beim Scrollen stückweise statt alle auf einmal, und die erste Seite ist sofort sichtbar. Künstler und Sammlungen laden nicht mehr sämtliche Titel. Unter den Künstlern steht deshalb nur noch die Zahl der Alben.
- **Große Bibliotheken (`@sonora/db`, Migration 016)**: Neue Indizes und Abfragen, die den Hörverlauf zuerst je Titel zusammenfassen. Gemessen mit 30.000 Titeln und 60.000 Wiedergaben laden Statistik und Startseite etwa zweieinhalbmal so schnell. Die Künstlerseite schlägt gezielt nach, statt alle Alben zu durchlaufen.
- Der Server zählt beim Start und nach jedem Abgleich mit Änderungen seine Tabellen (`ANALYZE`), damit SQLite den passenden Index wählt. „Zuletzt hinzugefügt“ braucht dadurch bei 30.000 Titeln 1 statt rund 90 ms.
- Klangdaten für Empfehlungen bleiben im Speicher, statt bei jeder Anfrage neu gelesen zu werden.
- Kommt ein abgezogenes Laufwerk zurück, durchsucht der Abgleich nicht mehr für jeden Titel den ganzen Suchindex.

### Changed

- **Alle Menüs aus einem Guss (`@sonora/web`)**: Aktionsmenüs, Auswahllisten, Sicherheitsfragen, Befehlspalette, Tastenkürzel und das Fenster zum Signalweg liegen jetzt auf demselben Glas-Blatt. Es federt auf dem Handy von unten herein und lässt sich nach unten wegziehen. Die grauen Auswahllisten des Betriebssystems sind weg.
- **Studio-Oberfläche, Teil 1: Fundament und App-Rahmen (`@sonora/web`)**:
  - Neue Gestaltungsgrundlage „Studio“ (`packages/web/src/studio/`): tiefes Schwarz (`#0b0b0d`), Glasflächen, eine Akzentfarbe; Schriften Inter und Inter Tight lokal unter `packages/web/public/fonts` (OFL-1.1, keine externen Anfragen).
  - Bewegungssystem mit Federn und gemeinsamen Layout-IDs (`studio/motion.ts`); gerichtete Ansichtswechsel mit Unschärfe-Übergang, „Bewegung reduzieren“ wird respektiert.
  - Audio-Puls: Eine einzige Animationsschleife liest das Spektrum und verteilt Pegel, Bass und Schlag als CSS-Variablen (`--st-level`, `--st-bass`, `--st-beat`); ohne Spektrum (z. B. iOS im Hintergrund) atmet die Oberfläche ruhig weiter.
  - Filterwelten: Jedes der zwölf Klangprofile hat eine eigene Farbe, Aura und Reaktionsstärke (`studio/filter-worlds.ts`); die Hintergrund-Aura mischt Cover-Farben mit der aktiven Filterwelt.
  - Schwebendes Glas-Dock ersetzt Seitenleiste, mobile Tab-Leiste und Mini-Player: Jetzt hören, Mediathek, Suche, Mehr; Wischen nach oben öffnet den Player, seitlich wechselt den Titel.
  - Schlanke Kopfleiste (Zurück nur wenn möglich, Titel erscheint beim Scrollen, Einlese-Fortschrittsring am Abgleich-Knopf), wischbare Mediathek-Segmente mit gleitender Pille und ein „Mehr“-Blatt mit Radio, Party, Fernbedienung, Hörverlauf, Konto & Zugänge, Verwaltung, Befehlen, Tastenkürzeln, Darstellung, Akzentfarbe, Logo und Abmelden.
  - Entfällt: Tastenkürzel ⌘/Strg + B (es gibt keine Seitenleiste mehr).

- **Studio-Oberfläche, Teil 2: Player und Mediathek (`@sonora/web`)**:
  - Vollbildplayer neu: klappt aus dem Dock auf und wieder hinein, das Cover fliegt in beide Richtungen, schrumpft beim Pausieren und wandert auf dem Handy in die Kopfzeile, sobald Songtext, Klang oder „Als Nächstes“ offen ist; weichgezeichnetes Cover und Filterwelt färben den Hintergrund, die Wellenform schlägt am Abspielkopf mit. Der Chip zwischen den Zeiten zeigt Qualität, Ausgabegerät und Schlaf-Timer und öffnet den Signalweg.
  - Das Dock zeigt auf breiten Bildschirmen einen Lautstärkeregler (auch für Radio). Der alte `MiniPlayer` ist entfernt.
  - „Als Nächstes“: Titel lassen sich am Griff ziehen (Tastatur: Pfeiltasten, Entf), Wischen nach links entfernt; die bereits gespielten Titel stehen darunter. Songtext: die aktive Zeile leuchtet mit der Musik, Timing und Neusuche liegen hinter einem Knopf.
  - Startseite, Alben, Künstler, Titel und Suche neu: großer Aufmacher, Regale bis an den Bildschirmrand, Farbfelder für Stimmungen und Genres, Detailseiten in den Farben des Covers mit mitscrollendem Cover, Cover-Flug auch zur Künstlerseite. Suche, Sortierung und Filter liegen in einer gemeinsamen Zeile (`CatalogToolbar`), alle Filter klappen auf Wunsch auf.
  - Gemeinsame Bausteine (Knöpfe, Eingabefelder, Karten, Pillen, Titel) in allen Ansichten auf Studio umgestellt; heller Modus überarbeitet.

- **Studio-Oberfläche, Teil 3: Klang-Labor (`@sonora/web`)**:
  - Der Tab „Klang“ ist neu: Das Cover wird zum Bedienfeld, ein ziehbarer Klangpunkt steuert zwei Filterwerte zugleich (auch per Tastatur). Darunter liegen ein Hauptregler, die Filterleiste sowie „Feinschliff“, „Equalizer“ und „Eigene“. „Original“ vergleicht mit dem unbearbeiteten Klang.
  - Zwölf Filterwelten: Jeder Filter verändert Cover, Player-Hintergrund, Wellenform und das Cover im Dock auf eigene Weise, gesteuert von den echten Filterwerten. Beim Wechsel läuft eine Farbwelle durch die App.
  - Karaoke zeigt den mitlaufenden Songtext auf dem Cover und lädt ihn bei Bedarf selbst.
  - Einheitliche Filternamen in der ganzen App, verständliche deutsche Reglernamen und Zahlen mit Komma.
  - Behoben: Kleine Frequenzen wurden als „0 Hz“ angezeigt; der Karaoke-Bassschutz ließ sich über seinen gültigen Bereich hinausziehen.
  - Die zehn einzelnen Bandregler entfallen, die ziehbaren Punkte der Equalizer-Kurve übernehmen dieselbe Aufgabe.

- **Studio-Oberfläche, Teil 4: Playlists (`@sonora/web`)**:
  - Die Reiter für eigene und automatische Playlists, Mix und KI sind zu einer Übersicht mit eigenen Unterseiten geworden (`#/playlists/…`, Zurück im Browser funktioniert). „Neu“ bietet sechs Wege: leer, Mix, Klangreise, nach Regeln, beschreiben, importieren.
  - Übersicht: Coverregal zum Durchschieben, dessen Licht den Farben der mittleren Playlist folgt.
  - Playlist-Seite: Collage aus vier Covern, die im Bass auseinanderatmet, das laufende Album leuchtet; „Zufall“ lässt die Bilder rotieren. Neuer Bearbeiten-Modus mit Ziehen, Pfeiltasten und Entfernen, der sofort sichert. Der Energieverlauf erscheint nur, wenn die Titel ausgewertet sind.
  - Mix: Gewählte Cover kreisen um eine Platte, Funken stehen für Entdeckungen, beim Erstellen stürzt alles in die Mitte.
  - Klangreise: Das Licht des Starttitels geht in das des Ziels über, die Stationen liegen als antippbare Cover auf dem Weg.
  - Regeln: Eine Coverwand zeigt live, welche Titel passen; Regeln sind in Alltagssprache formuliert.
  - Beschreiben: Farbe und Tempo des Lichts folgen den Stimmungswörtern im Textfeld.
  - „Bewegung reduzieren“ hält alle Bühnen an.

- **Studio-Oberfläche, Teil 5: Favoriten und Hörverlauf (`@sonora/web`)**:
  - Favoriten: Die Cover fliegen zu einem Herz zusammen, das von innen nach außen schlägt und im Bass kräftiger wird. Alben und Künstler lassen sich dort auch wieder abwählen, ab sieben Titeln gibt es eine Suche.
  - Hörverlauf „Zuletzt“: eine Zeitmaschine aus gestaffelten Covern. Ziehen, Regler oder Pfeiltasten führen in die Vergangenheit, Antippen spielt ab. Darunter steht der Verlauf nach Tagen sortiert (100 statt 50 Einträge).
  - „Rückblick“ ersetzt die Statistik: 24-Stunden-Uhr mit antippbaren Stunden, Ranglisten, deren Zeilen sich beim Wechsel des Zeitraums überholen, Monatssäulen und das Jahr als Geschichte in Vollbild. Bei „Bewegung reduzieren“ läuft sie nicht von selbst weiter.
  - ListenBrainz ist ein eigener Bereich mit verständlichen Texten.

- **Studio-Oberfläche, Teil 6: Sammlungen, Ordner und Radio (`@sonora/web`)**:
  - Sammlungen: Jede ist ein Fächer aus ihren eigenen Covern, der im Bild aufgeht und mit der Musik schwingt. Neuer Bearbeiten-Modus mit Ziehen und Pfeiltasten; Detailseiten haben eine Adresse (`#/collections/…`), die Startseite führt direkt dorthin.
  - Ordner: Öffnen taucht vom angetippten Ordner aus in die Tiefe, die Ebenen darüber bleiben als Karteikarten stehen. Cover schauen aus den Ordnern heraus; jeder Ordner hat eine Adresse (`#/folders/…`).
  - Radio: Empfänger mit ziehbarer Senderskala. Zwischen den Sendern rauscht die Signallinie, auf dem Sender wird sie klar, das Licht wechselt je Sender. Läuft das Radio, schaltet die Skala um. Favoriten stehen vorn.
  - Behoben: Der Web-Client erwartete beim Hinzufügen und Entfernen von Sammlungseinträgen eine andere Antwort, als der Server liefert.

- **Studio-Oberfläche, Teil 7: Party und Fernbedienung (`@sonora/web`)**:
  - Party: Eine Lichtwand zeigt das laufende Cover als Lichtpunkte und baut sich zum QR-Code um. Kommt ein Wunsch, fliegt sein Cover von der Person zur Wand und schickt eine Welle hindurch. Jede Person behält überall ihre Farbe.
  - Die Party läuft weiter, wenn man die Seite verlässt; Dock, Player und Sperrbildschirm steuern dann die Party. Nach dem Neuladen steigt man mit „Mitspielen“ wieder ein.
  - Gästeansicht, Regeln, Gästeliste und Großbild für Fernseher neu gestaltet.
  - Fernbedienung: Das gewählte Gerät steht als bewegtes Objekt in seinem Raum, die Lautstärke ist ein Ring darum (ziehen oder Pfeiltasten). Sieben gezeichnete Geräte ersetzen die sieben Bedienfelder, das Aussehen wird je Gerät gemerkt. Radiosender starten direkt auf dem Lautsprecher.
  - Neues Blatt „Auf Lautsprecher spielen“: Antippen genügt. Aus dem Player geht jetzt die ganze restliche Warteschlange mit.
  - Behoben: Lautstärkeänderungen sprangen kurz auf den alten Wert zurück, und beim Drehen über die Lücke sprang die Lautstärke von leise auf voll.
  - Entfallen: die doppelten Player-Regler in der Party (±10 Sekunden, Lautstärke, Klangprofile) und das „Lokale Studio-Direktpult“; dafür gibt es Player und Klang-Labor.

- **Party-Code im Cover (`@sonora/web`)**: Der QR-Code trägt jetzt das Cover des laufenden Titels. Jedes Feld ist ein Lichtpunkt in der Farbe des Bildes, beim Titelwechsel blendet das Cover um und der Code bleibt dabei lesbar. Dafür nutzt er mehr Fehlerkorrektur (bis zu 25 % statt 7 %).

- **Studio-Oberfläche, Teil 11: Anmeldung und Ersteinrichtung (`@sonora/web`, `@sonora/server`)**:
  - Sechs Saiten laufen durch das Bild. Sie schwingen beim Tippen und unter dem Mauszeiger, schnarren bei einem falschen Passwort und klingen als Akkord, wenn sich die App öffnet.
  - Bei der Einrichtung steht jede Saite für einen Schritt und leuchtet, sobald er erreicht ist.
  - Der Party-Code hat acht Kacheln, in die sich auch ein kopierter Code einfügen lässt. Ist die Feststelltaste an, sagt es das Passwortfeld.
  - „Passwort vorschlagen“ erzeugt jetzt wirklich zufällige Passwörter. Bisher gab es nur rund 324.000 mögliche.
  - Gefundene Musikordner heißen wie ihr Ordner statt „Haupt-Medienpfad (MEDIA_ROOT)“ oder „Mount (/mnt/…)“. Lange Pfade werden auf dem Handy nicht mehr abgeschnitten.
  - Behoben: Eine späte Antwort der Anmeldung erschien unter dem falschen Reiter.

- **Studio-Oberfläche, Teil 10: Player-Ansichten (`@sonora/web`)**:
  - Kugel, Receiver, Tischradio, Plattenspieler und Spektrum sind neu gezeichnet, reagieren auf Bass und Schlag und nehmen die Farbe der aktiven Filterwelt an.
  - Plattenspieler: Die Nadel sitzt in der Rille, die gerade läuft. Mit dem Finger auf der Platte lässt sich der Titel vor- und zurückdrehen. „Slowed“ und „Nightcore“ ändern auch die Drehzahl.
  - Spektrum: ein Klanggebirge, das in die Ferne zieht. Receiver: echter Drehknopf und zwei Zeiger für Bass und Pegel. Tischradio: Skala mit Zeiger zum Spulen.
  - Auf den Geräten wechselt ein Wisch über das Cover den Titel.
  - Wo iOS die Lautstärke nicht freigibt, steuern die großen Regler jetzt die Stelle im Titel, statt wirkungslos zu sein.

- **Studio-Oberfläche, Teil 9: Verwaltung (`@sonora/web`)**:
  - Der Server ist eine Bandmaschine: Das Band wandert mit dem echten Fortschritt beim Einlesen, Ergänzen und Auswerten von einer Spule zur anderen, ein Zählwerk zeigt die Titelzahl.
  - Personen hängen als Pässe an der Garderobe, Einladungen sind Abreißkarten, das Protokoll läuft als Papierstreifen in ganzen Sätzen aus dem Gerät.
  - Schalter sichern sofort. Format und Bitrate werden gemeinsam gewählt und können sich nicht mehr widersprechen.
  - Neu: Protokoll nach Themen filtern und durchsuchen, Mediatheken umbenennen und ausblenden an einer Stelle.
  - Leere System-Laufwerke werden nicht mehr als Musikordner vorgeschlagen; über „Anderen Ordner verbinden“ bleiben sie erreichbar.
  - Behoben: Die Bereichsleiste scrollte beim Wechsel nicht zum gewählten Bereich.

- **Studio-Oberfläche, Teil 8: Konto (`@sonora/web`)**:
  - Das Konto ist ein Backstage-Pass, der am Band hängt, sich anstoßen lässt und auspendelt. Farbe und Logo wechseln daran live.
  - Wischgesten lassen sich an einer Probezeile ausprobieren; die Auswahl darunter zeigt sofort, was sich ändert.
  - Der Stil des Players wird an gezeichneten Geräten gewählt. „Nach dem Lautsprecher richten“ ersetzt die bisherige Kombination aus „Automatisch“ und einem zweiten Schalter.
  - Andere Apps: Anleitung je App mit Adresse, Benutzername und dem passenden Passwort. Schlüssel sind einzeln gezeichnet, neue Geheimnisse werden direkt am Eintrag aufgedeckt.
  - Behoben: Getönte Flächen blieben orange, wenn eine andere Akzentfarbe gewählt war; Bestätigungsdialoge hatten eckige Kanten.

- **Aussehen des Players (`@sonora/web`)**:
  - Der Knopf oben rechts im Player öffnet eine Auswahl mit Cover, Plattenspieler, Spektrum, Kugel, Receiver und Tischradio.
  - Behoben: War ein Geräte-Stil aktiv, fehlte dieser Knopf, und der Stil ließ sich im Player nicht mehr wechseln.
  - Behoben: Beim Abspielen auf einem Lautsprecher blieb das Cover leer, wenn die Heimnetz-Adresse des Servers im Browser nicht erreichbar war.
  - Kugel und Receiver nutzen den Platz auf hohen Bildschirmen besser.

- **Ordner-API (`@sonora/core`, `@sonora/db`)**: `GET /api/v1/folders` liefert je Unterordner bis zu drei `coverIds`.

- **Neues Design System v3 „Plattenladen“ und überarbeiteter App-Rahmen (`@sonora/web`)**:
  - Flache, warme Neutraltöne (`#0e0e0d` / `#f7f6f3`) mit einer einzigen Akzentfarbe (Orange, wählbar aus sechs festen Tönen) ersetzen das bisherige Glas-Design; entfernt wurden Frosted Glass, Farbkugeln, Neigungs-/Glanzkarten, gestaffelte Einblendungen, scroll-gesteuerte Effekte, Eyebrow-Kicker und die cover-abhängige Akzentfarbe.
  - Gemeinsame Maße (`--sn-sidebar-w`, `--sn-topbar-h`, `--sn-tabbar-h`, `--sn-mini-h`, `--sn-player-h`) für alle festen Leisten: Der mobile Mini-Player überdeckt die Tab-Leiste nicht mehr, die Desktop-Player-Leiste verdeckt keinen Inhalt mehr.
  - Neue Seitenleiste (Suchfeld-Schaltfläche, Gruppen Mediathek/Mehr), ruhige obere Leiste mit Profilmenü (Akzentfarbe, Logo, Tastenkürzel), mobile Tab-Leiste mit fünf festen Tabs und „Mehr“-Menü, schlichter Mini-Player mit Ruhezustand „Nichts in Wiedergabe“.
  - Ersatz-Cover ohne Bild zeigen ein gedecktes Farbfeld mit Initialen statt zufälliger Formen und doppeltem Titeltext.
  - Drei wählbare Logo-Varianten (Rille, Welle, Pegel) als eingebettetes SVG, umschaltbar im Profilmenü und unter „Konto & Zugänge“; die Wahl setzt auch das Favicon. PWA-Icons, Apple-Touch-Icon, Favicon und `sonora-logo.png` ersetzen das alte Server-Rack-Logo; `theme-color` und Manifest-Farben folgen dem neuen Hintergrund.
  - Ansichten entschlackt: ruhige Empfehlungskarte statt Vollbild-Hero auf der Startseite, Album-Detail mit Abspielen/Zufall/Favorit und einem „…“-Menü statt neun Buttons, kompakte Such-/Sortierleisten ohne doppelte Labels, Vollbild-Player mit ruhigem Cover-Farbschleier statt pulsierender Farbkugeln, Einrichtung/Anmeldung ohne Glas und Werbetexte; Versal-Sperrschrift, Unschärfe-Overlays und die ungenutzte Cover-Tönung (`tint`, `artworkTint`) entfernt.
  - Fernbedienungs- und Vollbild-Stile markenneutral: `Kugel`, `Tischradio`, `Receiver`, `Streamer`, `Graphit`, `Stein` statt Herstellernamen; Herstellerschriftzüge, Marken-Taglines und erfundene Marken-Vorschaugeräte entfernt, gespeicherte alte Stil-IDs (`devialet`, `yamaha`, `teufel`) werden automatisch migriert. Die interne Geräteerkennung und die API-Profil-IDs bleiben unverändert.
  - Bereichsnamen vereinheitlicht („Party“, „Fernbedienung“, „Konto & Zugänge“, „Verwaltung“); `design.md` und `docs/architecture/design-system.md` ohne Bezug auf fremde Marken neu geschrieben.

- **Eigenes Bewegungssystem für die ganze App (`@sonora/web`)**:
  - Gespiegelte Kurven und Dauern in CSS (`--sn-ease-glide`, `--sn-ease-spring` als `linear()`-Feder, `--sn-duration-slow`) und TypeScript (`MOTION`); nur `transform`/`opacity`, `MotionConfig reducedMotion="user"` respektiert „Bewegung reduzieren“ global.
  - Mobile Tab-Leiste wieder animiert: gleitende, beim Start gestreckte Linse, Symbol-Hüpfer und ein aus der Leiste aufklappendes „Mehr“-Fach mit gestaffelten Einträgen.
  - Gleitende Markierung in der Seitenleiste und gleitender Unterstrich in allen `Tabs`.
  - Gerichtete Seitenwechsel (Detail öffnen von rechts, zurück nach rechts hinaus) und ein Cover-Flug (FLIP) vom Albumraster bzw. Mini-Player zum großen Cover; im Vollbildplayer gleiten die Bedienelemente hinterher.
  - Karten und Listenzeilen erscheinen beim Laden gestaffelt (nur erster Bildschirm), Play/Pause-Morph, nachfederndes Herz, Druckgefühl auf Icon-Buttons, Chips und Covern, federnde Dialoge/Menüs, Toasts von oben, Bottom-Sheet von unten.

- **Klang & EQ neu gestaltet (`@sonora/web`)**:
  - Neue Klangbühne (`EqCurveStage`) oben im Tab: Live-Spektrum der laufenden Musik, darüber die Gesamtkurve aus Klangprofil und 10-Band-EQ, die bei jedem Wechsel federnd in die neue Form gleitet, mit zehn ziehbaren (und per Tastatur bedienbaren) EQ-Punkten.
  - Klangprofile als kompakte Kacheln mit Mini-Kurve und vollem Kurznamen („Slowed + Hall“, „Original“) statt abgeschnittener Titel, Etiketten und Kategorie-Filter; gleitende Auswahlmarkierung, weich umblendende Beschreibung, „Stärke“ nur bei aktivem Effekt.
  - Ruhigerer Kopf (A/B, Zurücksetzen), Studio-EQ klappt animiert auf; das doppelte Spektrum im Studio-Bereich entfällt.

### Removed

- Reste der alten Oberfläche: rund 330 Zeilen CSS für Seitenleiste, Tab-Leiste und alten Mini-Player, ungenutzte Bausteine und die wirkungslose Einstellung für die eingeklappte Seitenleiste (`@sonora/web`).
- **Veraltete interaktive Demo (`docs/demo/index.html`)**: zeigte noch die alte Oberfläche samt Herstellerdesigns; README-Screenshots wurden mit der neuen Oberfläche neu aufgenommen.

### Added

- **Rundgang (`@sonora/web`)**: Beim ersten Start führt Sonora einmal durch die echte App: Startseite, Mediathek, Suche, Player, Songtext, Klang-Labor und alles unter „Mehr“. Er lässt sich jederzeit beenden und unter `Mehr → Rundgang durch die App` wiederholen.
- **Herzschlag im Takt (`@sonora/web`)**: Das Herz eines Favoriten schlägt im Tempo des laufenden Titels. Aura, Cover und Leiste folgen dem gemessenen Takt jetzt auch ohne Filter.
- **Auslaufrille**: Ist die Warteschlange zu Ende, läuft die Nadel auf dem Plattenspieler drei Umdrehungen leise knisternd aus und hebt dann ab.
- **Lebendiger Browser-Tab**: Solange Musik läuft, dreht sich im Tab eine kleine Platte mit dem Cover, daneben stehen Titel und Künstler.
- **Cover mit Tiefe**: Im großen Player kippt das Cover zum Mauszeiger oder mit dem Handy. iPhone und iPad fragen vorher nach dem Bewegungssensor.
- **Besondere Tage**: Schnee vom 24. bis 26. Dezember, Feuerwerk im Takt an Silvester ab 18 Uhr und an Neujahr. Beides lässt sich unter `Konto → Kleine Extras` ansehen und abschalten.
- **Nadel ziehen**: Auf Wunsch lädt ein Zug nach unten die Seite neu, indem er die Nadel auf eine kleine Platte legt. Von Haus aus ist das aus.
- **Verschlüsselt im Heimnetz (`@sonora/server`, `@sonora/web`)**: Sonora stellt sich auf Wunsch selbst ein Zertifikat aus und ist dann zusätzlich unter `https://<LAN-IP>:3443` erreichbar. Der Schalter samt Erklärung steht in der Einrichtung und unter `Verwaltung → Einstellungen`. Wer das Zertifikat auf dem Gerät installiert, sieht keine Browserwarnung. Es gilt nur für Adressen in Heimnetzen.
- **Musikordner finden (`@sonora/web`)**: Sieht Sonora keine Musik, schreibt die Einrichtung die passende Zeile für die Datei `.env` und den Befehl zum Neustart, beides zum Kopieren.
- **Fertiges Image (`docker-compose.yml`)**: Der Stack lädt das veröffentlichte Image, statt es zu bauen. `SONORA_VERSION` legt eine feste Version fest, `docker-compose.build.yml` baut weiterhin selbst.
- **Sonora in der Windows-App (`@sonora/server`, `@sonora/web`)**: `startSonora()` startet den ganzen Server aus einem anderen Programm heraus, `bin.ts` benutzt dieselbe Funktion. Die Windows-App bringt Sonora damit selbst mit. `utils/app-features.ts` sagt der Oberfläche, dass sie dort läuft; sie lässt dann nur Downloads, andere Konten und Zugänge für andere Geräte weg. `ffmpeg` öffnet unter Windows kein Fenster.
- **Playlists offline (`@sonora/web`)**: Im Menü einer Playlist sichert „Offline verfügbar machen“ alle Titel auf einmal, wie bisher schon bei Alben.
- **Musik-Wecker (`@sonora/server`, `@sonora/web`)**: Der Server weckt über einen Lautsprecher im Heimnetz, das Handy darf aus sein. Die Musik beginnt sehr leise und wird bis zum eingestellten Ziel lauter. Wer am Lautsprecher eingreift, beendet das. Schlummern dauert neun Minuten. Die Uhrzeit gilt in der Zeitzone, in der der Wecker gestellt wurde, auch nach der Zeitumstellung. Neue Migration `018_alarms.sql`.
- **Karaoke (`@sonora/web`)**: Im Songtext öffnet „Karaoke“ eine Bühne. Die Wörter füllen sich mit Licht, ein Lichtpunkt springt mit, vor dem Einsatz läuft ein Countdown. Das Publikum schaltet nach und nach seine Lichter ein. Die Stimme wird abgesenkt und ist per Regler wieder da; wie gut das klingt, hängt von der Aufnahme ab. Danach gilt wieder der vorherige Klang.
- **Party-Abstimmung (`@sonora/server`, `@sonora/web`)**: Gäste und Mitglieder stimmen ab, was als Nächstes läuft. Auf dem Großbild steigen die Covers auf Säulen aus Licht, jede Stimme in der Farbe der Person. Ein Wunsch bringt die eigene Stimme gleich mit. Dazu fliegen Emojis als Reaktionen über alle Bildschirme. Neue Partys starten mit Abstimmung, die alten Arten bleiben unter „Regeln“ wählbar.
- **Teilen-Karten (`@sonora/web`)**: Jedes Lied wird zu einer bewegten Karte im Hoch- oder Quadratformat: als Platte, als Klangblume aus dem Lautstärkeverlauf, als Cover in Wellen oder mit einer Songtextzeile, die mitleuchtet. Verschicken geht als Bild oder als 6-Sekunden-Video ohne Ton. Auch der Jahresrückblick hat eine Karte. Das Teilen-Menü des Geräts braucht HTTPS, sonst wird die Datei heruntergeladen.
- **Musik-Galaxie (`@sonora/web`, `@sonora/server`, `@sonora/db`)**: Die ganze Mediathek als Sternenhimmel. Jeder Titel ist ein Stern, links liegt Ruhiges, rechts Wildes, und was ähnlich klingt, liegt nah beieinander. Zoomen fliegt hinein, aus Sternen werden Cover. Eine gezogene Linie wird zum Sternbild, das sich abspielen und als Playlist sichern lässt. Dazu neu: `GET /api/v1/galaxy`.
- **Videos im README**: Ein Marketing-Video und ein Erklärvideo mit deutschen Untertiteln zeigen die App in Bewegung (`docs/videos`).
- **Titel und Künstler im Player führen zu Album und Künstler (`@sonora/web`)**: Im Vollbild-Player und in der Desktop-Player-Leiste öffnet ein Klick auf den Titel das Album und ein Klick auf den Künstler die Künstlerseite (mit Tastatur bedienbar, Unterstreichung bei Hover/Fokus). Der Vollbild-Player schließt sich dabei, „Zurück“ führt wieder zur vorherigen Seite. Auf dem Handy öffnet ein Tipp auf den Mini-Player weiterhin den Vollbild-Player; Titellisten bleiben unverändert.

- **KI-Playlists mit kleinem lokalem Modell (`@sonora/{core,db,server,web}`, Docker)**:
  - Optionaler Ollama-Dienst in `docker-compose.yml` (Profil `ai`: `docker compose --profile ai up -d`), nur auf `127.0.0.1:11434` freigegeben; `ollama-pull` lädt das Modell beim ersten Start einmalig herunter.
  - Neues Standardmodell `qwen2.5:1.5b` (~1 GB, läuft ohne GPU) statt `llama3.2`, Standard-Zeitlimit `60000` ms statt `15000` ms. Beide Werte stehen jetzt einmal in `@sonora/core` (`DEFAULT_AI_LLM_MODEL`, `DEFAULT_AI_LLM_TIMEOUT_MS`) und werden auch von der Admin-Maske genutzt. Wer `llama3.2` weiter nutzen will, setzt `AI_LLM_MODEL=llama3.2`.
  - Zwei Schritte statt einem: Das Modell übersetzt den Wunsch weiterhin in geprüfte Filter, die Datenbank baut daraus eine Vorauswahl von 20–80 Titeln, und das Modell wählt und ordnet daraus per Nummer die passendsten Titel. Es kann dabei keine Titel erfinden; liefert es keine brauchbare Auswahl, bleibt die Datenbank-Reihenfolge. `POST /api/v1/ai-playlists/generate` meldet das als `reranked`.
  - Das Modell bekommt ein festes JSON-Schema (`response_format: json_schema`, in Ollama erzwungen); Server ohne diese Funktion bekommen automatisch einfachen JSON-Modus. Eine ungültige Antwort wird einmal zur Korrektur zurückgegeben.
  - Kleine Modelle füllen gern alle Felder aus. Der Server behält deshalb nur, was der Wunsch hergibt: Künstler nur, wenn sie im Text stehen; Jahre, Sterne, Favoriten und Tonart nur bei passenden Wörtern; Genres werden auf die Schreibweise der Mediathek abgebildet („Electronik“ → „Electronic“). Liefert eine gewichtete Abfrage weniger als die Hälfte der gewünschten Titel, werden harte Filter schrittweise gelockert; die Antwort zeigt die tatsächlich genutzten Filter.
  - Während der Erstellung zeigt die App an, dass das Modell ohne Grafikkarte meist 10–30 Sekunden braucht (gemessen mit `qwen2.5:1.5b` auf 4 CPU-Kernen).
  - Verständliche deutsche Fehlermeldungen in der App (Modell nicht installiert inkl. `ollama pull`-Befehl, Ollama nicht erreichbar, Zeitüberschreitung, unbrauchbare Antwort).

- **DJ-Automix (`@sonora/{core,db,scanner,server,web}`)**:
  - Die Hintergrund-Analyse misst pro Titel zusätzlich Musikbeginn (Stille am Anfang), Outro-Beginn, Stille am Ende und das Beat-Raster am Anfang und Ende (`ffmpeg` dekodiert dafür auch die letzten 40 Sekunden). Migration `015_track_mix_points.sql`; bereits analysierte Titel werden einmal im Hintergrund nachgemessen, `GET /api/v1/tracks/{id}/features` misst fehlende Punkte sofort und liefert sie als `mix`.
  - Neuer Schalter „Automix“ im Wiedergabe-Menü: Übergänge starten im Outro und enden mit der Musik, Länge in ganzen Takten (3–12 s), Tempo wird bis ±6 % ohne Tonhöhenänderung angeglichen und danach langsam zurückgeführt, der neue Titel setzt auf dem Beat ein, ein Hochpass tauscht in der Mitte den Bass, Lautheitsunterschiede werden nur während der Überlagerung ausgeglichen.
  - Aufeinanderfolgende Titel eines Albums bleiben lückenlos; ohne Analyse gibt es einen einfachen 6-Sekunden-Übergang. Auf iPhone/iPad (PWA) und in Hintergrund-Tabs ist Automix wie die Überblendung nicht verfügbar.

- **UPnP-Fernbedienung spielt ganze Warteschlangen weiter (`@sonora/{core,server,web}`)**:
  - Sonora merkt sich pro Gerät die übertragene Warteschlange, fragt den Wiedergabestatus regelmäßig ab und startet den nächsten Titel selbst, sobald der aktuelle endet; Geräte mit `SetNextAVTransportURI` bekommen den jeweils nächsten Titel vorab (lückenlos). Bisher stoppte die Wiedergabe nach ein bis zwei Titeln.
  - „Nächster/Vorheriger Titel“ springt in Sonoras Warteschlange statt UPnP `Next`/`Previous` zu senden, die viele Geräte ignorieren; „Vorheriger Titel“ startet nach 5 Sekunden den aktuellen Titel neu.
  - Ein Stopp über die Fernbedienung oder am Gerät beendet das Weiterschalten; ein einzelner Titel, ein Radiosender oder eine fremde App auf dem Gerät ersetzt die Sonora-Warteschlange. `GET /api/v1/upnp/renderers/{id}/status` liefert dazu `queueIndex` und `queueLength`.
  - „Übertragen“ in der Fernbedienung und „Senden“ im Geräte-Drawer schicken den aktuellen Titel samt restlicher Warteschlange (bis 200 Titel); der getrennte Warteschlangen-Knopf entfällt.

- **iOS 26 Liquid Glass Ultra UI & Adaptive UPnP Hardware Fullscreen Profiles (`@sonora/web`, `@sonora/server`)**:
  - Upgraded the dark canvas to pure OLED `#000000`, added `16px` mobile input anti-zoom protection, custom dark-glass range sliders, authentic AirPlay Audio icon, floating Liquid Glass mobile 4-tab pill (`Start · Mediathek · Radio · Mehr`) with gliding spring lens, icon micro-hop, upward-morphing inline `Mehr` tray, and detached thumb-first Quick-Search pill.
  - Added cover-adaptive, BPM-pulsing 3-orb ambient mesh in `FullscreenPlayer`, centered tap-anywhere-to-dismiss Hi-Res `SignalPathPopover` (no `✕`), Apple Music top/bottom fade mask + blur-to-sharp active focus in `LyricsPanel`, and opt-in **Adaptive UPnP Hardware Fullscreen UIs** (`HardwareBrandPlayerStage`: Devialet Phantom II draggable 360° gold rotary volume ring with 0%/100% end-stops, Yamaha RX-V477 amber VFD + aluminum rotary dial, Teufel 3sixty perforated acoustic grille + draggable 16-segment vertical red LED volume pillar) using strictly real UPnP + Sonora controls.
  - Added `adaptiveDeviceUi` and customizable `swipeRightAction` / `swipeLeftAction` preferences in `prefs.ts` and `Konto & Einstellungen`.
  - Exposed auto-detected RFC-1918 LAN IPv4 `lanBaseUrl` on Jam/Party API responses so Party QR codes work for home Wi-Fi guests without Tailscale, and allowed direct RFC-1918 LAN HTTP requests strictly for Party guest routes (`/?party=`, `/api/v1/party/*`, static PWA assets) even when `FORCE_HTTPS=true`.
  - Added standalone interactive UI preview at `docs/demo/index.html` and linked it in `README.md`.
- **Catalog-Wide Audio Quality & Codec Filters (`@sonora/{core,db,server,web}`)**:
  - Added unified `AudioQualityFilterSchema` (`hires`, `lossless`, `lossy`) across `GET /api/v1/tracks`, `GET /api/v1/albums`, and `GET /api/v1/artists` with parameterized SQL filtering (`buildAudioQualitySqlClause`) and synced OpenAPI 3.1 + `docs/api/rest-v1.md`.
  - Exposed quick audio quality filter pills (`Alle Qualitäten`, `Hi-Res`, `Lossless`, `Komprimiert`) and indexed codec filters across **Alben**, **Künstler**, **Titel**, **Suche**, and the interactive demo (`docs/demo/index.html`).

### Fixed

- **Ersteinrichtung und Navigation (`@sonora/web`)**: Wird die Seite nach dem Anlegen des Administrator-Kontos neu geladen, geht die Einrichtung beim letzten Schritt weiter, statt auf einer leeren Startseite zu enden. „Zurück“ zum Konto-Schritt versucht nicht mehr, das Konto ein zweites Mal anzulegen. Die Ordnerliste ist auf dem Handy vollständig lesbar und zeigt Ordner mit Musik zuerst. Direkt geöffnete Album- und Künstlerseiten haben wieder einen Zurück-Knopf.
- **KI-Playlists sehen nur freigegebene Bibliotheken (`@sonora/{db,server}`)**: Das an das Modell gesendete Bibliotheksprofil (Genres, Künstler, Alben, Titel, Zähler) enthielt bisher auch Bibliotheken, auf die der Nutzer keinen Zugriff hat. Es ist jetzt wie die Ergebnisse auf die freigegebenen Bibliotheken beschränkt; Künstler werden nach Titelanzahl statt alphabetisch ausgewählt, damit große Sammlungen nicht bei „A“ abgeschnitten werden.

- **UPnP-Lautstärke per Tastatur (`@sonora/web`)**: Pfeiltasten am Lautstärkeregler der Fernbedienung gingen nach dem ersten Schritt verloren, weil der Regler während jedes Befehls gesperrt war. Lautstärke sperrt die Bedienung nicht mehr und sendet bei schnellen Schritten nur den neuesten Wert.

- **Anmelden und Abmelden ohne Neuladen (`@sonora/web`)**: Nach erfolgreicher Anmeldung über das Formular blieb die App auf dem Anmeldebildschirm stehen (erst ein Neuladen zeigte die Mediathek), weil der komplette Abfrage-Cache samt Sitzungsabfrage verworfen und nie neu geladen wurde. Der Sitzungswechsel (`applySessionChange`) verwirft jetzt nur die Daten des alten Kontos, setzt den Sitzungsstatus sofort und bestätigt ihn danach beim Server; dasselbe gilt fürs Abmelden.

- **Tailscale HTTPS -> LAN UPnP/DLNA Hardware Casting & Fastify `HEAD` Fix (`@sonora/server`)**:
  - Fixed Fastify 5 auto-`HEAD` routes returning `Content-Length: 0` on `/dlna/stream/*`, `/dlna/cover/*`, `/dlna/radio/*`, `/api/v1/cover/*`, and `/api/v1/radio-stations/:id/stream` (`{ exposeHeadRoute: false }` + explicit `HEAD` handlers), which previously caused Devialet Phantom II, Yamaha RX-V/MusicCast, and Teufel 3sixty speakers to abort playback immediately after `SetAVTransportURI`.
  - Added kernel FIB peer-IP lookup (`resolveOutboundLanIpv4`) + subnet match (`detectLanIpv4ForPeer`), SSDP `setMulticastInterface` + dual `M-SEARCH` bursts + passive `ssdp:alive` discovery, automatic MP3 transcoding for UPnP-incompatible codecs (`.opus`, `.ogg`, `.wv`, `.dsf`, multichannel, ALAC/`>48 kHz` on Teufel), and `playTransportResilient` retries on UPnP `701 Transition not available`.
- **Service Worker Cache Auto-Versioning, SQL Track Labels & iOS PWA Audio/Layout (`@sonora/{core,db,web}`)**:
  - Stamped `dist/sw.js` with a unique build ID on every `vite build`, returned strict `404` (never `200 index.html`) for missing `/assets/*` JS chunks, added `no-store` headers on `index.html`/`sw.js`, and added one-time chunk-error reload recovery in `ErrorBoundary`.
  - Joined `artistName` and `albumTitle` directly onto SQL `Track` responses (`trackSelectColumns`) and wired `createQueueItem` + `buildTrackMetaMap` across `PlayerContext`, `HomeCatalogView`, `CommandPalette`, and `Jam` so restored queues and discovery hubs never display placeholder `"Künstler"` labels; fixed `favoritesOnly` SQL column (`f.track_id = t.id`).
  - Kept iOS/iPadOS WebKit `<audio>` uncaptured on native CoreAudio unless DSP presets or 10-band EQ are active (`replayGainEnabled: false` default + automatic Safari AAC transcode fallback), unmounted `FullscreenPlayer` when closed, wrapped `.sn-btn`/`.sn-input` in `@layer components`, reset scroll on view navigation, debounced UPnP volume touch-dragging, and added mobile cards in `ScanRunsSection`.
- **SQL Inspector, Scanner Resilience, Gzip Streams & Docker Packaging (`@sonora/{db,scanner,server}`, Docker)**:
  - Preserved enriched track titles/artists/albums during `forceRescan` skeleton passes, added case-insensitive/NFC-folded `fs.promises.realpath` move detection (preventing NAS `-N / +N` churn), guarded unmounted `0`-file scans, isolated per-track enrichment errors with `15 s` metadata timeouts and `SQLITE_BUSY` retries, and serialized scan -> enrichment -> analysis pipelines.
  - Replaced the 102-query N+1 scan in `getLibraryQualityInspection` with a single SQLite CTE + window-function query, hardened Fastify's `onSend` gzip hook, wired graceful shutdown across all managers, honored custom `PORT` in `Dockerfile` `HEALTHCHECK`, and restored portable `./music` fallback in `docker-compose.yml`.

### Security

- **SSRF, Host-Header Redirect, Cookie & ZIP Concurrency Hardening (`@sonora/{core,scanner,server}`)**:
  - Added DNS-resolution SSRF checks (`dns.lookup` with 4 s timeout blocking loopback, RFC1918, and cloud metadata IPs across initial requests and redirects) and streaming `8 MB` body caps (`readResponseBytesCapped`) in `online-metadata.ts`.
  - Restricted `POST /api/v1/upnp/renderers/register` to administrators, pinned UPnP `URLBase`/`controlURL`/`iconUrl` hostnames strictly to `locationUrl.hostname`, capped discovered renderers (`64`) and SOAP/XML payloads (`256 KB`), eliminated Host-header open redirects when `FORCE_HTTPS=true` without `PUBLIC_BASE_URL` (`426 HTTPS_REQUIRED`), enforced `SameSite=Lax` + `Secure` cookies under `FORCE_HTTPS`, and bounded concurrent streaming ZIP downloads (`4` slots, async `fs.promises.realpath`/`stat`).

---

## [1.0.0-beta.1] - 2026-11-27

### Added

- **Hardware-Themed UPnP Cast Everywhere, Queue Casting & 3 New Hardware Skins (`@sonora/{core,server,web}`)**:
  - Expanded UPnP MediaRenderer fingerprinting & bespoke hardware skins to 7 profiles: **Devialet Phantom**, **Teufel Radio**, **Yamaha Receiver**, **WiiM Streamer** (`wiim-streamer`, anodized Space-Gray + glowing Cyan OLED), **Denon / Marantz HEOS** (`denon-heos`, brushed Champagne-Graphite + Ice-Blue FL-display), **Sonos** (`sonos-speaker`, Nordic Stone + perforated acoustic grille), and **Studio Deck** (`generic-hifi`).
  - Added centralized `remoteThemes.ts`, global `UpnpCastContext`, and hardware-themed `<HardwareThemedCastButton />` + `UpnpCastDrawer` (live mini-remote + manual LAN URL registration) across `MiniPlayer`, `FullscreenPlayer`, `AlbumsView`, and `StandardPlaylistsTab` — every Cast pill, device card, and drawer dynamically adopts the active hardware device's full aesthetic.
  - Added `POST /api/v1/upnp/renderers/:id/cast-queue` (`SetAVTransportURI` + gapless `SetNextAVTransportURI` + `Play`) and `POST /api/v1/upnp/renderers/register` (strictly RFC1918 LAN-only SSRF-guarded manual registration for Docker bridge/VLAN setups).
- **Custom Cover/Portrait Upload, Interactive MusicBrainz Search & Library Quality Inspector (`@sonora/{core,db,scanner,server,web}`)**:
  - Added `POST /api/v1/albums/:id/artwork` and `POST /api/v1/artists/:id/artwork` (Base64 JPEG/PNG/WebP <= 8 MB or SSRF-validated HTTPS URL cached via `cacheCoverImageBytes`, auto-locking `coverArtPath` / `imagePath`), plus interactive `POST /api/v1/admin/metadata/search` (MusicBrainz + Cover Art Archive candidates with 1-click apply inside `MetadataEditorModal`).
  - Added `GET /api/v1/admin/inspector` and `LibraryInspectorSection` in Admin Studio listing Missing Cover Albums, Fake-Lossless Suspects, Duplicate Track Groups, and Unmatched Tracks (without MBID).
- **Real Device File & Zero-Dependency Streaming ZIP Downloads (`@sonora/{server,web}`)**:
  - Added pure-TypeScript streaming STORE ZIP writer (`packages/server/src/zip-stream.ts`, IEEE CRC32 + UTF-8 data descriptors, bounded to 200 files / 4 GB) and authenticated `GET /api/v1/tracks/:id/download`, `GET /api/v1/albums/:id/download`, and `GET /api/v1/playlists/:id/download` (`Content-Disposition: attachment` with RFC 5987 UTF-8 filenames), wired directly into `TrackActionSheet`, `AlbumsView`, and `StandardPlaylistsTab`.
- **Server-Side SQL Filtering & Pagination for `TitlesView` (`@sonora/{core,db,server,web}`)**:
  - Extended `GET /api/v1/tracks` and `catalog.listActiveTracks` / `countFilteredActiveTracks` with SQL `quality` (`lossless` | `hires`), `favoritesOnly`, and exact `total` count, and switched `TitlesView` to `useInfiniteQuery` cursor pagination for 50k+ track scalability.
- **Hardware-Adaptive UPnP/DLNA Remote Control (`@sonora/{core,server,web}`)**:
  - Added UPnP MediaRenderer schemas and hardware fingerprinting (`classifyUpnpRendererProfile`) in `@sonora/core` detecting **Devialet Phantom**, **Teufel Radio**, **Yamaha Receiver / MusicCast**, **WiiM**, **Denon / Marantz HEOS**, **Sonos**, and generic UPnP Hi-Fi renderers.
  - Added a zero-dependency, LAN-only SSRF-guarded UPnP Control Point (`packages/server/src/upnp-control-point.ts`) with active SSDP `M-SEARCH` discovery, SOAP `AVTransport:1` / `RenderingControl:1` control, and authenticated `/api/v1/upnp/renderers/*` REST endpoints (synced to OpenAPI & `docs/api/openapi.v1.json`).
  - Added **UPnP-Fernbedienung** (`UpnpRemoteView`) in `@sonora/web` with 7 bespoke hardware interfaces, live preview/profile switcher, and 1-click track/radio/queue casting.

### Fixed

- **UPnP/DLNA Internet Radio Hardening for mconnect & Devialet Phantom II (`@sonora/server`)**:
  - Switched `radio-relay.ts` to immediate hijacked raw streaming (`writeHead` + `flushHeaders`, `socket.setTimeout(0)`, `socket.setNoDelay(true)`), preferred real upstream audio MIME types (`audio/aacp`, `audio/mpeg`, `audio/flac`), forwarded `icy-name`, added automatic `ffmpeg` 320 kbps MP3 live transcoding (`DLNA.ORG_CI=1`) for UPnP-incompatible `ogg`/`opus` broadcasts, and enriched DIDL-Lite radio items with `<upnp:artist>`, `<upnp:album>`, and `audio/aacp:*` / `audio/mpeg:*` `SourceProtocolInfo`.
- **iOS PWA Background Playback & Mobile UI (`@sonora/web`)**:
  - Made `WebAudioEffectsController` lazy so `AudioContext` / `createMediaElementSource()` is never created while DSP effects, 10-band EQ, and ReplayGain are off — keeping `<audio playsInline>` on iOS's direct CoreAudio path for reliable lock-screen background playback, and resuming iOS WebKit's `'interrupted'` state on return to foreground.
  - Kept iOS and background track transitions on the active `<audio>` element synchronously inside `ended` (skipping standby-deck switches and background crossfade) and upgraded `navigator.mediaSession` with explicit `play`/`pause` handlers, `seekbackward`/`seekforward`, `setPositionState()`, and absolute cover artwork URLs.
  - Reordered the mobile bottom chrome to standard iOS Music ergonomics: docked `.sn-bottom-tabs` at `bottom: 0` (with `safe-area-inset-bottom` and 44px touch targets), floated `.sn-mini-player` cleanly above the tab bar and hid its idle standby state on `<1024px` screens, added iOS PWA standalone/status-bar meta tags + safe-area-top topbar offset, prevented iOS Safari input auto-zoom (`16px` mobile inputs), and redesigned `FullscreenPlayer` with blurred cover-art backdrop, minimal header, corner stage toggle, iOS-aware volume hiding, and a 3-button bottom action dock (_Lyrics · Warteschlange · Klang & EQ_).
- **Reliable Catalog Filters & Everyday Player Features (`@sonora/{db,web}`)**:
  - Upgraded track, album, and artist search filters to multi-word AND matching with NFD diacritic normalization (`"beyonce eple"`, `"pink wall"`, `"royksopp hi-res"`).
  - Added combinable quick-filter chips in `TitlesView` (_Lossless_, _Hi-Res_, _Favoriten_, _Offline verfügbar_) with active filter reset and persisted sort preferences across Titles, Albums, and Artists (`localStorage`).
  - Added local recent search history (_Letzte Suchen_) and category result tabs (_Alle · Titel · Alben · Künstler_) in `SearchCatalogView`, plus _„Als Playlist“_ (save queue as playlist) and _„Danach leeren“_ (clear upcoming tracks) in `QueuePanel`.

- **Internet Radio, Live Relay & UPnP `7. Internet-Radio` Category (`@sonora/{core,db,server,web}`)**:
  - Added SQLite migration `013_internet_radio.sql` (`internet_radio_stations` table and favorite/genre/codec indexes), `@sonora/core` radio schemas (`RadioStreamCodec`, `InternetRadioStation`, `RadioDirectoryStation`), and `repos.radioStations` CRUD/filter/genre repository in `@sonora/db`.
  - Added an SSRF-safe live HTTP audio relay (`packages/server/src/radio-relay.ts`) validating initial targets, redirects (up to 5 hops), and `.pls`/`.m3u` playlist links against private/loopback/cloud-metadata IPs (rejecting `.m3u8` HLS manifests with `400 ValidationError`), bounding concurrency (`16` simultaneous streams), supporting instant `HEAD` probes without upstream fetches, and aborting upstream sockets cleanly on disconnect or server shutdown.
  - Added authenticated REST endpoints `GET/POST /api/v1/radio-stations`, `GET /api/v1/radio-stations/directory` (Radio Browser open directory search with `hidebroken=true` and non-HLS/SSRF filtering), `PATCH/DELETE /api/v1/radio-stations/:id`, and `GET /api/v1/radio-stations/:id/stream` (synced to OpenAPI & `docs/api/openapi.v1.json`).
  - Added 7th top-level UPnP/DLNA `ContentDirectory:1` branch **`7. Internet-Radio`** (`root:radio` -> `radio:all`, `radio:favorites`, `radio:lossless`, `radio:genres` -> `radio:genre:<base64url>`) emitting hardware-renderer-safe `object.item.audioItem.audioBroadcast` items (`DLNA.ORG_OP=00`, omitting `size` and `duration`) and LAN-restricted `/dlna/radio/:stationIdOrFile` streaming for external UPnP Control Points and hardware renderers (e.g., Devialet Phantom II).
  - Added top-level **Radio** category (`RadioView.tsx`) under _Entdecken_ in `@sonora/web` (with saved station management, favorites/lossless/genre filters, custom station add/edit/delete form, copyable UPnP URLs, Radio Browser directory search with quick-filter chips) plus Live Radio mode in `PlayerContext` / `MiniPlayer` / `CommandPalette`.
- **Local-Only Metadata Re-Read (`@sonora/{core,db,scanner,server,web}`)**:
  - Added `catalog.requeueTracksForLocalMetadata` in `@sonora/db` (and cleared stale online `image_attribution` when a local `artist.jpg` updates `image_path`), `localOnly` mode in `BackgroundEnrichmentManager.start` / `createEnrichmentRunCaches` (disabling online MusicBrainz/Cover Art Archive/Wikimedia lookups for the run), and `missingCoversOnly: false` / `localOnly: true` support on `POST /api/v1/admin/enrichment/run` (synced to `openapi.ts` & `docs/api/openapi.v1.json`).
  - Added the **„Lokale Metadaten einlesen“** action button across Admin Studio (`VolumesAndLibrariesSection`, `ScanRunsSection`, and `ServerSettingsSection`) to re-read embedded audio tags, embedded/folder covers, and local sidecars (`.nfo`, `.cue`, `.info.json`, `.lrc`, `artist.jpg`, `artist.nfo`) across all active tracks without touching online APIs.
- **Online Artist Portraits (`@sonora/{core,db,scanner,server,web}`)**:
  - Added migration `012_artist_online_images.sql` (`artists.image_attribution`, `artists.image_checked_at`), `catalog.{listArtistsNeedingImage,setArtistOnlineImage,markArtistImageChecked,requeueArtistsMissingImages}` and `imageAttribution` on the `Artist` schema / OpenAPI.
  - `OnlineMetadataClient.lookupArtistImage` resolves MusicBrainz (`url-rels`, exact name match) → Wikidata `P18` → Wikimedia Commons and accepts only CC / Public-Domain / GFDL files (SSRF-validated, size-capped); `enrichMissingArtistImages` runs after background enrichment, respects `imagePath` metadata locks and only retries failed lookups after 30 days. Local `artist.jpg` always wins.
  - Enabling `metadata.lookup_enabled` or `POST /api/v1/admin/enrichment/run` re-queues artists without portrait; the admin UI buttons are now labelled „Fehlende Cover & Künstlerbilder nachladen“ and the artist page shows the photo credit.
- **Per-User Library Access Control (`@sonora/{core,db,server,web}`)**:
  - Added SQLite migration `010_user_library_access.sql` (`users.library_access_mode` `'all' | 'restricted'` and `user_library_access` junction table with `idx_user_library_access_library`), Zod schemas + OpenAPI specification (`UpdateUserLibraryAccessRequestSchema`, `UserLibraryAccessResponseSchema`), and `users.{getLibraryAccess,setLibraryAccess,listAllLibraryAccessMap,getEffectiveAllowedLibraryIds}` repository methods (administrators always retain full access).
  - Enforced per-user library permissions across all catalog, folder, search, codec, discovery hub, radio/mix/journey, smart playlist, playlist detail/M3U8, HTTP audio stream/render, cover art (`/api/v1/cover/:id`), and OpenSubsonic (`/rest/*`) endpoints (`403 Forbidden` / Subsonic error `50` on unauthorized libraries).
  - Added admin endpoints `GET /api/admin/users/:id/libraries` and `PUT /api/admin/users/:id/libraries` (`admin.user_library_access_updated` audit log) plus an inline per-user library selector & access badges inside `UsersAndInvitesSection`.
- **Opt-In Online Metadata & Cover Art Archive Fallback (`@sonora/{core,db,scanner,server,web}`)**:
  - Added polite, SSRF-validated (`validateExternalServiceUrl` + magic-byte JPEG/PNG/WebP + redirect checking) MusicBrainz WS/2 and Cover Art Archive fallback (`packages/scanner/src/online-metadata.ts`) wired into Phase-2 `BackgroundEnrichmentManager` when `metadata.lookup_enabled` is enabled, strictly following **Embedded-First** priority (zero external network calls when embedded tags/covers/sidecars already satisfy fields).
  - Improved local & online cover discovery reliability (`@sonora/{scanner,db,server}`): scans `Artwork/` / `Covers/` / `Cover/` / `Scans/` / `Art/` subdirectories (`cover.ts`), prefers `'Cover (front)'` embedded pictures with folder fallback on invalid images, prevents `onlineAlbumCache` from starving coverless sibling tracks when an earlier track skipped cover lookup, prevents `'Unknown Album'` cache collisions and adds MusicBrainz `/ws/2/recording/` search fallback for loose singles, strips deluxe/remaster edition suffixes when exact release searches miss, tries multiple Cover Art Archive release/release-group candidates plus `/front` fallback with `MAX_REDIRECT_HOPS = 6`, propagates album covers across sibling tracks in `applyTrackEnrichmentBatch`, and falls back from coverless albums to active track covers in `cover-http.ts`.
  - Added `requeueTracksMissingCovers` (`@sonora/db`), automatic re-queueing when `metadata.lookup_enabled` is switched to `true`, `POST /api/v1/admin/enrichment/run` (OpenAPI-synced), Admin trigger buttons („Fehlende Cover & Metadaten nachladen“ / „Fehlende Cover jetzt nachladen“) in `ScanRunsSection` & `ServerSettingsSection`, and **"Native Apps & DLNA verbinden"** connection cards (copyable OpenSubsonic & `/dlna/device.xml` URLs) in `ApiKeysAccountView` plus `DLNA_*` / `network_mode: host` SSDP configuration in `docker-compose.yml`.
- **6-Branch Hi-Fi & DJ DLNA `MediaServer:1`, VLC/GENA Fixes & Ultrawide Catalog Grids (`@sonora/{core,db,scanner,server,web}`)**:
  - Restructured UPnP `ContentDirectory:1` (`packages/server/src/dlna.ts`) into a 6-branch hierarchy under Root `0`: `1. Playlists` (`root:playlists`: app playlists + dynamic & DB smart playlists), `2. Lossless Archiv` (`root:lossless`: verified FLAC/WAV/ALAC/AIFF/DSF/DFF excluding DJ remixes and upsampled suspects), `3. Nach Audio-Qualität` (`root:quality`: DSD Master `.dsf`/`.dff`, Hi-Res >= 96 kHz/24-bit, CD 16/44.1, Lossy), `4. Flags & Status` (`root:flags`: Favorites/High-Rated, Unmatched, Fake-Lossless Suspect), `5. DJ-Remixe & Edits` (`root:dj`: ascending BPM sort, Set-Tag & Genre grouping, all remixes), and `6. Ordnerstruktur` (`root:folders`).
  - Added full VLC/`libupnp` UPnP compliance: `EXT:`, `SERVER:`, quoted `Content-Type: text/xml; charset="utf-8"`, `application/soap+xml` parsing, GENA `SUBSCRIBE`/`UNSUBSCRIBE` routes on `/dlna/event/{content-directory,connection-manager}`, `<URLBase>` in `device.xml`, filtering of virtual Docker/VPN NICs (`docker*`, `br-*`, `veth*`, `virbr*`, `tailscale*`, `wg*`) in `detectPrimaryLanIpv4()`, and skipping browser CSP/HSTS headers on `/dlna/*`.
  - Added SQLite migration `011_dlna_quality_and_flags.sql` (`tracks.is_dj_remix`, `tracks.set_tag`, `track_audio_features.spectral_cutoff_hz`, `track_audio_features.is_upsampled_suspect`), `.dsf`/`.dff` DSD classification + `audio/dsf`/`audio/dff` streaming, automatic DJ remix/edit & set-tag detection in `@sonora/scanner`, and FFT spectral brickwall cutoff detection for lossless files.
  - Removed the `max-w-[1600px]` constraint in `App.tsx` and converted catalog grids across `AlbumsView`, `ArtistsView`, `CollectionsView`, `HomeCatalogView`, `SearchCatalogView`, and `FolderBrowserView` to fluid CSS `auto-fill` columns (`.sn-grid-cards`, `.sn-grid-albums`, `.sn-grid-artists`, `.sn-grid-tiles`, `.sn-grid-compact`).
  - Also includes `GET /api/v1/codecs`, `codec` SQL filtering on `GET /api/v1/{artists,albums,tracks}`, `GET /api/v1/admin/dlna/status`, `PUT /api/v1/admin/dlna/settings` (`DlnaSection` in Admin Studio), LAN-only client restriction (`DLNA_LAN_ONLY`), live SSDP UDP multicast discovery/responder (`DLNA_SSDP_PORT`), and instant codec filter chips in `TitlesView`.
- **2-Phase Instant-Playable Ingest & Embedded-First Enrichment (`@sonora/{core,db,scanner,server,web}`)**:
  - Added SQLite migration `009_ingest_and_plex_jellyfin_parity.sql` (`tracks.metadata_status`, `metadata_error`, `metadata_locked_fields_json`, `waveform_peaks_json`; `albums.release_type`, `metadata_locked_fields_json`; `artists.bio`, `image_path`, `metadata_locked_fields_json`; `collections`, `collection_items`, `webhooks`, and partial pending-enrichment/catalog indexes).
  - Phase 1 (`scanLibrary` / `streamLibraryAudioFiles` + `ingestSkeletonTracksBatch`) streams audio files via `Dirent` filtering without reading file bodies, inserting path-inferred skeleton tracks (`metadataStatus: 'discovered'`) that are immediately playable and searchable via FTS5.
  - Phase 2 (`BackgroundEnrichmentManager`) enriches tracks in bounded worker batches with strict **Embedded-First** priority (skipping `.nfo`/`.cue`/`.info.json` metadata sidecars when embedded tags are complete and skipping `.lrc`/`.txt` sidecars when embedded lyrics exist), pre-populates `track_lyrics_cache`, extracts `artist.nfo`/`artist.jpg`, caches `256px`/`512px` covers, and prioritizes tracks on demand (`prioritizeTrack`) when streamed.
  - Added `GET /api/v1/library/ingest-status` and `GET /api/v1/admin/enrichment/status` plus non-blocking live ingest banners in `StudioTopbar`.
- **10-Band Equalizer (`32 Hz–16 kHz`), 64-Bin Waveform Seekbar, ReplayGain Modes & Playback Speed (`@sonora/{core,scanner,web}`)**:
  - Added a 10-band octave equalizer (`32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000 Hz`, `-12..+12 dB`, preamp gain, 10 built-in EQ presets in `BUILT_IN_TEN_BAND_EQ_PRESETS`) chained in Web Audio alongside all 12 Studio FX presets (`BUILT_IN_AUDIO_PRESETS`).
  - Extended `analyzer.ts` to compute 64 normalized RMS/peak envelope bars (`waveformPeaks`) stored on `tracks` and rendered in `WaveformSeekbar` inside `FullscreenPlayer`.
  - Added ReplayGain mode selector (`Aus` / `Titel` / `Album`) and playback speed controls (`0.5×–2.0×`) in `MiniPlayer`, `FullscreenPlayer`, and `SignalPathPopover`.
- **Plex/Jellyfin Feature Parity: Collections (`Sammlungen`), Discovery Hubs, Radios, Sonic Journey, M3U8 & Metadata Overlay Editor (`@sonora/{core,db,server,web}`)**:
  - Added Curated Collections CRUD (`GET/POST /api/v1/collections`, `GET/PATCH/DELETE /api/v1/collections/:id`, `POST /api/v1/collections/:id/items`, `PUT /api/v1/collections/:id/items/order`, `DELETE /api/v1/collections/:id/items/:itemId`) and `CollectionsView` (`Sammlungen`).
  - Added `GET /api/v1/discover/hubs` (recently added albums, rediscover gems, mood hubs, decades, genres, collections), `GET /api/v1/artists/:id/similar`, `GET /api/v1/artists/:id/radio`, `GET /api/v1/genres/:id/radio`, `GET /api/v1/radio/decade/:decade`, `POST /api/v1/mix/journey` (24-D embedding interpolation Sonic Journey), and `POST /api/v1/tracks/features/batch`.
  - Added `:ro`-safe Admin Metadata Overlay Editor (`PATCH /api/v1/{tracks,albums,artists}/:id/metadata` + `MetadataEditSheet`) with per-field lock preservation (`metadataLockedFields`) across rescans and `forceRescan`, plus album `releaseType` (`album`, `ep`, `single`, `live`, `compilation`, `soundtrack`) badges and filters.
  - Added M3U/M3U8 playlist export (`GET /api/v1/playlists/:id/export.m3u8`) and import (`POST /api/v1/playlists/import-m3u`), original file download (`GET /api/stream/:trackId?download=1`), and PWA Cache API offline track pinning (`sonora-offline-audio-v1` in `offline-audio.ts`).
  - Added SSRF-protected Admin Webhooks (`GET/POST /api/v1/admin/webhooks`, `PATCH/DELETE /api/v1/admin/webhooks/:id`, `WebhooksSection`) with HMAC-SHA256 `X-Sonora-Signature` delivery for `track.play`, `track.scrobble`, and `scan.completed`.
- **Command Palette (`⌘K` / `Strg+K`) & Keyboard Shortcuts Dialog (`?`) (`@sonora/web`)**:
  - Added global `CommandPalette` (`features/command/CommandPalette.tsx`) with debounced live catalog search (`sonoraApi.search`), local matches, quick navigation, studio actions, all 12 localized DSP presets, and instant `?party=CODE` / `party:CODE` detection.
  - Added `ShortcutsHelpDialog` (`features/command/ShortcutsHelpDialog.tsx`) and `?` shortcut mapping (`resolvePlayerShortcut` in `shortcuts.ts`), plus stacked modal `Escape`/`Tab` isolation in `FullscreenPlayer`.
- **Interactive Fullscreen Stage, Canvas Cover Color Extraction & Harmonic Sorting (`@sonora/web`)**:
  - Added `extractPaletteFromImageUrl` & `BoundedCoverPaletteCache` (`features/player/cover-colors.ts`) to drive dynamic `--sn-mesh-1..3` & `--sn-art-tint` CSS variables from active album artwork with deterministic hash fallback.
  - Added 3-way stage mode (`Cover` · `Plattenspieler` via `VinylTurntableStage` · `Live-Spektrum` via Hi-DPI `SpectrumCanvas`) inside `FullscreenPlayer`.
  - Added Camelot-wheel harmonic playlist sorting (`sortPlaylistEntriesHarmonically`, `toCamelotPosition`) and a **Stimmungs- & Tempo-Verlauf** SVG sparkline (`buildPlaylistFlowProfile`) in `StandardPlaylistsTab`.
- **Modularized Dual-Deck Player, Signal Path & Audio FX (`@sonora/web`)**:
  - Decomposed `PlayerContext` into focused UI modules (`MiniPlayer`, `FullscreenPlayer`, `LyricsPanel`, `QueuePanel`, `EffectsStudioPanel`, `SignalPathPopover`), added equal-power dual-deck crossfade (`crossfadeSeconds`), Web Audio A/B bypass toggle, sleep timer (`15/30/45/60` min & end-of-track), and a 2-mode **10-Band-EQ** / **Studio-FX (12)** interface with interactive 10-band & 5-point EQ keyboard/pointer stages (`Home` reset + arrow nudges).
- **Accessible Design Primitives & Modularized Studio Views (`@sonora/web`)**:
  - Extracted `StudioShellChrome` (`StudioSidebar`, `StudioTopbar`, `LibrarySwitcherBar`, `StudioMobileBottomTabs`) with a single unified **Party & Remote** navigation entry (zero duplicate routes), added `ConfirmDialog`, `Disclosure`, unified `TrackActionSheet`, localized DSP/key/smart-rule helpers (`utils/i18n.ts`), modularized onboarding wizard steps (`MountDiscoveryStep`, `ScanProgressStep`, `QualityProfileStep`, `SetupSummaryStep`), modularized Admin sections (`features/admin/*`), catalog views (`features/catalog/*` with `.sn-carousel` shelf & collapsible filters), playlists/stats (`features/playlists/*` with 24h local-timezone heatmap & year selector), and unified Party/Remote views (`HostSessionCockpit`, `TrackPickerCard`, unauthenticated guest back-button guard).
- **Sidecar Metadata, Extended Cover Discovery & Force Rescan (`@sonora/{scanner,server,web}`)**:
  - Extended `@sonora/scanner` to parse sidecar folder and track metadata files (`.nfo` XML with CDATA & key-value, `.cue` sheets, `.info.json`/`.json`, `.lrc`/`.txt`), expand fallback cover matching (`<trackBasename>.*`, folder-name art, `artwork`/`poster`/`thumb`/`default`/subfolder images) respecting `metadata.prefer_embedded_art`, probe `:stream_tags` via `ffprobe`, and expose `forceRescan` (`POST /api/v1/admin/libraries/:id/scan` & **"Metadaten & Cover neu einlesen"**).
  - Resolved Tier-2 sidecar lyrics from scanned `rawTags.sidecarLyrics` in `resolveTrackLyrics` (`packages/server/src/lyrics.ts`) and bypassed stale `'none'` cache entries when sidecar lyrics are available.

### Changed & Fixed

- **DLNA / UPnP DIDL Escaping, Multi-NIC SSDP & Icon Support (`@sonora/server`)**:
  - Preserved literal attribute quotes inside SOAP `<Result>` DIDL-Lite payloads (`escapeXmlText`) for strict `libupnp`/`ixml` clients, joined SSDP multicast across all non-virtual private LAN IPv4 interfaces with subnet-matched `LOCATION` replies, exposed `GET /dlna/icon.png` + `<iconList>` (removing duplicate `xmlns:dlna` in `device.xml`), switched root/folders counts to `listEnabledLibraries()`, defaulted empty `ObjectID`/`ContainerID` to `'0'` (with `%`-decoded ID retry), and added `application/octet-stream` / catch-all XML content-type fallback on `/dlna/control/*`.
- **Security & Privacy Hardening (`@sonora/{core,db,server}`)**:
  - Omitted host filesystem `rootPath` from public `GET /api/v1/libraries` (`PublicLibrarySummarySchema`) while preserving `rootPath` on admin-only `GET /api/v1/admin/libraries`.
  - Added Pino log redaction for `x-sonora-session` request/response headers and sensitive URL query parameters (`apiKey`, `sessionToken`, `p`, `t`, `s`, `invitationToken`, `setupToken`).
- **Party/Jam Queue Capacity & Performance (`@sonora/{core,db,web}`)**:
  - Raised Jam initial & `set_queue` validation limit from `200` to shared `MAX_JAM_QUEUE_ITEMS` (`2000`) in `@sonora/core`, eliminated per-track N+1 queries during Jam creation/`set_queue` via chunked `getActiveEnabledTracksByIds` in `@sonora/db`, honored `seedWithCatalog` toggle & bounded queue windowing (`buildInitialJamQueue`) in `JamView`, and added queue windowing (`100` items anchored near the active track) in `HostSessionCockpit` and `PartyGuestMobileView`.
- **Mobile Responsive Layout & PWA Ergonomics (`@sonora/web`)**:
  - Compacted mobile bottom chrome (`3.875rem` `MiniPlayer` + slim `.sn-bottom-tabs`), switched `.sn-tablist` and `LibrarySwitcherBar` to single-row horizontal scrolling on `<640px`, scoped `@media (pointer: coarse)` touch-target sizing away from filter chips/inline links, decluttered `StudioTopbar` on narrow screens, and exposed **Admin Studio** inside the mobile profile menu (`lg:hidden`) for admin users.
  - Optimized `TrackRow` on `<640px` by hiding redundant index/inline-heart/queue-add buttons when the `TrackActionSheet` menu is available (preserving full title/artist readability), refined `HomeCatalogView`/`AlbumsView`/`ArtistsView` mobile hero layouts with 2-up primary action buttons, and streamlined `FullscreenPlayer` for smartphone viewports.
- **UI Deduplication, Contrast & Accessibility Polish (`@sonora/{web}`)**:
  - Consolidated duplicate Party/Remote navigation entries into a single **Party & Remote** destination with in-view tabs, removed duplicate manual folder actions in `VolumesAndLibrariesSection` and redundant `"Titel"` sidebar badge in `StudioShellChrome`, disabled scan buttons cleanly during active runs (`isScanRunning`), surfaced compilation track artist credits in `useCatalogLookup`, anchored album quick-play buttons inside `.sn-cover-frame` (`HomeCatalogView`, `AlbumsView`), and replaced residual hard-coded `text-white` classes in `TrackRow`, `ConfirmDialog`, `Disclosure`, and shell chrome with semantic `--sn-text-primary` / `--sn-text-secondary` tokens; normalized `Tabs` props cleanly across views (`TitlesView`); and ensured `<CommandPalette>`, `<ShortcutsHelpDialog>`, and `<SignalPathPopover>` do not dismiss `<FullscreenPlayer>` on `Escape`.

---

## [1.2.0] - 2026-11-13

### Added

- **Multi-Root Mount Discovery & Auto-Sync (`@sonora/{core,server}`, `Dockerfile`, `docker-compose.yml`)**:
  - Added `EXTRA_MEDIA_ROOTS`, `AUTO_CREATE_DEFAULT_LIBRARY`, `FS_WATCHER_ENABLED`, and `FS_WATCHER_DEBOUNCE_MS` configuration flags to `EnvConfigSchema`.
  - Added `discoverAudioMountCandidates` & `LibrarySyncService` to auto-discover mounted volumes across `MEDIA_ROOT` (`/music`), `EXTRA_MEDIA_ROOTS`, `/media`, and `/mnt` (with `fs.realpathSync` containment and `EACCES`/`EPERM` status reporting via `GET /api/v1/admin/fs/roots`), browse any allowed mount root via `GET /api/v1/admin/fs/browse?root=&path=`, watch mounted directories within strict directory/depth bounds, and schedule periodic rescans (`scan.watcher_enabled`, `scan.schedule_interval_minutes`).
- **Plex-Parity Folder Browser, Catalog Filtering & Cross-Device Playback (`@sonora/{core,db,server,web}`)**:
  - Added SQLite migration `008_plex_parity.sql` (`user_track_progress`, `user_play_queues`, and library/created-at catalog indexes).
  - Added `GET /api/v1/libraries`, `GET /api/v1/folders`, `libraryId`/`q`/`sortBy`/`year`/`isCompilation` SQL filtering/sorting on albums, artists, tracks, and search, `GET /api/v1/history/continue`, `POST /api/v1/history/progress`, and `GET/PUT /api/v1/player/state`.
- **OpenSubsonic (`v1.16.1`) & QR Party Cover Parity (`@sonora/{subsonic,server}`)**:
  - Extended `/rest/*` with `startScan`/`getScanStatus`, `getIndexes`, `getMusicDirectory` (including directory IDs `dir:<libId>:<base64url>`), `getGenres`, expanded `getAlbumList`/`getAlbumList2` types, `getRandomSongs`, `getSongsByGenre`, `getTopSongs`, `getArtistInfo2`/`getAlbumInfo`/`getAlbumInfo2`, `getSimilarSongs`/`getSimilarSongs2`, `search2`/`search3`, `getStarred`/`getStarred2`, `setRating`, `getPlayQueue`/`savePlayQueue`, and `getLyrics`/`getLyricsBySongId`.
  - Added `GET /api/v1/party/:inviteCode/cover/:id` so QR Party guests see album artwork without requiring a main session cookie.
- **UI, Onboarding & PWA Service Worker (`@sonora/web`, `packages/web/public/sw.js`)**:
  - Completely redesigned `AuthSetupView` first-run onboarding with interactive volume cards, permission diagnostics, multi-mount folder picker, library auto-scan telemetry, and clean 3-step setup clarity.
  - Added `FolderBrowserView` (`Ordner`) and **Mediathek-Umschalter** bar across catalog/playlists/titles/history views, `Weiterspielen` resume rail, and live Auto-Sync watcher status in Admin.
  - Added `packages/web/public/sw.js` for clean PWA registration and offline shell caching.

### Changed & Fixed

- **100% German UI & Light/Dark WCAG AA Contrast (`@sonora/web`)**:
  - Eliminated remaining English labels/aria-labels, fixed Light-mode contrast on active pills/badges/icons/buttons (including mobile tab icons and top-dock pills), ensured `.sn-hover-reveal` controls remain usable on touch devices, and cleared stale detail state when switching libraries.
- **Security, Media Lifecycle & Party Guest Isolation (`@sonora/{core,db,scanner,server,subsonic,web}`)**:
  - Extended SSRF validation (`url-security.ts`) for trailing dots, NAT64 (`64:ff9b:*`), and deprecated IPv4-compatible IPv6 addresses; added multi-hop/dangling symlink canonicalization (`canonicalizeLibraryTarget`), additional blocked OS prefixes (`/`, `/lib`, `/lib64`, `/run`, `/var/cache`, `/var/run`), case-insensitive secret suffix masking, FTS5 null-byte stripping, and `LIKE ESCAPE` escaping.
  - Enforced strict CSP `script-src 'self'`, removed session-cookie fallback on `/rest/*`, added `sanitizeSessionForPartyGuest` isolation for QR Party guests, fixed Light-theme Party UI variables, added cache-only `HEAD` probes and bounded `AsyncSemaphore(maxConcurrency, 64)` queue limits on `ffmpeg` transcoding/rendering, and wired deterministic `preClose`/`SIGINT`/`SIGTERM` teardown.
- **Production Docker Image & Documentation (`Dockerfile`, `docker-compose.yml`, `packages/core/src/openapi.ts`, `docs/*`)**:
  - Added a dedicated `prod-deps` stage (`pnpm install --prod --frozen-lockfile`) with pre-created `node:node`-owned package directories so the Docker runtime image contains zero devDependencies; forwarded all `EnvConfigSchema` runtime flags in `docker-compose.yml`; and synced `docs/api/openapi.v1.json`, `README.md`, `SECURITY.md`, `THIRD-PARTY.md`, and `docs/*`.

---

## [1.1.1] - 2026-11-12

### Fixed & Hardened

- **Packaging, SQLite Lifecycle & Graceful Shutdown (`package.json`, `@sonora/{db,scanner,server}`, `THIRD-PARTY.md`)**:
  - Declared explicit runtime dependencies per workspace package (`zod`, `@fastify/cookie`, `music-metadata`), added root `"private": true`, and removed misleading `@types/*` runtime dependencies.
  - Enabled SQLite `PRAGMA busy_timeout = 5000`, aborted orphaned `running` scan runs cleanly on restart, kept background track analysis non-blocking, bounded `ffprobe`/`ffmpeg` subprocesses with `45 s` / `300 s` timeouts and `AbortSignal` queue eviction, guarded `:ro` `MEDIA_ROOT` against unintended writes, and wired idempotent `SIGINT`/`SIGTERM` shutdown.
- **Security, Rate Limiting & SSRF Protection (`@sonora/{core,server}`)**:
  - Added sliding-window IP rate limiting across `/api/setup`, `/api/auth/invite/redeem`, and OpenSubsonic `/rest/*` (`u` + `p` auth) alongside exponential account lockouts.
  - Added external service URL & DNS SSRF validation (`validateExternalServiceUrl` / `redirect: 'error'`) for ListenBrainz and Ollama/AI endpoints, redacted sensitive settings (`ai.api_key`, tokens/secrets) on `GET /api/v1/admin/settings`, enforced `fs.realpathSync` containment before blacklist checks on library registration, and closed the `maxBitrate < 1411` transcode bypass when `format=raw` is omitted.
- **Portainer / LAN-HTTP Support (`@sonora/core`, `@sonora/server`, `@sonora/web`, `docker-compose.yml`)**:
  - Added opt-in `ALLOW_INSECURE_LAN_COOKIES` (`false` by default) to allow session cookies over plain HTTP LAN deployments while keeping strict `Secure` + HSTS defaults under HTTPS.
  - Updated CSP to allow `worker-src 'self' blob:` without external font CDNs and added synchronous `document.execCommand('copy')` fallbacks for non-HTTPS LAN origins.
- **PWA & Frontend Stability (`@sonora/web`)**:
  - Added `fetchAllPaginated` cursor pagination in catalog lookup, album filtering, and Jam picker views (removing the 100-item cutoff).
  - Decoupled `<audio>` source loading from `isPlaying` in `PlayerContext` so pause/resume preserves playback position.
  - Added React `ErrorBoundary` wrappers around root and lazy views, hydrated SQLite admin settings cleanly on mount, deduplicated onboarding library additions, supplied missing `packages/web/public/icon-512.png`, raised Toast stacking above the fullscreen player (`z-[90]`), set `<html lang="de">` with `viewport-fit=cover` safe-area insets, and unified Admin/Toast UI copy in German.

---

## [1.1.0] - 2026-11-08

### Added

- **Docker & Real Music Library Integration (`Dockerfile`, `docker-compose.yml`, `@sonora/server`, `@sonora/db`)**:
  - Unified container volume paths (`/data` for SQLite + cover/transcode/render caches, `/music` for read-only master audio files via `MUSIC_HOST_PATH`).
  - Automatic startup registration and background scan of `/music` (`MEDIA_ROOT`) in `bin.ts` when setup is complete and audio files are present.
  - Recursive audio file counting (`countAudioFilesRecursive`) in `GET /api/v1/admin/fs/browse` so nested `Artist/Album/Track` folders display accurate song counts.
  - Idempotent library registration (`POST /api/v1/admin/libraries`) and administrative library deletion (`DELETE /api/v1/admin/libraries/:id`) with transactional cleanup of `tracks_fts` and orphaned albums/artists/genres.
- **Dedicated Party Mode & Admin Remote Views (`@sonora/web`)**:
  - Separated **Party-Modus** (QR guest jukebox with song quota and cooldown controls) and **Admin Remote** (live host control deck with interactive position scrubber and queue management) into distinct navigation views (`JamView.tsx`, `views/jam/JamLobby.tsx`, `views/jam/PartyGuestMobileView.tsx`).
- **Design System v2 & Mobile Shell (`@sonora/web`, `docs/architecture/design-system.md`)**:
  - Added spatial radius, elevation, motion, and z-index tokens (`--sn-radius-*`, `--sn-shadow-*`, `--sn-ease-*`, `--sn-z-*`), `EmptyState` and `ErrorState` components, a 5-item iOS-style mobile bottom tab bar, a "Heute für dich" catalog spotlight hero with Hi-Res/Lossless badges, and mini-player quick-dock indicators.

### Removed

- Removed all sample/demo library seeding options from production UI workflows (`AuthSetupView`, `CatalogViews`, `AccountAndAdminView`, `App.tsx`) and added automatic startup cleanup of any legacy `demo-studio-library` entries.

---

## [1.0.0] - 2026-11-01

### Added

- **First-Run Onboarding Wizard (`@sonora/web`, `@sonora/server`)**:
  - 6-step guided onboarding flow: Welcome, Administrator Account Creation with live 5-level password strength feedback, Mounted Volume Folder Browser (`GET /api/v1/admin/fs/browse`), Initial Library Scan with live progress, Optional Transcoding & Metadata Settings, and PWA Home Screen installation instructions (`beforeinstallprompt` + iOS Safari guide).
  - Permanent first-run setup lock (`setup.locked` + `users.countAdmins() > 0`) returning `404 Not Found` on `/api/setup` and `/api/setup/status` immediately after the administrator account is created.
- **Expanded Admin Area (`@sonora/web`, `@sonora/server`, `@sonora/db`)**:
  - Server-side directory browser jailed to `MEDIA_ROOT` with `fs.realpathSync` symlink escape protection.
  - Per-file scanner error inspector (`scan_runs.errors`) in the Admin Console.
  - User account activation/suspension (`PATCH /api/admin/users/:id`) and single-use invitation tracking (`GET /api/admin/invitations`).
  - Per-user API key inspection and administrative revocation (`GET /api/admin/api-keys`, `DELETE /api/admin/api-keys/:id`).
  - Server runtime settings management (`GET/PUT /api/v1/admin/settings`) and filterable security audit log (`GET /api/admin/audit-log`).
- **PWA Web Client & Deterministic Queue Player (`@sonora/web`)**:
  - Pure deterministic queue reducer (`setQueue`, `playNext`, `addToQueue`, `removeAt`, `moveItem`, `clearUpcoming`, `toggleShuffle`, `cycleRepeat`).
  - HTML5 `<audio>` streaming engine with gapless next-track preloading, Web Audio API ReplayGain loudness normalization (`replaygainTrackGain`), Media Session API lock-screen integration, and keyboard shortcuts (`Space`, `M`, `N`, `P`, `L`, `←`/`→`).
  - Offline-ready Service Worker (`sw.js`) and Web App Manifest (`manifest.webmanifest`).
- **OpenSubsonic API v1.16.1 Compatibility (`@sonora/subsonic`, `@sonora/server`)**:
  - Dual JSON and XML responses across `/rest/*.view` and `/rest/*` endpoints (`ping`, `getLicense`, `getMusicFolders`, `getIndexes`, `getArtists`, `getArtist`, `getAlbum`, `getSong`, `getAlbumList2`, `getRandomSongs`, `search3`, `getPlaylists`, `getPlaylist`, `createPlaylist`, `updatePlaylist`, `deletePlaylist`, `star`, `unstar`, `getStarred2`, `scrobble`, `stream`, `getCoverArt`).
- **Audio Streaming & Transcoding Pipeline (`@sonora/server`)**:
  - RFC 9110 HTTP `206 Partial Content` byte-range streaming with `ETag` and `Last-Modified` caching.
  - On-the-fly `ffmpeg` transcoding (`opus`, `mp3`, `aac`) with concurrency semaphore (`MAX_CONCURRENT_TRANSCODES`) and on-disk LRU transcode cache (`TRANSCODE_CACHE_MAX_BYTES`).
- **Incremental Audio Scanner (`@sonora/scanner`)**:
  - Fast `mtime + size` skip path, SHA-256 rename/move detection, soft-delete and restore preserving playlist/favorite references, multi-artist and ReplayGain extraction, and cover art thumbnail generation.
- **Security Hardening & Observability**:
  - HTTP security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, and production `Strict-Transport-Security`).
  - Structured Pino log redaction for `authorization`, `cookie`, `x-api-key`, and `set-cookie` headers.
  - Optional Prometheus metrics endpoint (`GET /metrics` when `METRICS_ENABLED=true`).
  - Complete operational, backup/restore, security, and third-party license documentation (`THIRD-PARTY.md`, `docs/architecture/security.md`, `docs/architecture/operations.md`).
  - Multi-arch (`linux/amd64`, `linux/arm64`) Docker release workflow (`.github/workflows/release.yml`).

---

## [0.1.0] - 2026-10-15

### Added

- Initial monorepo foundation (`@sonora/core`, `@sonora/db`, `@sonora/scanner`, `@sonora/subsonic`, `@sonora/server`, `@sonora/web`), SQLite WAL migrations, and `GET /healthz`.
