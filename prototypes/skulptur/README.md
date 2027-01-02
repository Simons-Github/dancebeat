# Prototyp „Skulptur + Chrom“

Entwurf für eine neue Oberfläche, getrennt von der App. Start, Üben, Tanz und Ergebnis sind eine
einzige 3D-Szene. Es gibt keine Kamera: Treffer und Fehler sind **simuliert**.

- Starten: `bunx vite --config prototypes/skulptur/vite.config.ts`, dann <http://localhost:5240>.
- Am Handy: `--host --port 5241` anhängen und `http://<LAN-IP>:5241` öffnen.
- `?stats` zeigt Messwerte, `?low` schaltet die einfachere Fassung ein.
- Externer Abruf: Die Schriften Modak und Figtree kommen von Google Fonts. Für die App müssten sie
  selbst gehostet und in `src/data/credits.ts` eingetragen werden.
