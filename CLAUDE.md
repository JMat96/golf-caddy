# Golf caddy: notes for Claude

A golf app for Android that runs from a web page and works with no signal. `README.md` covers the features, what each file does and how the advice works. Read it first.

Live at https://jmat96.github.io/golf-caddy/. Pushing to `main` publishes it in about a minute, so `main` has to work.

## Every time you change something

1. `git pull` first. Changes are also made from Claude chats.
2. Make the change.
3. Run `node test.mjs`. It must end with "all tests passed". Add a test if you changed any golf maths.
4. Put `VERSION` in `sw.js` up by one. Without this, phones keep the old version.
5. If you added a file the app loads, add it to `FILES` in `sw.js`, or it won't work offline.
6. Look at the change at phone size, 411 x 784. The hole screen must fit without scrolling.
7. Say in plain English what changed, and in which file and function. The phone needs refreshing twice to pick it up.

To run it on a PC: `python -m http.server`, then open http://localhost:8000.

## Rules that must not break

**Competition mode.** Rule 4.3a bans a device from recommending a club or line based on where the ball is during a round.

- When `comp()` is true, never call `C.caddy()` once the round has started, and never show a club, target or aim. That includes hints, such as a pre-selected club or a shot pattern on the map.
- Allowed: distances, hazard carries, forecast weather, logging shots, and the plan made before the round.
- The plan and carries are fixed at the start. A new forecast must not change them.
- If you aren't sure something is legal, leave it out of competition mode and ask.

**Saved rounds.** Everything lives in this phone's `localStorage`, under keys starting `gc.`, and there's no server copy.

- Never delete or rename saved data without bringing old data up to date. `tidySaved()` in `app.js` does that, and runs at start-up and after loading a backup.
- Anything new worth keeping has to go in `actions.backup` and the restore code too.
- Loading a backup adds rounds. It never removes any.

**This repo is public.** Don't commit keys, passwords, backups or exported shots.

## Poulton Park

- It plays nine greens twice off different tees, so holes 1 and 10 share a green, and so on.
- The card (`POULTON_TEES` in `osm.js`) is from the club's own scorecard. Other golf sites show an old one. **The 8th is a par 4 and the 17th is a par 5.** Don't "correct" them.
- Yellow is the usual tee: 5,455 yards, par 69, rating 67.6, slope 127.
- The Red ratings are ladies' ratings, so they're left out of the handicap.
- OpenStreetMap has no hole numbers here, so `P` in `osm.js` sets the order. The 11th, 13th and 17th tees aren't mapped. `teeSpot()` steps back to the card yardage instead, unless a tee has been placed by hand.
- Birchwood next door is on the same map data. `onlyThisCourse()` leaves it out.
- `corridor` is 25 yards because the holes are tight and few of the trees are mapped. Loosening it makes the advice aim at other fairways.

## How the numbers work

- Distances are yards, temperatures are Celsius, first putts are feet. Map points are `[x, y]` in yards from the course centre.
- Shots with `sim: true` were planned on screen, not hit. Never learn from them.
- The demo course has the id `way-1`. It never counts in stats or the handicap.
- The handicap is an estimate. Nine-hole scores use an approximation, and the code says where. Don't present it as official.
- The expected-strokes table is for a tour player, stretched to fit a handicap. It's an estimate too.

## Style

- Plain HTML, CSS and JavaScript. No framework, no build step, nothing to install. Ask before changing that.
- Golf maths goes in `core.js`, with no screen code, so the tests can check it. Screens go in `app.js`.
- Buttons use `data-act="name"`, which runs `actions.name`.
- Put anything typed in or downloaded through `esc()` before it goes into HTML.
- Show data over time as line graphs, not bar charts.
- Light theme only, with big numbers and big buttons. It gets used in sunshine with cold hands.
- Short, plain wording in British English. Keep code comments short, and say why rather than what.

## Map and weather services

OpenStreetMap's servers and Open-Meteo are free and shared. Don't call them in loops or from tests, and don't retry quickly after a failure. Use fake replies for testing.
