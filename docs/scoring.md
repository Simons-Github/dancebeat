# Bewertung

Code: `src/lib/scoring.ts` (reine Funktionen), `src/lib/scorer.ts` (Klasse `Scorer`, der Ablauf
ohne React), `src/hooks/useScoring.ts` (React-Anbindung) und `src/lib/game/controller.ts`
(Bewertungsschleife im Spiel).
Abweichungen von der ursprünglichen Beschreibung sind mit **Abweichung** markiert.

## Ablauf

1. Die Spielschleife (`GameController.tick`, einmal pro Animationsframe) ruft
   `sample(t, angles)` auf, sobald seit der letzten Probe mindestens **100 ms Spielzeit** vergangen
   sind und ein neues Kamerabild vorliegt.
2. `t` ist die Spielzeit **des Bildes**, nicht der Ankunft des Erkennungsergebnisses (siehe
   [Zeitbasis](#zeitbasis)).
3. Für jeden Move, dessen Fenster `t` enthält (**±250 ms** um `move.timeMs`), wird die
   Abweichung zu den Soll-Winkeln berechnet. Pro Move zählt die **beste** (kleinste) Abweichung.
   Die Soll-Winkel werden einmal pro Move vorberechnet (`frameAt` zum Zeitpunkt `move.timeMs`).
   Moves aus importierten Videos werden stattdessen nach dem Verlauf bewertet, siehe
   [Sequenzvergleich](#sequenzvergleich).
4. Ist das Fenster vorbei, wird der Move bewertet: Punkte, Combo, Zähler, letztes Urteil.
5. Gab es im Fenster keine bewertbare Pose, ist das Urteil **X**. Kommen gar keine Kamerabilder
   mehr (über 400 ms), schließt die Uhr die Fenster trotzdem (`sample(t − 400, null)`), damit die
   Wertung nicht hängt.
6. Sieht die Kamera 2,5 s lang keine Schultern bzw. Arme, zeigt das Spiel „Wir sehen dich nicht.
   Stell dich wieder ganz ins Bild.“ Die Moves in dieser Zeit sind trotzdem X.

React rendert nur, wenn ein Move bewertet wurde (etwa einmal pro Move), nie pro Probe.

## Bewegungs-Check

Im Spiel (`useScoring`) wird ein Move als X gewertet, wenn der Spieler stillsteht, obwohl sich die
Choreografie bewegt (`src/lib/movement.ts`). Verglichen wird, wie weit sich die Gelenkwinkel in der
Sekunde um den Move bewegen; X bei weniger als 5 % der Bewegung der Choreografie. Moves, bei denen
sich die Choreografie selbst kaum bewegt (unter 20°), werden nicht geprüft. Im Bewegungsmodus gilt
der Check nicht.

Im [Benchmark](benchmark/README.md#fix-2-movement-check) sinkt die Quote für Stillstehen bei den
neuen Tänzern von 0,43 auf 0,11, die der richtigen Choreografie bleibt gleich. Er fängt also nicht
alles ab. `new Scorer(…)` ohne Option wertet weiter nur die Pose, so messen die Benchmark-Skripte.
Am Gerät ist der Check noch nicht geprüft.

## Sequenzvergleich

Im Spiel (`useScoring`, Option `sequence` des `Scorer`) zählt bei importierten Videos die ganze
Sekunde `[Move − 750 ms, Move + 250 ms]` statt der besten Einzelpose (DTW, 100 ms Spielraum,
`src/lib/sequence.ts`). Eingeschaltet am 2026-12-29 auf Entscheidung des Nutzers, obwohl er im
[Benchmark](benchmark/README.md#fix-3-sequence-matching-for-imported-moves) zwei der vorab gesetzten
Kriterien verfehlt hat: Auf Mocap ist nicht belegt, dass der Abstand zwischen richtiger und falscher
Choreografie wächst. Er gibt insgesamt mehr Punkte als die Einzelpose, auch für die falsche
Choreografie. Highscores importierter Songs von vorher sind deshalb nicht direkt vergleichbar. Am
Gerät ist er noch nicht geprüft.

- **Welche Moves:** `iconId` „video“, dazu im Editor ergänzte Moves („editor“) in einer Choreografie
  mit Video-Moves. Generierte Choreografien behalten die Einzelpose, weil ihre schnellen Übergänge
  darauf bauen, dass nur der Haltepunkt zählt.
- **Urteilsgrenzen** (normal): 24 / 37 / 50 / 60° statt 15 / 30 / 45 / 60°. Auf den
  Validierungspaaren des Modell-Benchmarks bekommt die richtige Choreografie damit dieselben
  Anteile je Urteil wie mit der Einzelpose.
- **Songanfang und Seek:** Ist zu wenig vom Fenster bekannt, zählt die Einzelpose. War der Spieler
  im Fenster überwiegend nicht zu sehen: X.

## Zeitbasis

- Spielzeit kommt nur aus `useAudioClock().timeMs()`:
  `Audioposition − globale Latenz · Rate − song.syncOffsetMs − choreo.offsetMs` (`gameTimeMs` in
  `src/lib/audio/clock.ts`). `startOffsetMs` ist ein Sprung der Audioposition und steckt darin. „Rate“ ist die effektive
  Wiedergaberate (`effectivePlaybackRate`, Spotify immer 1): die Latenz ist Wandzeit und
  entspricht bei Rate r `Latenz · r` ms Audio.
- **Verzögerung der Pose-Erkennung (neu):** `usePoseTracking` meldet je Bild das Alter
  `frameAgeMs`: vom Aufnahmezeitpunkt (`captureTime` aus den Video-Frame-Metadaten, wenn der
  Browser einen plausiblen Wert unter 300 ms liefert) oder sonst vom Beginn der Erkennung bis zum
  Ergebnis. Das Spiel legt die Winkel unter `timeMs() − frameAgeMs × Rate` (effektive Rate) ab.
  **Warum so:** Die Inferenz dauert auf dem Handy 20–40 ms und schwankt; ohne Abzug würde jede
  Pose zu spät einsortiert und die Schwankung käme als Zittern in die Wertung. Die Basis bleibt die
  Audiouhr; abgezogen wird nur eine Dauer, die auf derselben monotonen Uhr gemessen ist wie die
  Bildzeitstempel. Werte außerhalb 0–500 ms gelten als 0. Was davor liegt (Kamera bis
  Bildübergabe, Bildschirm, Lautsprecher), bleibt im globalen Latenz-Offset (Kalibrierung in
  Etappe 5).
- Countdown und Pausen-Countdown laufen über `setTimeout`; das ist keine Bewertung.

## Sync-Test pro Song

Route `/sync/$songId` (`SyncTestScreen`, erreichbar über „Sync-Test“ im Dialog „Song
bearbeiten“). Der Song läuft ab `startOffsetMs`; der Spieler tippt im Takt auf die Fläche oder
drückt die Leertaste. Jeder Tipp speichert `AudioSource.getTimeMs()`, abzüglich des Alters des Eingabe-Events
(`performance.now() − event.timeStamp`, mal effektive Rate, Spotify: 1; Werte außerhalb 0–200 ms gelten als 0,
`tapAudioMs`, wie `frameGameTimeMs`); nur Taps bei laufender Musik
zählen. Die Berechnung steckt in `computeSyncOffset` (`src/lib/sync.ts`):

1. Die ersten 2 Taps fallen weg (`SYNC_DISCARD_TAPS`, Einschwingen). Danach braucht es mindestens
   8 Taps (`SYNC_MIN_TAPS`), sonst gibt es keinen Vorschlag.
2. Je Tap: Rest `r = tap − Latenz · Rate − choreo.offsetMs` modulo Beatlänge `60000 / bpm`, gewickelt
   nach (−Beat/2, +Beat/2].
3. Die Reste sind zyklisch (ein Tipp knapp vor und einer knapp nach dem Beat liegen nah
   beieinander). Deshalb: zyklischer Mittelwert als Zentrum, Reste um das Zentrum neu wickeln,
   dann Median.
4. Ausreißer weiter als max(60 ms, 3 × MAD) vom Median fallen weg (`SYNC_OUTLIER_FLOOR_MS`).
5. Vorschlag = Zentrum + Median, gewickelt und auf ganze ms gerundet. Streuung = Median der absoluten Abweichung (MAD) der verbleibenden Taps. Über 45 ms (`SYNC_MAX_SPREAD_MS`) zeigt der Screen
   „Ungleichmäßig, nochmal versuchen.“

**Vorzeichen:** `Spielzeit = Audio − Latenz · Rate − syncOffsetMs − choreo.offsetMs`. Mit
`syncOffsetMs = Vorschlag` liegt die Spielzeit im Moment, in dem der Spieler den Beat hört und
tippt, auf dem Raster `k · Beatlänge`. Positiv heißt: der Spieler hört den Beat später, als die
Audioposition sagt; die Choreografie rückt nach hinten. Der Wert ist nur bis auf einen ganzen
Beat bestimmt (Bereich ±Beat/2). Die globale Latenz bleibt davon getrennt: der Sync-Offset misst
nur, was nach Abzug der Latenz pro Song übrig bleibt.

**Annahme:** Die Moves liegen auf dem Beatraster `k · 60000 / bpm + choreo.offsetMs` (so legt
`autoChoreo` sie an). Importierte Choreografien, deren Moves neben diesem Raster liegen, deckt der
Sync-Test nicht ab. **Nur am Gerät prüfbar:** Die Verzögerung vor dem Eingabe-Event
(Touch-Hardware, Abtastrate des Displays) steckt weiter in den Taps und damit im Vorschlag.

**Feinjustierung:** Der Screen arbeitet mit einem Arbeitswert, der mit dem gespeicherten
`syncOffsetMs` beginnt. „Vorschlag übernehmen“ setzt ihn auf den Vorschlag, die Knöpfe −10, −1, +1
und +10 ms verschieben ihn (`nudgeSyncOffset`: ganze ms, begrenzt auf ±1000 ms,
`SYNC_MANUAL_MAX_MS`). Die Live-Liste zeigt je Tap die Abweichung vom Raster mit dem
**Arbeitswert** (`beatDeviationMs`).

**Vorschau (Beat-Licht):** Solange die Musik läuft, blinkt ein runder Punkt in der Songfarbe. Die
Zeit kommt aus `AudioSource.getTimeMs()`, umgerechnet mit `gameTimeMs` (Latenz, Arbeitswert,
`choreo.offsetMs`); das Licht leuchtet also dann, wenn die Choreografie mit diesem Offset einen
Beat sieht. Helligkeit `beatFlashLevel`: 1 genau auf dem Beat, linear aus über
`SYNC_PREVIEW.decayMs` (`src/theme.ts`). Höchstens 3 Blitze pro Sekunde (`MAX_PULSE_HZ`, wie der
Beat-Puls im Spiel): bei schnellen Songs blinkt nur jeder n-te Beat (`beatFlashDivisor`). Die
Schleife läuft per `requestAnimationFrame` und schreibt `style` direkt, ohne React-Render pro
Frame. Bei `prefers-reduced-motion` ändert sich nur die Deckkraft, ohne Skalierung.

**Tanzvideo (Etappe 8h-2b-2b-2):** Hat der Song ein Tanzvideo (eigenes Video `videoBlobId` vor
lokalem Musik-Blob mit Typ `video/*`, nie bei YouTube, Einstellung „Tanzvideo zeigen“ gilt),
läuft es stumm in der Song-Karte unter den Knöpfen (im Querformat bleiben „Start“ und die
Tipp-Fläche so im Blick), wie in der Editor-Vorschau (`useDanceVideo`). Dieselbe
rAF-Schleife wie das Beat-Licht führt es mit `createVideoFollower` nach: Ziel
`videoTargetMs(gameTimeMs(…), choreo.offsetMs)` mit dem **Arbeitswert**, Rate
`effectivePlaybackRate`. Ein Nudge verschiebt Video und Licht also gleich gegen die Musik; das
Video springt erst, wenn die Abweichung die Toleranz von 150 ms übersteigt
(`VIDEO_SYNC_TOLERANCE_MS`), kleine Schritte summieren sich. Stopp, Songende und Verlassen
pausieren es; gestoppt läuft keine Schleife.

„Speichern“ schreibt den Arbeitswert über `useSongLibrary().save` (`SongRepository`) und kehrt zur
Bibliothek zurück; ohne Änderung ist der Knopf gesperrt. „Auf 0 zurücksetzen“ setzt den
Arbeitswert auf 0 und speichert sofort. Bei YouTube und Spotify (`isLowPrecision`) warnt der
Screen, dass die Zeitmessung ungenauer ist. **Nur am Gerät prüfbar:** ob das Licht mit dem
gehörten Beat übereinstimmt (Bluetooth-Kopfhörer, iOS).

## Start-Offset und Seek

`startOffsetMs` stellt der Spieler im Dialog „Song bearbeiten“ ein: Feld „Start ab (Sekunden)“,
Komma oder Punkt, höchstens eine Nachkommastelle in der Anzeige, 0–600 s
(`parseStartOffsetSeconds`, `formatStartOffsetSeconds`, `START_OFFSET_MAX_MS`). Leer heißt 0.
Ungültige Eingaben sperren „Speichern“. Titel, Künstler und Start-Offset gehen in einem Schreibvorgang
über `useSongLibrary().updateDetails` an das `SongRepository`; ein unverändertes Feld behält den
exakten gespeicherten Wert.

- `seekTo(t)` setzt den Zeiger ohne Wertung auf den ersten Move, dessen Fenster bei `t` noch offen
  ist. Übersprungene Moves zählen nicht, auch nicht im Referenzmaximum der Sterne.
- Der Spielstart (und Neustart) springt im Audio auf `startOffsetMs`, setzt die Wertung zurück
  und ruft `seekTo(timeMs())` auf. Ein Intro mit Moves wird also übersprungen, ohne X.
- Seek geht nur vorwärts; ein Neustart nutzt `reset()`. Eine neue Choreografie oder
  Schwierigkeit erzeugt einen neuen `Scorer` (entspricht `reset`).
- Ungültige Zeiten (`NaN`, `Infinity`) werden ignoriert, damit eine kaputte Uhr nie den ganzen
  Song auf einmal wertet.

## Abweichung

Gewichteter Mittelwert der absoluten Winkeldifferenzen über den kürzesten Bogen:

| Gelenke                    | Gewicht |
| -------------------------- | ------- |
| Ellbogen, Schultern (Arme) | 2       |
| Hüften, Knie (Beine)       | 1       |
| Rumpfneigung               | 0,5     |

- Verglichen werden nur Winkel, die im Ziel **und** beim Spieler vorhanden sind. Fehlende Winkel
  werden übersprungen, nie als 0 gewertet. Landmarks mit `visibility < 0.5` zählen als fehlend.
- **Mindestabdeckung (Abweichung, neu):** Die sichtbaren Winkel müssen mindestens **50 %** des
  Zielgewichts ausmachen, und mindestens ein Armwinkel muss dabei sein. Sonst ist die Pose nicht
  bewertbar (→ X). Beispiel: Beine außerhalb des Bildes, Arme sichtbar → wird bewertet; nur
  Rumpf sichtbar → X.
- **Abweichung:** Die ursprüngliche Beschreibung nannte nur „Arme höher gewichtet“. Die konkreten
  Gewichte 2/1/0,5 legt der Code fest.

## Urteil

Die Abweichung wird durch den Toleranzfaktor der Schwierigkeit geteilt und dann eingestuft:

| Abweichung (bei „normal“) | Urteil  | Punkte |
| ------------------------- | ------- | ------ |
| < 15°                     | PERFECT | 1000   |
| < 30°                     | SUPER   | 700    |
| < 45°                     | GOOD    | 400    |
| < 60°                     | OK      | 200    |
| sonst                     | X       | 0      |

| Schwierigkeit | Toleranzfaktor | Wirkung                        |
| ------------- | -------------- | ------------------------------ |
| leicht        | 1,3            | Schwellen ca. 30 % großzügiger |
| normal        | 1,0            |                                |
| schwer        | 0,8            | Schwellen 20 % strenger        |

## Punkte, Combo, Gold

- Punkte je Move = Grundpunkte × Combo-Multiplikator × Gold-Faktor.
- **Combo-Multiplikator:** `min(4, 1 + ⌊Combo / 5⌋)`, also x2 ab 5, x3 ab 10, x4 ab 15. Es zählt
  die Combo _vor_ dem aktuellen Move.
- **Combo-Regel (Abweichung, festgelegt):** PERFECT, SUPER und GOOD erhöhen die Combo um 1.
  **OK hält die Combo** (keine Erhöhung). **Nur X bricht sie ab.** Konstanten `COMBO_HOLD` und
  `COMBO_BREAK`, Funktion `nextCombo`.
- **Gold Moves** zählen 5-fach (`GOLD_FACTOR`), auch im Referenzmaximum.

## Sterne und Rang

- Die Sterne messen die Genauigkeit, nicht den Score: **Genauigkeitspunkte** je Move =
  Bewertungspunkte × Gold-Faktor, **ohne Combo-Multiplikator** (`accuracyPoints`). Der
  angezeigte Score behält die Combo.
- Referenzmaximum = alle gespielten Moves PERFECT, Gold 5-fach. **Per `seekTo` übersprungene Moves zählen nicht für die Sterne:** weder in
  den Genauigkeitspunkten noch im Referenzmaximum, sie werden also weder belohnt noch bestraft.
- Quote = Genauigkeitspunkte / Referenzmaximum, also 0–100 %. Sterne bei 20 / 35 / 50 / 65 / 80 %;
  **Megastar** ab 95 %. Anhaltspunkte: lauter SUPER ergibt 4 Sterne, lauter GOOD 2, lauter OK 1;
  5 Sterne braucht überwiegend PERFECT, Megastar fast nur PERFECT.
- **Warum ohne Combo (Befund N2):** Früher war die Quote Score / (alles PERFECT bei x2). Lange
  Combos erreichen x4, die Quote lag dann über 100 %, und schon eine Combo aus lauter GOOD kam auf
  4–5 Sterne. Der simulierte Spieler hatte in 14c-2 überall 5 Sterne, auch bei 60° Rauschen.
- **Kalibrierung** mit `bun run eval-demos --noise=… --miss=…` (vier Demos, 10 Seeds): bei 10–20°
  Rauschen Megastar (fast alles PERFECT), 30° 5 Sterne (rund 55 % PERFECT, Quote 0,83–0,88), 40°
  und 50° 4 Sterne (Quote 0,66–0,74), 60° 3 Sterne (Quote 0,56–0,59, kaum PERFECT); 10 % oder 20 %
  Ausfall ändern daran fast nichts. Das Rauschen des Simulators ist je Bild unabhängig, und der
  Scorer nimmt das beste Bild im Fenster; ein echter Spieler mit 60° Fehler stünde schlechter da.
  Ob sich die Stufen richtig anfühlen, zeigt erst der Gerätetest.
- Bereits gespeicherte Sterne bleiben stehen (kein Formatwechsel, keine Migration): Die Bibliothek
  merkt sich die besten Sterne als Maximum (`applyResult`), ein nach der alten Regel zu hoher Wert
  wird also erst durch ein gleich gutes Ergebnis wieder erreicht, nie abgesenkt.
- Rangtitel: 0 Sterne „NOCH ÜBEN“, dann „ANFÄNGER“, „GROOVER“, „TÄNZER“, „PROFI“,
  „SUPERSTAR“; Megastar „MEGASTAR“.

## Bewegungsmodus

Spielen ohne Kamera: Das Handy liegt in der Hand, DeviceMotion misst die Bewegungsintensität um
jeden Move. Logik in `src/lib/motion.ts`, Konstanten in `MOTION`.

- **Messgröße:** Betrag der linearen Beschleunigung (`event.acceleration`, m/s², ohne
  Schwerkraft). Fehlt sie, Ersatz aus `accelerationIncludingGravity` mit Hochpass: Die Schwerkraft
  wird per Tiefpass geschätzt (`gravityAlpha` 0,8) und abgezogen. Messungen mit fehlender Achse
  werden verworfen.
- **Zeitstempel:** Jede Messung bekommt beim Eintreffen die Spielzeit (`useAudioClock`), nie
  `event.timeStamp`, und nur während `playing`. Springt die Spielzeit zurück (Start, Neustart),
  leert der Aufrufer den Puffer (`MotionMeter.reset()`); „Weiter“ spult nicht zurück, Messungen
  von vor der Pause zählen also im selben Fenster weiter. Der Puffer hält höchstens 600 Messungen.
- **Fenster:** wie im Winkelmodus `move.timeMs ± MOVE_WINDOW_MS` (250 ms). Wert = Mittelwert des
  Betrags im Fenster. Weniger als `MOTION.minSamples` (3) Messungen → kein Wert → X; fehlende Daten
  zählen nie als 0.
- **Urteil** (`judgeIntensity`), Schwellen in m/s², mal Faktor je Schwierigkeit (leicht 0,7,
  normal 1, schwer 1,4), Gold-Moves zusätzlich × 1,25. Startwerte, am Gerät abzustimmen.

| Urteil  | normal                   | leicht   | schwer   |
| ------- | ------------------------ | -------- | -------- |
| PERFECT | ≥ 6                      | ≥ 4,2    | ≥ 8,4    |
| SUPER   | ≥ 4                      | ≥ 2,8    | ≥ 5,6    |
| GOOD    | ≥ 2,5                    | ≥ 1,75   | ≥ 3,5    |
| OK      | ≥ 1,2                    | ≥ 0,84   | ≥ 1,68   |
| X       | darunter, oder kein Wert | darunter | darunter |

- **Ablauf:** `Scorer.sample(t, null, intensityRating)` ersetzt den Winkelvergleich; die Funktion
  bekommt Move und Fenster (`fromMs`, `toMs`). Der `GameController` mit `motion`-Abhängigkeit wertet
  nur über die Uhr (höchstens alle `sampleMs`, kein Stall-Pfad); der Hinweis erscheint, wenn
  `bodyMissingMs` lang keine Sensormessung kam. Punkte, Combo, Gold und Sterne wie im Kameramodus.
- **Grenze:** Dauerhaftes Schütteln wird belohnt. Geprüft wird nur, ob um die Moves herum genug
  Bewegung ist, nicht welche Bewegung und nicht, ob sie im Takt liegt.
- **Highscore:** wird wie im Kameramodus gespeichert (gleicher Song, gleiches Feld, kein
  Formatwechsel). Ein Bewegungsmodus-Ergebnis kann also einen Kamera-Highscore überschreiben.

## Gelenk-Feedback (Etappe 18)

`analyzeRun` (`src/lib/feedback/analyze.ts`) vergleicht je Abschnitt die 2D-Winkel des Spielers mit
der Choreografie, nach Ausgleich einer gemeinsamen Verschiebung bis 250 ms. Deshalb gibt es kein
Feedback zum Timing. Als Schwachstelle zählt ein Abschnitt erst, wenn ein Gelenk deutlich stärker
abweicht, als es zwischen zwei Profis mit derselben Choreografie üblich ist.

Messung gegen AIST++ (`bun scripts/coach/eval-feedback.ts`), Ziel in Klammern:

| Prüfung                                                | Mocap          | durch den Tracker |
| ------------------------------------------------------ | -------------- | ----------------- |
| richtige gegen andere Choreografie, AUC (≥ 0,75)       | 0,785          | 0,740, verfehlt   |
| künstlicher Fehler von 30° als erstes genannt (≥ 80 %) | 72 %, verfehlt | 77,5 %, verfehlt  |
| Fehlalarm je Abschnitt                                 | 16,7 %         | 11,4 %            |

Folge: Die App sagt „größte Abweichung“, nie „falsch“. Im Spiel leuchten nur Gelenke, die passen
(`MatchGlow`, höchstens 25° Abstand); nicht passende werden nicht markiert. Ellbogen sind am
unzuverlässigsten.

Wiederholte Abschnitte: 96,6 % der bekannten Wiederholungen werden gefunden, 0,3 % der Paare sind
falsch. In gefilmten Tänzen werden Wiederholungen oft übersehen, gespiegelte immer.

## Simulierter Spieler

`src/lib/game/simulatedPlayer.ts` liefert die Winkel der Choreografie zur Zeit `t` mit
normalverteiltem Rauschen (`noiseDeg` = Standardabweichung in Grad) und einer Ausfallquote
(`missRate`, Anteil der Bilder ohne Pose). Mit festem Seed (`seededRandom`) reproduzierbar. Genutzt
in den Tests und im Dev-Simulationsmodus (`/play/<id>?sim=1&noise=10&miss=0.2`, nur mit dem
Dev-Server, im Produktions-Build nicht enthalten).

Richtwerte aus den Tests: 0° Rauschen → alles PERFECT; 25° → gemischte Urteile, kein X;
Ausfallquote 1 → alles X und der Hinweis „Wir sehen dich nicht“.

## Bekannte offene Punkte

- Die Kamera-Pipeline vor der Erkennung (Aufnahme bis Bildübergabe) ist nur ausgeglichen, wenn der
  Browser `captureTime` liefert; sonst steckt sie im globalen Latenz-Offset (Etappe 5).
