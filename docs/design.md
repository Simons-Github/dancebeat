# Design

Stil von Just Dance **nachempfunden**: keine Original-Assets, Logos, Fonts, Charaktere oder
Piktogramme. Alle Farben, Fonts und Animationskonstanten stehen in `src/theme.ts`.

## Grundstil: Skulptur + Chrom

Die Figur tanzt vor dem riesigen Songtitel, und besonders gute Moves werfen flüssiges Chrom aus. Dieselbe 3D-Szene
begleitet durch die App: Im Menü steht die Figur vor dem bildfüllenden Songtitel, beim Üben
zeigen Bänder voraus, im Spiel schießt bei PERFECT und Gold Moves kurz Chrom aus den Händen, und im
Ergebnis steht der Tanz als Skulptur. Alles andere bleibt ruhig und flach.

- **Fläche:** eine kräftige Farbe pro Song (`SCULPTURE_SCENES`), zur Mitte hin aufgehellt
  (`stage-page`); die Ränder behalten die volle Farbe. Sie weicht bewusst vom Farbton der Figur ab. Für eigene Songs leitet `sceneOf` (`src/lib/sculpture/palette.ts`) die
  Farben aus Akzent- und Zweitfarbe ab.
- **Text** in dunklem Violett (`SCULPTURE.ink`), Hauptaktion in `SCULPTURE.deep` mit weißer Schrift,
  alles Weitere auf Weiß. `contrast.test.ts` prüft Text, Nebentext und Hauptknopf auf jeder Seite
  (Text mindestens 4,5:1), auch für abgeleitete Farben.
- **Formen:** Pillen und Kreise ohne Schatten und ohne Glanz; Textflächen sind weiße Karten. Glanz
  und Tiefe gehören allein der 3D-Szene.
- **Material** (Utilities in `src/styles.css`): `btn-deep`, `btn-light` (auch als Button-Varianten
  `deep` und `light`), `candy` (aktiv, Hauptaktion), `panel` und `lcd` (weiße Karte), `pixel-key`
  (weiße Taste), `plastic-shell` (aufgehellte Fläche über der Seite), `text-outline` (helle Schrift
  mit dunkler Kontur). Ein Teil der Namen stammt noch aus dem früheren Player-Design.
- **Schrift:** Bricolage Grotesque, als `font-title` schmal und fett, auch im großen Titel.
  Selbst gehostet.
- **Bewegung:** Auslöser ist immer der Tanz oder eine Eingabe. Bei `prefers-reduced-motion` stehen
  Figur (bis auf das Blinzeln) und Band still, und die Kamera schneidet nicht.
- Kurze, synthetisch erzeugte Soundeffekte (`src/lib/sfx.ts`): Menü-Klick, PERFECT, Gold Move,
  Countdown-Beep.
- Mobile-first, Hoch- und Querformat, große Touch-Flächen, Safe-Area-Insets beachten.

## App-Icon

Der Kopf der Tänzerin: violette Haarknoten, Chrombrille, Chromjacke auf Gelb (`#FFC400`), ohne Schrift.
Vorlage ist `scripts/icon/icon.png`; `python3 scripts/icon/build.py` (braucht Pillow) erzeugt daraus alle Größen in
`public/`. Das Tab-Icon zeigt nur den Kopf, damit es bei 16 px erkennbar bleibt.

## Titelbühne

- `TitleWall` (`src/components/sculpture/TitleWall.tsx`): Der Songtitel steht so groß wie möglich
  hinter der Figur, im Querformat in höchstens zwei, im Hochformat in höchstens drei Zeilen. Er ist
  normaler Text unter der durchsichtigen Leinwand der 3D-Szene.
- **Ton in Ton** (`SCULPTURE.wall.tone`): kräftig genug zum Lesen, aber schwächer als die Figur, die
  immer den stärksten Kontrast im Bild hat. Sie darf Buchstaben verdecken; der volle Titel steht
  deshalb auf jedem Screen zusätzlich als Text.
- Am Boden liegt kein Objekt, nur der Schatten in einem dunklen Ton der Seitenfarbe.
- **Im Spiel** steht der Titel nur im Intro da, danach gehört die Fläche den Wertungen (siehe unten). Bei einem
  getroffenen Gold Move leuchtet er so lange in Chrom auf, wie das Chrom aus den Händen fließt. Im
  Replay bleibt er stehen und wird bei Gold Moves ebenfalls zu Chrom. Beim Üben fehlt er.

## Kameraschnitte

Planung als reine Funktionen in `src/lib/sculpture/cuts.ts`, die Einstellungen in `stage.ts`.
Solange Moves nachzumachen sind, bleibt die Kamera vorn.

- **Intro:** von oben, von unten, nah, seitlich, jeweils auf den Beat; spätestens 2,6 s vor dem ersten
  Move wieder vorn. Zu kurze Intros werden nicht geschnitten.
- **Gold Move:** nach einem Treffer kurz von unten, fast frontal, damit die Figur lesbar bleibt;
  0,2 s vor dem nächsten Move zurück. Folgt der zu dicht, entfällt der Schnitt.
- **Replay:** der ganze Tanz im Wechsel von ein und zwei Takten, Gold Moves von unten.

## Chromband

- Im Spiel ist es eine Belohnung: Es erscheint nur bei PERFECT und Gold Moves, bleibt 1,5 bzw. 2,3 s
  und zerfällt in Tropfen (`SCULPTURE.burst`). Folgt rechtzeitig der nächste, fließt es weiter.

- **Breite und Glanz folgen der Wertung** (`DanceQuality`): PERFECT macht es breit und voll, ein
  verpasster Move dünn und matt. Es ist also ein Protokoll des Tanzes, keine Dekoration.
- Gold Moves und PERFECT lassen Chromtropfen aus den Händen springen.
- Auf langsamen Geräten wird das Band gröber und Schatten und Auflösung fallen weg (`simplify`).

## Menü

Die Figur tanzt den lebhaftesten Teil des Songs vor dem Titel, fast auf Augenhöhe gesehen. Gewechselt wird durch Wischen oder über die Cover der
Songliste (`SongTile`; Details dort für Screenreader). Ein Cover zeigt Seitenfarbe, Titel und die Figur in
der Pose des ersten Gold Moves. Die 3D-Szene des Menüs zeichnet die Cover nacheinander in den Pausen
(`src/lib/sculpture/covers.ts`, `SculptureStage.portrait`) und hält sie im Speicher; ohne 3D-Posen oder
WebGL bleiben Farbe und Titel. Unten: Künstler,
Tempo, Stufe, Sterne, Highscore, „Üben“ und „Los geht's“. Oben: hinzufügen und Einstellungen.
Lange Titel werden gekürzt; der volle Titel steht im Bearbeiten-Dialog und für Screenreader.
Songs ohne 3D-Posen und Geräte ohne WebGL zeigen den einfachen Coach und den Titel als Text.

Bis zum ersten Highscore steht unten ein Satz zum Spiel und daneben „Demo ansehen“: eine halbe Minute
Spiel mit Wertungen, Chromband und Skulptur, ohne Kamera. Die Figur erscheint, bevor Musik geladen
ist; ab dem ersten Tippen läuft der Song, zu dem sie tanzt. Oben schaltet der Lautsprecher ihn stumm.

## Song hinzufügen

Zwei Schritte. Der erste ist eine einzige Frage auf der Bühne („Woher kommt die Musik?“): vier große
Kacheln für Datei, YouTube, Spotify und Tanzvideo, darüber steht die Figur vor „Dein Song“. Der seltene
direkte Link auf eine Audiodatei ist ein Textknopf daneben. Der zweite Schritt zeigt nur, was diese Quelle braucht;
Künstler, Schwierigkeit und Herkunft der Choreografie stehen mit Vorgaben unter „Mehr Optionen“.
Zurück behält die Eingaben. „Hinzufügen“ bleibt beim Scrollen sichtbar.

## Aufstellhilfe

Ein Bild statt einer Anleitung: Die Figur steht von Kopf bis Fuß zwischen den Ecken eines Suchers
(`StandGuide`), darunter drei kurze Sätze, „Kamera starten“ und „Ohne Kamera spielen“.
Externe Musikquellen werden im Datenschutzhinweis darunter weiterhin genannt.

## Gameplay-Screen

- Gespiegeltes Vollbild-Kamerabild mit leichtem Farbfilter in Songfarbe (ca. 20 %) und Vignette.
  Halbtransparentes Skelett-Overlay des Spielers (abschaltbar).
- **Piktoleiste:** stark abgerundete, halbtransparente weiße oder songfarbene Leiste am oberen
  Rand mit kleinem Dreieck als Zielmarke. Gefüllte Silhouetten (wie der Coach, mit dunklem Rand)
  laufen von rechts zur Marke, blitzen dort weiß auf und verblassen. Körper in Songfarbe, gebogene
  Bewegungspfeile (höchstens zwei, vom Rumpf weg) in der Zweitfarbe mit dunkler Kontur. Piktogramme
  werden automatisch aus den Landmarks des Moves gezeichnet. Vorschau 4 s, in schmalen Leisten
  (Hochformat) mindestens 2,5 s, damit sich die Figuren nicht überlappen (`previewFor`).
- **Gold Moves:** Piktogramm komplett golden mit goldenem Rand und Halo (breitere, durchscheinende Silhouette dahinter),
  Partikel-Effekt um den Spieler, großer Schriftzug „GOLD MOVE“; bei Erfolg „YEAH!“ mit
  Sternenexplosion, bei Misserfolg rotes „X“.
- **Wertungen auf der 3D-Bühne** (`RatingWall`): Das Wort steht bildschirmbreit hinter der Figur, lesbar
  aus drei Metern und ohne sie zu verdecken. PERFECT ist weiß, alles andere im Ton des Titels. Bei einem getroffenen
  Gold Move leuchtet stattdessen der Titel in Chrom; so lange bleibt das Wort der nächsten Moves weg.
- **Wertungs-Popups** ohne 3D-Bühne (PERFECT, SUPER, GOOD, OK, X): große animierte Schriftzüge, die aufsteigen
  und ausblenden. Farben: `RATING_COLORS`.
- Oben Score, Combo und Sterne direkt auf der Seitenfarbe (ohne Bühne auf einer weißen Karte), rechts
  die runde Pausetaste. Auf der 3D-Bühne steht die Combo groß unten in der Ecke (`ComboCount`), außer bei YouTube, wo der
  Player den Platz braucht. Ohne Bühne: Coach-Silhouette (gefüllt, Verlauf in Songfarbe, heller Rand,
  Glow; Maße in `COACH`) in der linken unteren Ecke, flüssig aus Landmarks bzw. Winkeln interpoliert. Bei YouTube-Songs sitzt
  dort der sichtbare YouTube-Player (Box `max(200px, …)` in der rechten unteren Ecke, also mindestens 200 × 200 px, Vorgabe der YouTube-API).
- Dezenter Beat-Puls am Rand. Countdown 3-2-1, Pause-Button. Kein Scrollen.

## 3D-Coach und Bühne (Etappe 18)

- Y2K-Tänzerin („Chrome Pop“): zwei Haarknoten mit bunten Clips und Strähnen, kleine eckige
  Brille, Creolen, kurze Chrom-Pufferjacke, schwarzes Crop-Top, weite Cargohose, Plateau-Sneaker.
  Die Farben sind ins Modell gemalt; alles Violette (Besätze, Hose, Haarsträhnen, Iris, Brille,
  Sohlen) folgt der Akzentfarbe des Songs.
- Gesicht: Die Figur blinzelt und strahlt kurz bei „PERFECT“ und getroffenen Gold Moves.
- Ersatzfigur, falls das Modell nicht lädt: die Spielzeugfigur mit Kopfhörern und Hoodie.
- Spiel: Coach groß auf der Seitenfarbe, Kamerabild als Karte unten links (im
  Querformat rechts). Abschaltbar mit „3D-Bühne“; dann gilt das Layout oben mit Vollbildkamera und
  auf Wunsch Tanzvideo.
- Üben: Die Bänder zeigen, wohin die Hände gleich gehen. Ziehen dreht die Figur, Doppeltippen stellt
  sie wieder nach vorn. Bedienfeld unten oder rechts.
- Replay: zuerst die eigene Bewegung als geschnittenes Live-Video (`ReplayShow`). „Mit Coach
  vergleichen“ öffnet zwei Figuren nebeneinander auf der einfachen Bühne; „Du“ ist dort weiß. Ohne
  3D-Posen der Runde gibt es nur den Vergleich.
- Screens blenden kurz über (View Transitions), nicht bei reduzierter Bewegung.

## Ergebnis-Screen

Die Figur versinkt, aus dem Band wächst die Skulptur: die am besten getanzten 25 Sekunden
(`bestSection`), bei kürzeren Songs der ganze Tanz. Sie lässt sich drehen. Dahinter zählen die
Punkte bildschirmbreit hoch. Darunter, im Querformat links und rechts davon: Rangtitel, Punkte als Text, nacheinander poppende Sterne (Megastar golden), „Neuer Highscore!“,
ein Balken mit dem Anteil je Wertung, die Anzahlen und die längste Combo. „Poster“ zeichnet die Skulptur so, wie sie gerade steht,
mit Titel und Punkten als PNG: am Handy über das Teilen-Menü, sonst als Download. Die App lädt dabei
nichts hoch. Konfetti ab 5 Sternen. Zeiten: `RESULT`, `CONFETTI`. Bei `prefers-reduced-motion` steht
der Endstand sofort da. Ohne 3D-Posen fehlt nur die Skulptur.
