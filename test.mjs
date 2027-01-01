// Run with: node test.mjs
import assert from "node:assert";
import * as c from "./core.js";
import { parseCourse, isPoulton, toText, fromText, applyTee, upgradePoulton, POULTON_TEES } from "./osm.js";
import { POULTON_MAP, POULTON_SHAPES } from "./poulton.js";
import { DEMO, demoElements } from "./demo.js";
const near = (a, b, tol, what) => assert(Math.abs(a - b) <= tol, `${what}: got ${a}, wanted ${b}`);
const o = { lat: 53.4, lon: -2.6 };
// one nautical mile of latitude (1/60 degree) is about 2027 yards at this latitude
near(c.dist([0, 0], c.toXY(53.4 + 1 / 60, -2.6, o)), 2029, 4, "north distance");
near(c.dist([0, 0], c.toXY(53.4, -2.59, o)), 726, 4, "east distance");
const back = c.toXY(...Object.values(c.toLatLon([123, -45], o)), o); near(back[0], 123, 0.01, "round trip");
const sq = [[-10, 90], [10, 90], [10, 110], [-10, 110]], y = c.yardages([0, 0], { green: sq });
near(y.front, 90, 0.01, "front"); near(y.middle, 100, 0.01, "middle"); near(y.back, 110, 0.01, "back");
assert(c.beside([[0, 0], [0, 100]], [5, 50]).right > 0 && c.beside([[0, 0], [0, 100]], [-5, 50]).right < 0, "right is right");
// strokes gained always adds up to expected score minus actual score
const h = { par: 4, score: 6, putts: 2, firstPutt: 20, shots: [{ d: 380, lie: "tee" }, { d: 170, lie: "trees", pen: 1 }, { d: 60, lie: "fairway" }] };
near(c.strokesGained(h, 12).reduce((a, b) => a + b), c.expected("tee", 380, 12) - 6, 1e-9, "SG adds up");
assert.equal(c.strokesGained({ ...h, score: 7 }, 12), null, "mismatched score is refused");
// demo course
const course = parseCourse(demoElements(), DEMO), H = (n) => course.holes[n - 1];
assert.equal(course.holes.length, 18); assert(course.holes.every((x) => x.line && x.green), "every hole has a line and green"); assert(course.boundary);
near(c.dist(H(1).line[0], c.pin(H(1))), 351, 3, "hole 1 length");
assert.equal(c.lieAt(course, H(1), [0, 351]), "green"); assert.equal(c.lieAt(course, H(1), [-9 , 218]), "fairway"); assert.equal(c.lieAt(course, H(1), [50, 200]), "trees"); assert.equal(c.lieAt(course, H(1), [-60, 200]), "ob"); assert.equal(c.lieAt(course, H(4), [630, 250]), "trees", "hole 7's fairway is not safe from hole 4");
const show = (n, from, lie, extra = {}) => { const t = performance.now(), r = c.caddy({ course, hole: H(n), from, lie, bag: c.DEFAULT_BAG, hcp: 12, winter: true, ...extra }), ms = performance.now() - t;
  const f = (x) => `${x.club} off ${x.off.toFixed(0)} cost ${x.cost.toFixed(2)} good ${(x.good * 100).toFixed(0)}% ob ${(x.ob * 100).toFixed(0)} wet ${(x.water * 100).toFixed(0)} trees ${(x.trees * 100).toFixed(0)} leaves ${x.left.toFixed(0)}`;
  console.log(`hole ${n} from ${c.dist(from, c.pin(H(n))).toFixed(0)} ${lie}: ${f(r.best)}  [${ms.toFixed(0)}ms]`); r.others.forEach((x) => console.log("     ", f(x))); return r; };
show(1, H(1).line[0], "tee"); show(2, H(2).line[0], "tee"); show(3, H(3).line[0], "tee"); show(7, H(7).line[0], "tee"); show(7, [630, 235], "fairway"); show(1, [0, 300], "rough"); show(1, [0, 335], "rough"); show(3, [210, 230], "fairway"); show(3, [255, 230], "trees");
// a left-pulling club should be aimed right
const l = c.caddy({ course: { ...course, areas: course.areas.filter((a) => a.kind === "green"), boundary: null }, hole: H(2), from: H(2).line[0], lie: "tee", hcp: 12, winter: false, bag: [{ name: "X", carry: 150, bias: -12, spread: 4 }] });
assert(l.best.off > 3, "aims right for a left miss"); 
// ---- wind, pin, hazards, learning ----
const north = c.windOn({ mph: 10, from: 0 }, [0, 0], [0, 100]); near(north.length, 0.9, 1e-9, "10 mph into you"); near(north.across, 0, 1e-9, "no cross");
assert(c.windOn({ mph: 10, from: 270 }, [0, 0], [0, 100]).across > 9.9, "a west wind blows a northward shot right");
near(c.windOn({ mph: 10, from: 180 }, [0, 0], [0, 100]).length, 1.05, 1e-9, "10 mph behind");
near(c.pinSpot({ green: sq }, [0, 0], "front")[1], 94, 0.01, "front pin");
const hz = c.hazardsAhead(course, H(1), H(1).line[0]); assert(hz.some((z) => z.kind === "Bunker" && z.side === "right"), "sees the right bunker");
assert(c.hazardsAhead(course, H(7), [630, 200]).some((z) => z.kind === "Stream"), "sees the stream");
const wOpt = (wind) => c.caddy({ course, hole: H(2), from: H(2).line[0], lie: "tee", bag: c.DEFAULT_BAG, hcp: 12, winter: false, wind });
console.log("150 par 3, still:", wOpt(null).best.club, "| 15 into:", wOpt({ mph: 15, from: 180 }).best.club, "| 15 behind:", wOpt({ mph: 15, from: 0 }).best.club, "| 15 L to R: off", wOpt({ mph: 15, from: 90 }).best.off.toFixed(0));
const st = (style) => c.caddy({ course, hole: H(7), from: H(7).line[0], lie: "tee", bag: c.DEFAULT_BAG, hcp: 12, winter: false, style }).best; const S1 = st("safe"), A1 = st("attack");
console.log("hole 7 safe:", S1.club, S1.trouble.toFixed(2), "attack:", A1.club, A1.trouble.toFixed(2)); assert(S1.trouble <= A1.trouble && A1.cost <= S1.cost, "safe is safer, attack is cheaper on average");
// 30 shots finishing 170 out and 12 right of the aim should pull the 7-iron that way
const P = { lat: 53.4, lon: -2.6 }, mk = (x, y) => c.toLatLon([x, y], P), shot = (extra) => ({ club: "7-iron", lie: "fairway", pen: 0, full: true, strike: "Good", pos: P, aim: mk(0, 160), ...extra });
const rd = { winter: false, holes: Array.from({ length: 30 }, () => ({ shots: [shot()], end: mk(12, 170) })) }, L = c.learn(c.DEFAULT_BAG, c.results([rd])), seven = L.clubs.find((b) => b.name === "7-iron");
near(seven.bias, (10 * 1 + 30 * 12) / 40, 0.05, "learns the miss"); near(seven.carry, (10 * 158 + 30 * (Math.hypot(12, 170) - 5)) / 40, 0.05, "learns the carry"); assert(L.duffs < 0.05);
assert.equal(c.results([{ holes: [{ shots: [shot({ sim: true })], end: mk(0, 9) }] }]).length, 0, "ignores planned shots");
assert.equal(c.learn(c.DEFAULT_BAG, []).clubs[0].carry, 226, "no shots, no change");
// the same 7-iron hit into the wind, downwind and across it should teach the same still-air numbers
const windy = (wind, x, y) => c.learn(c.DEFAULT_BAG, c.results([{ winter: false, holes: Array.from({ length: 30 }, () => ({ shots: [shot({ wind: { temp: 20, ...wind } })], end: mk(x, y) })) }])).clubs.find((b) => b.name === "7-iron");
near(windy({ mph: 15, from: 0 }, 0, 158 * 0.85 + 5).carry, 158, 0.1, "a headwind isn't learned as a short carry"); near(windy({ mph: 15, from: 180 }, 0, 158 * 1.075 + 5).carry, 158, 0.1, "nor a tailwind as a long one");
near(windy({ mph: 10, from: 270 }, 1 + 158 * 0.075, 163).bias, 1, 0.1, "nor a crosswind as a miss");
// ---- temperature ----
near(226 * (1 - c.conditionsFactor(20 - 10 / 1.8, false)), 2.3, 0.3, "driver loses 2 to 2.5 yards per 10F"); near(124 * (1 - c.conditionsFactor(20 - 10 / 1.8, false)), 1.3, 0.1, "wedge loses 1.3 yards per 10F");
near(c.conditionsFactor(undefined, true), 0.953, 0.001, "winter with no forecast is still about 5%"); assert.equal(c.conditionsFactor(null, false), 1);
console.log("150 par 3 at 30C:", c.caddy({ course, hole: H(2), from: H(2).line[0], lie: "tee", bag: c.DEFAULT_BAG, hcp: 12, temp: 30 }).best.club, "| at 0C:", c.caddy({ course, hole: H(2), from: H(2).line[0], lie: "tee", bag: c.DEFAULT_BAG, hcp: 12, temp: 0 }).best.club);
// ---- Poulton Park: hole order added to a map with no hole numbers ----
const PG = { type: "way", osm: 7, name: "Poulton Golf Club", lat: 53.4219, lon: -2.55785 }, ring = (lat, lon, r) => Array.from({ length: 13 }, (_, i) => c.toLatLon([r * Math.cos(i * 0.5236), r * Math.sin(i * 0.5236)], { lat, lon }));
const greensAt = [[53.42011, -2.55317], [53.42106, -2.55156], [53.42342, -2.55701], [53.42353, -2.56253], [53.42335, -2.56727], [53.4237, -2.5638], [53.42369, -2.55753], [53.42181, -2.55162], [53.4203, -2.5493]];
const pp = parseCourse([{ type: "way", id: 7, tags: {}, geometry: [[53.4195, -2.5485], [53.4195, -2.568], [53.425, -2.568], [53.425, -2.5485], [53.4195, -2.5485]].map(([lat, lon]) => ({ lat, lon })) },
  ...greensAt.map(([a, b], i) => ({ type: "way", id: 20 + i, tags: { golf: "green" }, geometry: ring(a, b, 11) })), { type: "way", id: 99, tags: { golf: "green" }, geometry: ring(53.41925, -2.54428, 11) }], PG);
assert(isPoulton(pp) && !isPoulton(course)); assert.equal(pp.corridor, 25); assert.equal(pp.areas.length, 9, "Birchwood's green is left out");
assert(pp.holes.every((h) => h.line && h.green), "all 18 holes have a line and a green"); assert.equal(pp.holes.reduce((s, h) => s + h.par, 0), 69);
assert.equal(new Set(pp.holes.slice(0, 9).map((h) => h.green)).size, 9, "nine different greens");
console.log("Poulton map v card:", pp.holes.map((h) => `${h.n}: ${Math.round(c.lineLength(h.line))}/${h.yards}`).join("  "));
const again = fromText(toText(pp), { id: pp.id, name: "x", lat: 53.4219, lon: -2.55785 }); assert.equal(again.areas.length, 9); assert(again.boundary && again.holes.every((h) => h.green)); near(c.dist(c.pin(again.holes[6]), c.pin(pp.holes[6])), 0, 1.5, "text round trip");
const real = fromText(POULTON_SHAPES, POULTON_MAP), kinds = real.areas.reduce((o, a) => ({ ...o, [a.kind]: (o[a.kind] || 0) + 1 }), {});
assert.equal(kinds.green, 9); assert.equal(kinds.tee, 13); assert(real.areas.every((a) => a.poly.every((p) => p.length === 2 && p.every(Number.isFinite))));
assert(real.holes.every((h) => h.line && h.green && c.inside(h.line.at(-1), h.green)), "every hole ends on its own green"); assert.equal(real.corridor, 25);
for (const h of real.holes) { const y = c.yardages(h.line[0], h), r = c.caddy({ course: real, hole: h, from: h.line[0], lie: "tee", bag: c.DEFAULT_BAG, hcp: 11.9, winter: true }); assert(r, "advice on " + h.n); assert(h.par === 3 || c.dist(r.best.middle, h.line[0]) > 120, "no silly lay-ups off the tee"); console.log(`Poulton ${h.n}: ${Math.round(y.front)}/${Math.round(y.middle)}/${Math.round(y.back)}  ${r.best.club} off ${r.best.off.toFixed(0)}  trouble ${(r.best.trouble * 100).toFixed(0)}% (ob ${(r.best.ob * 100).toFixed(0)}, water ${(r.best.water * 100).toFixed(0)})`); }
// ---- Tees and handicap. Totals are the club's own ----
const [white, yellow, red] = POULTON_TEES;
assert.deepEqual(POULTON_TEES.map((t) => [c.total(t.par), c.total(t.yards)]), [[69, 5698], [69, 5455], [70, 5197]]);
for (const t of POULTON_TEES) assert.deepEqual([...t.si].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1), t.name + " has each index once");
assert.equal(real.holes[7].par, 4); assert.equal(real.holes[16].par, 5); assert.equal(real.holes[7].yards, 435);
applyTee(real, 0); assert.equal(real.holes[7].yards, 442); applyTee(real, 1);
for (const h of real.holes) if (![11, 13, 14, 17].includes(h.n)) near(c.lineLength(h.line), h.yards, 16, "mapped tee fits the card on " + h.n);
assert.equal(c.courseHandicap(11.9, yellow), 12); assert.equal(c.courseHandicap(11.9, white), 13);
assert.deepEqual([c.shotsOn(12, 12), c.shotsOn(13, 12), c.shotsOn(1, 20), c.shotsOn(3, 20), c.shotsOn(18, -2), c.shotsOn(16, -2)], [1, 0, 2, 1, -1, 0]);
const played = yellow.par.map((par, i) => ({ n: i + 1, par, si: yellow.si[i], score: par + 1 })); // 87
assert.equal(c.total(played.map((h) => c.points(h, 12))), 30); near(c.differential(played, yellow, 12), (113 / 127) * (87 - 67.6), 0.06, "differential");
near(c.differential(played.map((h) => (h.n === 1 ? { ...h, score: 12 } : h)), yellow, 12), (113 / 127) * (88 - 67.6), 0.06, "a 12 counts as net double bogey"); assert.equal(c.differential(played.slice(0, 10), yellow, 12), null); assert.equal(c.differential(played, red, 12), null, "ladies' ratings aren't used");
const flat = { rating: 72, slope: 113, par: Array(18).fill(4) }; near(c.differential(Array.from({ length: 9 }, (_, i) => ({ n: i + 1, par: 4, si: i + 1, score: i < 7 ? 5 : 4 })), flat, 14, 14), 7 + 8.48, 0.06, "nine holes");
near(c.differential(played.slice(0, 9), yellow, 12, 11.9), (113 / 127) * (43 - (67.6 * 34) / 69) + 7.388, 0.06, "front nine at Poulton");
assert.equal(c.handicapIndex([15, 16]), null); assert.equal(c.handicapIndex([40.7, 42.4, 36.1]).index, 34.1, "the rule book's own example"); assert.equal(c.handicapIndex([10, 12, 14, 16, 18, 20]).index, 10); assert.equal(c.handicapIndex(Array.from({ length: 25 }, (_, i) => 20 - i * 0.5)).index, 12.3, "best 8 of the newest 20");
const S = c.stats([{ par: 4, score: 4, putts: 2, shots: [{ lie: "tee" }, { lie: "fairway", d: 120 }] }, { par: 4, score: 5, putts: 1, shots: [{ lie: "tee", pen: 1 }, { lie: "rough", d: 150 }, { lie: "sand", d: 15 }] }, { par: 3, score: 3, putts: 1, shots: [] }, { par: 5, score: 8, putts: 3, shots: [] }, { par: 4, score: 6, putts: null, shots: [] }]);
assert.deepEqual([S.fairways.made, S.fairways.of, S.greens.made, S.greens.of, S.saves.made, S.saves.of, S.sand.made, S.sand.of, S.threePutts, S.over, S.pens], [1, 2, 1, 4, 1, 3, 1, 1, 1, 6, 0.5]);
assert.deepEqual(S.spread.map((x) => x.n), [0, 2, 1, 2]);
const older = fromText(POULTON_SHAPES, POULTON_MAP); delete older.tees; older.holes[7].par = 5; older.holes[0].obLeft = 7; assert(upgradePoulton(older) && !upgradePoulton(older)); assert.equal(older.holes[7].par, 4); assert.equal(older.holes[0].obLeft, 7, "keeps what was typed in");
console.log("par-4 360 from tee at 12:", c.expected("tee", 360, 12).toFixed(2), "all tests passed");
