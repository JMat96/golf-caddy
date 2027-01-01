# Golf caddy

A golf app for Android that runs from a web page and works with no signal. It does what I used 18Birdies for (yardages, hole maps, scorecard) and adds the bits Shot Scope doesn't do.

- **Yardages** to the front, middle and back, from GPS
- **Club and target advice**, from my own carries and misses against each hole's trouble
- **Shot tagging**: strike, penalty and where it finished, which the advice then learns from
- **Competition mode**: hides live advice, which Rule 4.3a bans during a round
- **Doubles tracker**: what caused each one, and whether it was a bad swing or a bad choice
- **Strokes gained**, from shots logged with one tap or copied in from Shot Scope afterwards
- **Handicap**: works one out from full nines and 18s (best 8 of the last 20). It's an estimate, not the official one
- **Stats**: fairways, greens, putts, par saves, penalties, trends and how each hole plays. Past rounds can be added by hand

Rounds are stored only on the phone. Use Bag > Save a copy for backups.

## The files

| File | What it does |
|---|---|
| `core.js` | All the golf maths. Start here if you're reading the code. |
| `app.js` | The screens and buttons |
| `map.js` | Draws the hole and handles dragging and pinching |
| `osm.js` | Downloads courses from OpenStreetMap |
| `poulton.js` | Poulton Park's map, built in |
| `demo.js` | A made-up course for testing |
| `sw.js` | Offline copy. **Change `VERSION` in it every time you change a file**, or phones keep the old one. |
| `test.mjs` | Checks the maths: `node test.mjs` |

No build step and nothing to install. To run it on a PC: `python -m http.server`, then open http://localhost:8000.

## How the advice works

For each club it tries nine aim lines and plays 160 shots along each, using that club's carry, usual miss and spread. Each finish is scored by how many strokes it normally takes to hole out from there. The cheapest option wins, with trouble counting for a bit extra: 0.5 of a shot times the chance of it on Balanced, 1.2 on Play safe, nothing on Attack.

## How it learns

`learn()` in `core.js` blends the Bag numbers with tagged shots from finished rounds. The Bag numbers count as 10 shots, so real results lead after about 10 with a club. Shots logged while planning, not from GPS, are never used. Wind and temperature are taken out of each shot first, so a round in a gale doesn't shorten your clubs.

## What's a guess

- Shot spread for each club, and 1 in 20 full shots being fat or thin, until there are tagged shots to learn from
- 45% of full shots from trees hitting a branch
- The handicap baseline: PGA Tour averages stretched to my handicap
- Wind: 1% shorter per mph into you, 0.5% longer per mph behind, and a rough sideways push
- Temperature: about 0.185% of carry per °C away from 20°C, from Andrew Rice's Trackman tests
- Slope is ignored

## Credits

Map data © OpenStreetMap contributors (ODbL). Aerial photos: Esri, Maxar, Earthstar Geographics. Tour averages after Mark Broadie. Font: Barlow Condensed (see FONT-LICENSE.txt).
