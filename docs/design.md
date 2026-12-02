# Design

Stil von Just Dance **nachempfunden**: keine Original-Assets, Logos, Fonts, Charaktere oder
Piktogramme. Alle Farben, Fonts und Animationskonstanten stehen in `src/theme.ts`.

## Grundstil

Y2K als „Gelee-Player“: die App ist ein glänzendes MP3-Gerät aus Gelee-Plastik mit Chrom,
Pixeldisplay und Strasssteinen. Die Songfarbe färbt das ganze Gerät und die Seite dahinter. Nur
der Spielbildschirm bleibt dunkel um das Kamerabild.

- **Farben:** Seite und Gerät sind Mischungen der Songfarbe mit Weiß, Text auf Gerät, Display und
  Tasten ist die Songfarbe fast schwarz abgedunkelt (`JELLY` in `src/theme.ts`). Text auf weißen
  Panels in `PLASTIC.ink` / `muted`. Spielbildschirm auf `NIGHT` mit `PAPER`.
- **Material** (Utilities in `src/styles.css`):
  - `plastic-shell`: Gelee-Gehäuse (Menü, Ergebnis, Leiste oben im Spiel).
  - `chrome-trim`: Chrom um Display, Disc-Fenster, Rad und Knöpfe.
  - `lcd`: hinterleuchtetes Pixeldisplay in der Songfarbe mit Zeilenraster.
  - `pixel-key`: eckige Taste mit fester Unterkante.
  - `candy`: Hauptbutton und aktiver Tab; `panel`: weißes Plastik für Textflächen.
- **Strass** (`Gems.tsx`): Herz, Stern und funkelnde Glanzpunkte (`GEM`), reine Dekoration, nie
  über dem Kamerabild.
- **Lesbarkeit:** `contrast.test.ts` prüft die Textfarben auf Seite, Gehäuse, Display und Tasten
  für alle Song-Paletten. Importierte Choreografien dürfen beliebige Farben mitbringen; Seite,
  Gehäuse und Panels sind dafür nicht garantiert.
- **Fokusring:** `--focus`, auf Hell Tinte, über dem Kamerabild Weiß.
- **Schrift:** Bricolage Grotesque für Titel, Buttons und Fließtext; Pixelify Sans
  (`font-pixel`, in `lcd` enthalten) nur im Display und im HUD. Beide selbst gehostet über
  `@fontsource-variable/…`. Bekannte Schwäche von Pixelify: die Ziffer 5 sieht wie ein S aus,
  die 2 ist klein leicht mit der 8 zu verwechseln.
- **Bewegung:** Beim Songwechsel wandert die alte Disc aus dem Fenster und die neue schiebt sich
  hinein (`DISC_EJECT`). Die Schrift im Display bewegt sich: hüpfende Noten, Pegelbalken, laufende
  Infozeile, der Titel tippt sich ein, blinkende Zeichen. Dazu drehen sich die gewählten Discs
  (`DISC_SPIN_SECONDS`) und die Glanzpunkte funkeln. Das ist bewusst mehr Daueranimation als die
  frühere Regel „ruhiges Menü“. Bei `prefers-reduced-motion` steht alles; nichts blinkt öfter als
  einmal pro Sekunde.
- Kurze, synthetisch erzeugte Soundeffekte (`src/lib/sfx.ts`): Menü-Klick, PERFECT, Gold Move,
  Countdown-Beep.
- Mobile-first, Hoch- und Querformat, große Touch-Flächen, Safe-Area-Insets beachten.

## Cover und Icons

- **Cover** (`SongCover`): holografische Disc (`DISC_HOLO`) in dunkler Mulde, in den Songfarben
  getönt, mit klarem Mittelstück. Der Titel steht im Display, nicht auf der Disc.
- **Icons** (`Y2KIcons.tsx`): Sterne in Chrom mit dunklem Rand (beim Megastar in Gold), Flammen
  mit Verlauf; aus: dunkle Umrisse (`ICON_OFF`).

## Menü

Das Menü ist ein einziges Gerät ohne App-Kopfzeile, mit eigenem Einstellungsknopf.

- **Hochformat** von oben: Schriftzug, Disc-Fenster mit Strass, Display (Titel, Infozeile, Tempo,
  Schwierigkeit, Sterne), rundes Rad (Mitte „Los geht's“, links und rechts voriger und nächster
  Song, oben hinzufügen, unten bearbeiten), unten das Disc-Regal.
- **Querformat:** links Schriftzug und Display, rechts die Disc; unten eine Tastenreihe
  (voriger Song, „Los geht's“, nächster Song), daneben Regal, hinzufügen und bearbeiten.

Das Regal ist die Songliste (`SongTile`, Mini-Discs, nur dieser Bereich scrollt). Titel, Künstler,
Tempo, Schwierigkeit, Sterne und Highscore jeder Disc sind für Screenreader da; sichtbar stehen
sie für den gewählten Song im Display.

## Gameplay-Screen

- Gespiegeltes Vollbild-Kamerabild mit leichtem Farbfilter in Songfarbe (ca. 20 %) und Vignette.
  Halbtransparentes Skelett-Overlay des Spielers (abschaltbar).
- **Piktoleiste:** stark abgerundete, halbtransparente weiße oder songfarbene Leiste am oberen
  Rand mit kleinem Dreieck als Zielmarke. Gefüllte Silhouetten (wie der Coach, mit dunklem Rand)
  laufen von rechts zur Marke, blitzen dort weiß auf und verblassen. Körper in Songfarbe, gebogene
  Bewegungspfeile (höchstens zwei, vom Rumpf weg) in der Zweitfarbe mit dunkler Kontur. Piktogramme
  werden automatisch aus den Landmarks des Moves gezeichnet.
- **Gold Moves:** Piktogramm komplett golden mit goldenem Rand und Halo (breitere, durchscheinende Silhouette dahinter),
  Partikel-Effekt um den Spieler, großer Schriftzug „GOLD MOVE“; bei Erfolg „YEAH!“ mit
  Sternenexplosion, bei Misserfolg rotes „X“.
- **Wertungs-Popups** (PERFECT, SUPER, GOOD, OK, X): große animierte Schriftzüge, die aufsteigen
  und ausblenden. Farben: `RATING_COLORS`.
- Oben eine Gelee-Leiste mit einem deckenden Pixeldisplay (Score, Combo, Sternleiste, ohne
  Unschärfe über dem Video) und eckiger Pausetaste. Die Piktoleiste hat einen Rand in Songfarbe.
  Coach-Silhouette (gefüllt, Verlauf in Songfarbe, heller Rand,
  Glow; Maße in `COACH`) in der linken unteren Ecke, flüssig aus Landmarks bzw. Winkeln interpoliert. Bei YouTube-Songs sitzt
  dort der sichtbare YouTube-Player (Box `max(200px, …)` in der rechten unteren Ecke, also mindestens 200 × 200 px, Vorgabe der YouTube-API).
- Dezenter Beat-Puls am Rand. Countdown 3-2-1, Pause-Button. Kein Scrollen.

## Ergebnis-Screen

Das Ergebnis ist derselbe Player: Songtitel, großes Display mit Rangtitel zwischen Noten,
hochzählender Punktzahl, nacheinander poppenden Sternen (Megastar als großer goldener Stern) und
goldenem „Neuer Highscore!“; darunter die Anzahl PERFECT/SUPER/GOOD/OK/X in `RATING_COLORS` auf
dunklem Feld, längste Combo und die Tasten „Nochmal“ und „Anderer Song“. Konfetti ab 5 Sternen.
Zeiten und Konfetti: `RESULT` und `CONFETTI` in `src/theme.ts`. Bei `prefers-reduced-motion` steht
der Endstand sofort da, ohne Konfetti. Im Querformat zwei Spalten.
