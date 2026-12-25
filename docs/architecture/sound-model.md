# Klang messen: akustisch, Energie, tanzbar, Stimmung

Sonora bewertet jeden Titel mit vier Werten von 0 bis 1. Auf ihnen beruhen KI-Playlists, Feste, Stimmungen auf „Entdecken“ und ähnliche Titel.

## So wird gemessen

1. `ffmpeg` dekodiert den Titel zu 16 kHz mono, höchstens die ersten 10 Minuten.
2. Gemessen werden 45 Sekunden um die Mitte. Ein ruhiges Intro vor einem lauten Lied entscheidet so nicht mehr.
3. `sound-profile.ts` berechnet 41 Merkmale: Rauschanteil, Helligkeit, Klangfarbe, Anschläge, Puls und wie stark sich all das ändert. Die Lautstärke fehlt mit Absicht, denn sie sagt mehr über das Mastering als über die Musik.
4. `sound-model.ts` gewichtet sie mit einer logistischen Regression und ergibt die vier Werte.

Das dauert je Titel gut eine Zehntelsekunde zusätzlich und braucht kein weiteres Paket.

## Woran geeicht wurde

An 7.914 Ausschnitten zu je 30 Sekunden aus `fma_small`, einer Sammlung frei lizenzierter Musik aus dem Free Music Archive. Als Maßstab dienen die Genres, die die Künstler selbst angegeben haben, zum Beispiel Folk, Singer-Songwriter und Klassik gegen Metal, Hip-Hop und House für „akustisch“.

Im Repository stehen nur die Gewichte, keine Musik und keine Titellisten.

> M. Defferrard, K. Benzi, P. Vandergheynst, X. Bresson: _FMA: A Dataset For Music Analysis_, ISMIR 2017. Metadaten unter CC BY 4.0, Musik unter den Creative-Commons-Lizenzen der Künstler.

## Wie gut es trifft

Geprüft an Künstlern, die beim Eichen nicht dabei waren (fünffache Kreuzvalidierung). Die AUC sagt, wie oft von zwei Titeln der richtige höher liegt; 0,5 wäre geraten. Die Werte der alten Messung stammen aus einer Teilmenge von 1.056 Ausschnitten.

| Wert      | AUC vorher | AUC jetzt | richtige Seite |
| :-------- | ---------: | --------: | -------------: |
| Akustisch |       0,71 |      0,91 |           84 % |
| Energie   |       0,63 |      0,86 |           80 % |
| Tanzbar   |       0,57 |      0,87 |           79 % |
| Stimmung  |       0,51 |      0,83 |           75 % |

Etwa jeder fünfte Titel liegt also auf der falschen Seite. Genres sind außerdem nur ein grober Maßstab, vor allem für die Stimmung. Deshalb zählt die Stimmung in KI-Playlists am wenigsten, und bei ruhigen Wünschen prüft Sonora zusätzlich die Genres von Titel und Künstler.

## Neu eichen

`SOUND_FEATURE_NAMES` nennt die Merkmale in ihrer Reihenfolge, `describeSound` berechnet sie. Ändert sich daran etwas, müssen Mittelwerte, Streuungen und Gewichte in `sound-model.ts` neu bestimmt werden. Danach `ANALYSIS_VERSION` in `packages/core/src/sound-fit.ts` erhöhen: Sonora misst dann die ganze Mediathek im Hintergrund neu. Bis dahin gelten die alten Werte weiter, nur KI-Wünsche verlassen sich nicht mehr auf sie.
