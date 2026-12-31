# Golf caddy

A golf app for Android that runs from a web page and works with no signal. It does what I used 18Birdies for (yardages, hole maps, scorecard) and adds the bits Shot Scope doesn't do.

- **Yardages** to the front, middle and back, from GPS
- **Club and target advice**, from my own carries and misses against each hole's trouble
- **Doubles tracker**: what caused each one, and whether it was a bad swing or a bad choice
- **Strokes gained**, from shots logged with one tap or copied in from Shot Scope afterwards

Rounds are stored only on the phone. Use Bag > Save a copy for backups.

## The files

| File | What it does |
|---|---|
| `core.js` | All the golf maths. Start here if you're reading the code. |
| `app.js` | The screens and buttons |
| `map.js` | Draws the hole and handles dragging and pinching |
| `osm.js` | Downloads courses from OpenStreetMap |
| `demo.js` | A made-up course for testing |
| `sw.js` | Offline copy. **Change `VERSION` in it every time you change a file**, or phones keep the old one. |
| `test.mjs` | Checks the maths: `node test.mjs` |

No build step and nothing to install. To run it on a PC: `python -m http.server`, then open http://localhost:8000.

## How the advice works

For each club it tries nine aim lines and plays 160 shots along each, using that club's carry, usual miss and spread. Each finish is scored by how many strokes it normally takes to hole out from there. The cheapest option wins, and near-ties go to the one with less trouble.

## What's a guess

- Shot spread for each club, and the 8 in 160 fat shots
- 45% of full shots from trees hitting a branch
- The handicap baseline: PGA Tour averages stretched to my handicap
- Wind and slope are ignored

## Credits

Map data © OpenStreetMap contributors (ODbL). Aerial photos: Esri, Maxar, Earthstar Geographics. Tour averages after Mark Broadie. Font: Barlow Condensed (see FONT-LICENSE.txt).
