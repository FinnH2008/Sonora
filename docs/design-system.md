# Sonora Design System (`docs/design-system.md`)

Siehe [`/design.md`](../design.md) für die vollständige Spezifikation der **Apple Music Liquid Glass Edition** von Sonora:

- **Farbpalette**: Deep OLED Obsidian (`#09090b`), Translucent Liquid Glass (`rgba(22, 22, 26, 0.74)` mit `backdrop-filter: blur(48px) saturate(195%)`), **Apple Music Crimson (`#fa243c`)** als Primärakzent sowie Alabaster Light Mode (`#f5f5f7` / `#d70015`). Alle Text-Tokens erfüllen mindestens WCAG AA (`>= 4.5:1`).
- **Artwork-First & Rahmenlose Alben**: Alben und „Weiterspielen“-Karten verzichten auf schwere Box-Rahmen; das quadratische Cover (`rounded-xl`, `ring-1 ring-white/10`, weicher Tiefenschatten) steht im Fokus, direkt darunter stehen 2-zeilig Titel und Künstler.
- **Editorial Cover Generator**: Wenn ein Track oder Album kein eingebettetes Cover-Bild besitzt, erzeugt `<Cover />` ein individuelles, modernes Apple-Music-inspiriertes Editorial-Cover mit mehrfarbigem Mesh-Gradienten, Lichtreflexen und Typografie-Akzent statt generischer Platzhalter-Ringe.
- **Vollbild-Player („Now Playing“)**: Zweispaltige Apple-Music-Ansicht über einem animierten Artwork-Mesh-Hintergrund mit dynamischer Play/Pause-Cover-Skalierung links und synchronisierten Live-Lyrics / „Als Nächstes“-Warteschlange / Audio-DSP rechts.
