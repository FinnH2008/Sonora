# Funktionsinventar der Web-App (Stand vor dem Neubau „Studio“)

Dieses Dokument listet alle Funktionen der bisherigen Oberfläche `@sonora/web`.
Es ist die Abnahmeliste für den Neubau: Jeder Punkt muss in der neuen
Oberfläche wieder vorhanden sein oder bewusst gestrichen und hier vermerkt werden.

Abgleich am Ende des Neubaus: Die neue Oberfläche nutzt jede Server-Schnittstelle,
die auch die alte genutzt hat. Auf einem echten iPhone, mit echten Lautsprechern,
einem ListenBrainz-Konto und dem Internet-Senderverzeichnis steht die Probe noch aus.

Die Server-API (`/api/*`, `/rest/*`) bleibt unverändert und ist der Vertrag
zwischen alter und neuer Oberfläche (siehe `docs/api/openapi.v1.json`).

## 1. Einrichtung, Anmeldung, Konto

- [x] Ersteinrichtung: Admin-Konto, Musikordner erkennen/durchsuchen/verbinden, Einlesen mit Fortschritt, Streaming-Qualität, Zusammenfassung
- [x] Einrichtung übersteht Neuladen (Fehler der alten Version)
- [x] Setup-Token, falls `SETUP_TOKEN_REQUIRED`
- [x] Anmelden, Abmelden, Einladung einlösen
- [x] Konto: API-Schlüssel anlegen/widerrufen, Subsonic-App-Passwort erzeugen/widerrufen
- [x] Scrobbling (ListenBrainz): Einstellungen, Status, Warteschlange leeren

## 2. Mediathek & Entdecken

- [x] Start: Weiterhören (Fortschritt), Empfehlungen, Entdecken-Hubs, Zuletzt hinzugefügt, Stimmungen
- [x] Alben: Sortierung, Filter (Qualität, Format/Typ), Album-Detail, Download, Album-Radio
- [x] Künstler: Liste, Detail, ähnliche Künstler, Künstler-Radio, Online-Bilder
- [x] Titel: Liste mit Sortierung, Titel-Radio, ähnliche Titel
- [x] Sammlungen: anlegen, bearbeiten, sortieren, löschen
- [x] Ordner-Ansicht
- [x] Hörverlauf und Hörstatistiken
- [x] Favoriten (Stern) und Bewertungen
- [x] Suche über Alben, Künstler, Titel; Genre-, Jahrzehnt- und Stimmungs-Stationen (Audio-DNA)
- [x] Metadaten bearbeiten (Titel, Album, Künstler), Online-Metadaten suchen, Cover/Künstlerbild hochladen
- [x] Titel-Aktionsmenü (als Nächstes, zur Warteschlange, zur Playlist, Radio, Download, Bearbeiten)
- [x] Wischgesten mit wählbaren Aktionen (links/rechts)
- [x] Befehlspalette und Tastaturkürzel mit Hilfe-Dialog

## 3. Playlists

- [x] Normale Playlists: anlegen, bearbeiten, Titel hinzufügen/entfernen/sortieren, Download
- [x] Intelligente Playlists mit Regeln und Vorschau
- [x] Mix-Baukasten (inkl. harmonischer Sortierung) und „Klangreise“
- [x] KI-Playlists (Ollama), nur wenn aktiviert

## 4. Player

- [x] Mini-Player und Vollbild-Player
- [x] Warteschlange: als Nächstes, hinzufügen, entfernen, verschieben, Zufall, Wiederholen
- [x] Wellenform-Suchleiste, Spektrum-Anzeige
- [x] Songtexte (synchron, LRCLIB)
- [x] Signalweg-Anzeige (Quelle → Verarbeitung → Ausgabe)
- [x] Gerätestile/Bühnen (u. a. Plattenteller) und farbige Cover-Ableitung
- [x] Lautstärke, Stumm, ReplayGain, Streaming-Format/Qualität
- [x] Wiedergabe fortsetzen (Position wird gespeichert), Player-Zustand serverseitig
- [x] Crossfade, lückenlose Alben, DJ-Automix mit Tempoangleich und Bass-Tausch
- [x] Offline-Cache (wo vom Browser unterstützt)
- [x] iOS-PWA-Hintergrundwiedergabe mit Fallback (`docs/pwa-limits.md`)

## 5. Klang (Filter & EQ)

- [x] Effekt-Presets: Direkt, Slowed + Reverb, Nightcore, Lo-Fi-Kassette, 8D-Raum, Bass-Boost, Vaporwave, Unterwasser, Telefon & Radio, Konzerthalle, Karaoke, Tempo & Tonhöhe
- [x] Parameter je Preset live einstellbar
- [x] Eigene Presets anlegen, bearbeiten, löschen
- [x] EQ-Profile (Neutral, Studio-Referenz, Bass-Fundament, Stimmen-Klarheit, Nacht-Modus, Akustik & Warm) und interaktive EQ-Kurve
- [x] Serverseitiges Rendern von Effekten für Geräte ohne Web Audio (DLNA/iOS)

## 6. Geräte & Fernbedienung

- [x] UPnP/DLNA-Renderer finden, registrieren, Status
- [x] Auf Renderer streamen, ganze Warteschlange übertragen, Lautstärke, Befehle
- [x] Player wird zur Fernbedienung, sobald ein Lautsprecher verbunden ist (gleiche Stelle, ganze Warteschlange, Lautstärke, Zufall, Wiederholen, Schlaf-Timer)
- [x] PC mit der Windows-App als Lautsprecher: Streifen „Läuft auf …“, Warteschlange, Lautstärke, Schlaf-Timer und Filter vom Handy aus
- [x] Wählbares Aussehen je Lautsprecher (Kugel, Tischradio, Graphit, Stein, Receiver, Streamer, Hi-Fi)

## 7. Party / Jam

- [x] Session anlegen, beitreten per Code, verlassen, schließen, Gastgeber übertragen
- [x] Gäste per QR-Code ohne Konto, Gast-Ansicht für das Handy
- [x] Wünsche vorschlagen und annehmen/ablehnen, Gast-Rechte, Gäste verwalten
- [x] Gemeinsame Wiedergabe-Steuerung, Live-Updates per SSE

## 8. Internet-Radio

- [x] Eigene Sender anlegen, bearbeiten, löschen, Favoriten, Lossless-Filter
- [x] Senderverzeichnis durchsuchen (Fehler „nicht erreichbar“ sauber anzeigen)

## 9. Verwaltung (Admin)

- [x] Benutzer und Einladungen, Bibliothekszugriff je Benutzer
- [x] Volumes & Bibliotheken: erkennen, Dateisystem durchsuchen, anlegen, bearbeiten, löschen, einlesen
- [x] Scan-Läufe, Anreicherung, Audio-Analyse starten/pausieren
- [x] Bibliotheks-Inspektor
- [x] Server-Einstellungen, DLNA-Einstellungen
- [x] Alle API-Schlüssel, Webhooks, Audit-Log

## 10. Darstellung & Einstellungen

- [x] Hell/Dunkel, Akzentfarbe, Logo-Variante
- [x] Adaptive Geräte-Oberfläche
- [x] PWA: installierbar, Icons, Offline-Hinweise
- [x] Alles auf Deutsch, Fehlergrenzen je Ansicht

## Bekannte Fehler der alten Version, die der Neubau beheben muss

- Einrichtung springt nach Neuladen auf eine leere Startseite; Bibliothek wird nur beim Serverstart automatisch angelegt.
- Musikordner-Schritt schneidet Namen und Pfade auf dem Handy ab.
- Radioverzeichnis meldet einen Netzwerkfehler als `400 VALIDATION_ERROR`.
- Startpaket der Oberfläche zu groß (406 kB + 219 kB Übersetzungen).
