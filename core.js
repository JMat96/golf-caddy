// core.js: all the golf maths, with no screen code, so it can be tested on its own.
// Positions are [x, y] in yards: x = east, y = north of the course's origin.

// ---------- Geometry ----------
const YARDS_PER_DEG = 121739; // yards in one degree of latitude
export const toXY = (lat, lon, o) => [(lon - o.lon) * YARDS_PER_DEG * Math.cos((o.lat * Math.PI) / 180), (lat - o.lat) * YARDS_PER_DEG];
export const toLatLon = ([x, y], o) => ({ lat: o.lat + y / YARDS_PER_DEG, lon: o.lon + x / (YARDS_PER_DEG * Math.cos((o.lat * Math.PI) / 180)) });
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function inside([x, y], poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
export function centre(poly) {
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    a += f; x += (poly[j][0] + poly[i][0]) * f; y += (poly[j][1] + poly[i][1]) * f;
  }
  if (Math.abs(a) < 1e-6) return [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
  return [x / (3 * a), y / (3 * a)];
}
export const boxOf = (pts) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const inBox = (p, b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const segmentsCross = (a, b, c, d) => cross(a, b, c) > 0 !== cross(a, b, d) > 0 && cross(c, d, a) > 0 !== cross(c, d, b) > 0;

// Where a point sits beside a line: how far along it, and how far right (+) or left (-)
export function beside(line, p) {
  let best = { gap: Infinity }, run = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], len = dist(a, b) || 1e-9;
    const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len);
    const k = Math.max(0, Math.min(1, t)), q = [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])], gap = dist(p, q);
    if (gap < best.gap) best = { gap, along: run + k * len, right: cross(a, b, p) < 0 ? gap : -gap };
    run += len;
  }
  return best;
}
export function pointAlong(line, d) {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], len = dist(a, b);
    if (d <= len || i === line.length - 1) { const k = Math.min(d / (len || 1), 1); return [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]; }
    d -= len;
  }
  return line[0];
}
export const lineLength = (line) => line.slice(1).reduce((s, p, i) => s + dist(line[i], p), 0);

// ---------- Yardages ----------
export const pin = (hole) => (hole.green ? centre(hole.green) : hole.line[hole.line.length - 1]);
export function yardages(from, hole) {
  const c = pin(hole), mid = dist(from, c);
  if (!hole.green) return { front: mid - 12, middle: mid, back: mid + 12, guess: true };
  const u = [(c[0] - from[0]) / (mid || 1), (c[1] - from[1]) / (mid || 1)], far = [from[0] + u[0] * (mid + 80), from[1] + u[1] * (mid + 80)];
  const hits = [];
  hole.green.forEach((a, i) => {
    const b = hole.green[(i + 1) % hole.green.length];
    if (!segmentsCross(from, far, a, b)) return;
    const d1 = cross(from, far, a), d2 = cross(from, far, b), k = d1 / (d1 - d2);
    hits.push(dist(from, [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]));
  });
  if (!hits.length) return { front: mid, middle: mid, back: mid };
  return { front: inside(from, hole.green) ? 0 : Math.min(...hits), middle: mid, back: Math.max(...hits) };
}

// Where the flag is: 60% of the way from the middle to the front or back edge
export function pinSpot(hole, from, at) {
  const c = pin(hole), y = yardages(from, hole); if (at === "middle" || y.middle < 1) return c;
  const d = (at === "front" ? y.front - y.middle : y.back - y.middle) * 0.6;
  return [c[0] + ((c[0] - from[0]) / y.middle) * d, c[1] + ((c[1] - from[1]) / y.middle) * d];
}
// Rule-of-thumb wind: 1% shorter per mph into you, 0.5% longer per mph behind you
export function windOn(wind, from, to) {
  if (!wind?.mph) return { length: 1, across: 0, along: 0 };
  const a = ((wind.from + 180) * Math.PI) / 180, w = [Math.sin(a) * wind.mph, Math.cos(a) * wind.mph], d = dist(from, to) || 1, f = [(to[0] - from[0]) / d, (to[1] - from[1]) / d];
  const along = w[0] * f[0] + w[1] * f[1], across = w[0] * f[1] - w[1] * f[0]; // across: + blows to the right
  return { along, across, length: Math.max(0.6, 1 + along * (along < 0 ? 0.01 : 0.005)) };
}
const DRIFT = 0.0075; // yards sideways, per yard of carry, per mph of crosswind
// Bunkers and water on the way: how far to reach each one, and how far to carry it
export function hazardsAhead(course, hole, from) {
  const to = pin(hole), max = dist(from, to) + 12, start = beside(hole.line, from).along, out = [];
  const add = (kind, pts) => {
    const near = pts.map((p) => ({ p, b: beside(hole.line, p) })).filter((x) => x.b.gap < 28 && x.b.along >= start + 12) // skip anything level with or behind the ball;
    if (!near.length) return;
    const ds = near.map((x) => dist(from, x.p)), side = near.reduce((s, x) => s + x.b.right, 0) / near.length;
    const reach = Math.min(...ds); if (reach < 15 || reach > Math.min(max, 280)) return;
    out.push({ kind, at: near.reduce((s, x) => [s[0] + x.p[0] / near.length, s[1] + x.p[1] / near.length], [0, 0]), reach, carry: Math.max(...ds) + 2, side: side < -7 ? "left" : side > 7 ? "right" : "middle" });
  };
  for (const a of course.areas) if (a.kind === "bunker" || a.kind === "water") add(a.kind === "bunker" ? "Bunker" : "Water", a.poly);
  for (const s of course.streams) { // where a stream crosses the hole
    const mids = []; for (let i = 1; i < s.length; i++) for (let k = 0; k <= 1; k += 0.1) mids.push([s[i - 1][0] + k * (s[i][0] - s[i - 1][0]), s[i - 1][1] + k * (s[i][1] - s[i - 1][1])]);
    add("Stream", mids.filter((p) => beside(hole.line, p).gap < 8));
  }
  return out.sort((a, b) => a.reach - b.reach);
}

// ---------- What is the ball lying in? ----------
export function lieAt(course, hole, p) {
  const on = (kind) => course.areas.some((a) => a.kind === kind && inBox(p, a.box) && inside(p, a.poly));
  if (hole.green ? inside(p, hole.green) : on("green")) return "green"; // other holes' greens don't count
  if (on("bunker")) return "sand";
  if (on("water")) return "water";
  if (course.boundary && !inside(p, course.boundary)) return "ob";
  const b = beside(hole.line, p);
  if (hole.obLeft && b.right < -hole.obLeft) return "ob";
  if (hole.obRight && b.right > hole.obRight) return "ob";
  // Past the tree line, another hole's fairway is still a bad miss, so it counts as trees
  if (on("fairway") && b.gap <= (course.corridor || 35)) return "fairway";
  if (on("tee") && b.along < 40) return "tee";
  if (on("wood") || b.gap > (course.corridor || 35)) return "trees";
  if (b.gap < 11 && b.along > 90 && !course.areas.some((a) => a.kind === "fairway") && hole.par > 3) return "fairway"; // no fairways mapped
  return "rough";
}

// ---------- Expected strokes to hole out ----------
// PGA Tour averages by distance, from Mark Broadie's "Every Shot Counts" (typed in from
// general knowledge of the published table, so treat the last digit as approximate).
const D = [10, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 420, 440, 460, 480, 500, 520, 540, 560, 580, 600];
const TOUR = {
  tee: [2.18, 2.4, 2.6, 2.7, 2.8, 2.92, 2.99, 2.97, 2.99, 3.05, 3.12, 3.17, 3.25, 3.45, 3.65, 3.71, 3.79, 3.86, 3.92, 3.96, 3.99, 4.02, 4.08, 4.17, 4.28, 4.41, 4.54, 4.65, 4.74, 4.79, 4.82],
  fairway: [2.18, 2.4, 2.6, 2.7, 2.75, 2.8, 2.85, 2.91, 2.98, 3.08, 3.19, 3.32, 3.45, 3.58, 3.69, 3.78, 3.84, 3.88, 3.95, 4.03, 4.11, 4.15, 4.2, 4.29, 4.4, 4.53, 4.66, 4.78, 4.86, 4.91, 4.94],
  rough: [2.34, 2.59, 2.78, 2.91, 2.96, 3.02, 3.08, 3.15, 3.23, 3.31, 3.42, 3.53, 3.64, 3.74, 3.83, 3.9, 3.95, 4.02, 4.11, 4.21, 4.3, 4.34, 4.39, 4.48, 4.59, 4.72, 4.85, 4.97, 5.05, 5.1, 5.13],
  sand: [2.43, 2.53, 2.82, 3.15, 3.24, 3.23, 3.21, 3.22, 3.28, 3.4, 3.55, 3.7, 3.84, 3.93, 4.0, 4.04, 4.12, 4.26, 4.41, 4.55, 4.69, 4.73, 4.78, 4.87, 4.98, 5.11, 5.24, 5.36, 5.44, 5.49, 5.52],
};
const FT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 40, 50, 60, 90, 150];
const PUTT = [1, 1, 1.01, 1.04, 1.13, 1.23, 1.34, 1.42, 1.5, 1.56, 1.61, 1.78, 1.87, 1.98, 2.06, 2.14, 2.21, 2.4, 2.75];
function lookup(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((x - xs[i - 1]) / (xs[i] - xs[i - 1])) * (ys[i] - ys[i - 1]);
  const n = xs.length - 1;
  return ys[n] + ((x - xs[n]) * (ys[n] - ys[n - 1])) / (xs[n] - xs[n - 1]);
}
// Stretch the tour numbers to a handicap. This is my estimate, not published data:
// a tour pro is about +5, and 12 gives roughly 0.7 over par on a 360-yard par 4.
export const stretch = (hcp) => 1 + (Math.max(-5, hcp) + 5) * 0.0145;
export function expected(lie, yards, hcp = -5) {
  let t;
  if (lie === "green") t = lookup(FT, PUTT, yards * 3);
  else if (lie === "trees") t = lookup(D, TOUR.rough, yards) + (yards > 100 ? 0.6 : 0.45);
  else if (lie === "deep") t = lookup(D, TOUR.rough, yards) + 0.2; // thick rough: my guess
  else t = lookup(D, TOUR[lie] || TOUR.rough, yards);
  return 1 + (t - 1) * stretch(hcp);
}

// ---------- The bag ----------
// carry: my Trackman averages from 30 Dec 2026.
// miss (minus = left): half of that session's average miss, because the mat was skewed and
// there were only 4 to 11 shots a club.
// spread: a guess at normal left/right scatter on a real course for a 12 handicap. About two
// shots in three finish within this many yards of the usual line.
export const DEFAULT_BAG = [
  ["Driver", 226, -3, 22], ["5-wood", 207, 8, 18], ["7-wood", 196, 8, 17], ["5-iron", 178, 8, 15], ["6-iron", 169, 2, 14],
  ["7-iron", 158, 1, 13], ["8-iron", 150, 1, 12], ["9-iron", 137, 0, 11], ["PW", 124, -5, 10], ["48°", 113, -6, 9], ["52°", 99, -4, 8], ["56°", 88, 0, 7], ["60°", 84, 0, 8],
].map(([name, carry, bias, spread]) => ({ name, carry, bias, spread }));

// How today's conditions change a club's normal carry.
// Temperature: Andrew Rice's Trackman tests found a driver loses 2 to 2.5 yards and a wedge 1.3 for
// every 10F it drops. That works out at about 0.185% per degree C. Normal carries are assumed to be at 20C.
// Winter: another 2% for layers and stiff muscles (a guess). With no temperature, winter means 5C.
export const conditionsFactor = (temp, winter) => (1 + 0.00185 * ((temp ?? (winter ? 5 : 20)) - 20)) * (winter ? 0.98 : 1);
const rollFor = (carry, winter) => (carry > 215 ? 18 : carry > 185 ? 12 : carry > 160 ? 8 : carry > 130 ? 5 : 2) * (winter ? 0.3 : 1);

// The same 160 "luck" values for every option, so clubs are compared fairly
const LUCK = (() => {
  let s = 12345; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const n = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
  return Array.from({ length: 160 }, (_, i) => ({ side: n(), len: n(), short: Math.abs(n()), duff: 0.25 + r() * 0.3 }));
})();

// ---------- The caddy ----------
// Plays every sensible club at a range of aims, 160 times each, and adds up what each costs.
// wind: { mph, from } where from is the compass direction it blows FROM, like a forecast.
// pinAt: "front", "middle" or "back". style: "safe", "normal" or "attack".
export function caddy({ course, hole, from, lie, bag, hcp, winter, wind, temp, pinAt = "middle", style = "normal", duffs = 0.05 }) {
  const target = pinSpot(hole, from, pinAt), toPin = dist(from, target), here = beside(hole.line, from), start = expected(lie, toPin, hcp);
  const lieLoss = (carry) => (lie === "deep" ? (carry > 165 ? 0.72 : 0.85) : { rough: 0.94, sand: 0.88, trees: 0.8 }[lie] || 1), push = windOn(wind, from, target), cold = conditionsFactor(temp, winter), options = [];
  const badOnes = Math.round(Math.min(0.4, duffs * (lie === "tee" ? 0.6 : lie === "deep" ? 2 : 1)) * LUCK.length); // fat and thin shots
  const clubs = bag.filter((c) => lie === "tee" || c.name !== "Driver").map((c) => ({ ...c, eff: c.carry * cold * lieLoss(c.carry) * push.length }));
  const shortest = Math.min(...clubs.map((c) => c.eff));
  if (toPin < shortest - 4) {
    const w = clubs.find((c) => c.name === "56°") || clubs[clubs.length - 1];
    clubs.push({ ...w, name: `${w.name} pitch`, eff: toPin, bias: w.bias / 2, spread: Math.max(2, toPin * 0.07), pitch: true });
  }
  // In the trees: the safe shot is a low one back to the middle of the hole, a bit further on
  const safe = pointAlong(hole.line, Math.min(here.along + 45, lineLength(hole.line)));
  if (lie === "trees") clubs.push({ name: "Punch out", carry: 60, eff: Math.max(20, dist(from, safe)), bias: 0, spread: 5, punch: true });
  for (const c of clubs) {
    const full = c.eff + rollFor(c.carry, winter);
    if (!c.pitch && !c.punch && toPin < shortest - 4) continue;
    if (full > toPin * 1.12 + 6 && !c.pitch && !c.punch) continue; // far too much club
    const atPin = !c.punch && full >= toPin - 14, reach = atPin ? Math.min(full, toPin) : full, ease = reach / full;
    const base = c.punch ? safe : atPin ? target : pointAlong(hole.line, here.along + full);
    const angle = Math.atan2(base[0] - from[0], base[1] - from[1]);
    for (let turn = -10; turn <= 10; turn += 2.5) {
      const dir = angle + (turn * Math.PI) / 180, fwd = [Math.sin(dir), Math.cos(dir)], right = [fwd[1], -fwd[0]];
      let cost = 0, sx = 0, sy = 0, solid = 0; const count = {}, ends = [];
      for (const [i, k] of LUCK.entries()) {
        // From the trees, about 45% of full shots clip a branch and go nowhere (a guess)
        const clip = lie === "trees" && i % 20 < (c.punch ? 2 : 9);
        const sd = c.pitch ? 0.09 : 0.055, power = clip ? 0.2 : (i < badOnes ? k.duff : 0) || 1 + sd * (k.len - k.short) + (atPin ? sd * 0.4 : 0);
        const bad = i < badOnes, carry = c.eff * ease * power, wide = c.bias + k.side * c.spread * (bad ? 0.4 : 1) + push.across * carry * DRIFT;
        const land = [from[0] + fwd[0] * carry + right[0] * wide, from[1] + fwd[1] * carry + right[1] * wide], roll = rollFor(c.carry, winter) * (bad ? 0.3 : ease);
        const end = [land[0] + fwd[0] * roll, land[1] + fwd[1] * roll];
        let l = clip ? "trees" : lieAt(course, hole, land);
        if (!clip && l !== "water" && l !== "ob") l = course.streams.some((s) => s.some((p, i) => i && segmentsCross(land, end, s[i - 1], p)) || beside(s, land).gap < 2.5) ? "water" : lieAt(course, hole, end);
        count[l] = (count[l] || 0) + 1;
        if (!bad) { sx += end[0]; sy += end[1]; solid++; }
        ends.push(end);
        const left = dist(end, target);
        cost += 1 + (l === "ob" ? 1 + start : l === "water" ? 1 + expected("rough", left + 12, hcp) : expected(l === "tee" ? "fairway" : l, left, hcp));
      }
      const n = LUCK.length, share = (l) => (count[l] || 0) / n, aim = [from[0] + fwd[0] * reach, from[1] + fwd[1] * reach];
      const across = [Math.cos(angle), -Math.sin(angle)], off = (aim[0] - base[0]) * across[0] + (aim[1] - base[1]) * across[1];
      options.push({ club: c.name, carry: c.eff * ease, cost: cost / n, trouble: share("ob") + share("water") + share("trees"), ob: share("ob"), water: share("water"), trees: share("trees"), sand: share("sand"),
        good: atPin ? share("green") : share("fairway") + share("green"), atPin, ease, aim, off, middle: [sx / solid, sy / solid], ends, left: dist([sx / solid, sy / solid], target) });
    }
  }
  if (!options.length) return null;
  // Best aim for each club, then the best club. Trouble (OB, water, trees) counts for a bit extra on
  // top of its average cost, because big numbers are what cost me most. Near-ties go to the lower average.
  const fear = { safe: 1.2, normal: 0.5, attack: 0 }[style], worry = (o) => o.cost + fear * o.trouble;
  const pick = (list) => { const best = Math.min(...list.map(worry)); return list.filter((o) => worry(o) <= best + 0.015).sort((a, b) => a.cost - b.cost)[0]; };
  const perClub = [...new Set(options.map((o) => o.club))].map((n) => pick(options.filter((o) => o.club === n)));
  const best = pick(perClub);
  return { best, others: perClub.filter((o) => o !== best).sort((a, b) => a.cost - b.cost).slice(0, 3) };
}

// ---------- Strokes gained ----------
// shots: [{ d: yards to the pin, lie, pen: penalty strokes on that shot }]
export const AREAS = ["Off the tee", "Approach", "Around the green", "Putting"];
export function strokesGained(h, hcp) {
  if (!h.shots?.length || h.putts == null || !h.score) return null;
  const pens = h.shots.reduce((s, x) => s + (x.pen || 0), 0);
  if (h.shots.length + pens + h.putts !== h.score) return null; // shots don't add up to the score
  if (h.putts > 0 && !h.firstPutt) return null;
  const out = [0, 0, 0, 0], E = (s) => expected(s.lie, s.d, hcp);
  h.shots.forEach((s, i) => {
    const next = h.shots[i + 1], after = next ? E(next) : h.putts ? expected("green", h.firstPutt / 3, hcp) : 0;
    out[i === 0 && h.par > 3 ? 0 : s.d > 30 ? 1 : 2] += E(s) - after - 1 - (s.pen || 0);
  });
  if (h.putts) out[3] += expected("green", h.firstPutt / 3, hcp) - h.putts;
  return out;
}

// ---------- Learning from tagged shots ----------
// Every shot logged with real GPS, matched with where the next one was hit from.
export const BAD_STRIKES = ["Fat", "Thin", "Shank"];
export function results(rounds) {
  const out = [];
  for (const r of rounds) for (const h of r.holes) h.shots?.forEach((s, i) => {
    const n = h.shots[i + 1], end = n ? !n.sim && n.pos : h.end;
    if (!s.club || !s.pos || !end || s.sim || s.pen) return;
    const e = toXY(end.lat, end.lon, s.pos), length = Math.hypot(...e); if (length > 400) return;
    let side = null, to = e;
    if (s.aim) { const a = to = toXY(s.aim.lat, s.aim.lon, s.pos), d = Math.hypot(...a) || 1; side = (e[0] * a[1] - e[1] * a[0]) / d; } // + is right of where he aimed
    out.push({ club: s.club, lie: s.lie, length, side, full: s.full, strike: s.strike || null, winter: r.winter, temp: s.wind?.temp, push: windOn(s.wind, [0, 0], to) });
  });
  return out;
}
// Blends the typed-in numbers with real shots. The typed-in ones count as 10 shots, so
// a club needs about 10 tagged shots before your own results lead.
// Wind and temperature are taken back out first, because caddy() adds the day's weather itself.
const PRIOR = 10;
export function learn(bag, shots) {
  const clubs = bag.map((b) => {
    const mine = shots.filter((s) => s.club === b.name), sides = mine.filter((s) => s.side != null && s.length > 50 && s.strike !== "Shank").map((s) => s.side - s.push.across * DRIFT * Math.max(0, s.length - rollFor(b.carry, s.winter)));
    const lens = mine.filter((s) => s.full && ["tee", "fairway"].includes(s.lie) && !BAD_STRIKES.includes(s.strike)).map((s) => (s.length - rollFor(b.carry, s.winter)) / (conditionsFactor(s.temp, s.winter) * s.push.length));
    const add = (a) => a.reduce((x, y) => x + y, 0), bias = (PRIOR * b.bias + add(sides)) / (PRIOR + sides.length);
    return { ...b, carry: (PRIOR * b.carry + add(lens)) / (PRIOR + lens.length), bias, spread: Math.sqrt((PRIOR * b.spread ** 2 + add(sides.map((x) => (x - bias) ** 2))) / (PRIOR + sides.length)), n: mine.length };
  });
  const tagged = shots.filter((s) => s.strike); // share of fat, thin and shanked shots, starting from 5%
  return { clubs, duffs: (2 + tagged.filter((s) => BAD_STRIKES.includes(s.strike)).length) / (40 + tagged.length), tagged: tagged.length };
}
export const CAUSES = ["Lost ball or OB", "Trees", "Water", "Fat or thin", "Shank or pulled wedge", "Bunker", "Chipping", "Three-putt", "Went for too much"];

// ---------- Handicap (World Handicap System, as used in Great Britain and Ireland) ----------
export const total = (a) => a.reduce((s, x) => s + (x || 0), 0);
export const rated = (t) => !!(t && t.rating && t.slope);
// Shots you get for 18 holes from a set of tees
export const courseHandicap = (index, t) => Math.round((index * t.slope) / 113 + t.rating - total(t.par));
// Shots you get on one hole. Minus means a plus handicapper gives one back.
export function shotsOn(si, hcp) { if (!si || hcp == null) return 0; return hcp >= 0 ? Math.floor(hcp / 18) + (si <= hcp % 18 ? 1 : 0) : -(Math.floor(-hcp / 18) + (si > 18 - (-hcp % 18) ? 1 : 0)); }
export const points = (h, hcp) => Math.max(0, 2 + h.par + shotsOn(h.si, hcp) - h.score);
// What a round counts as towards a handicap, before any weather adjustment. Each hole is capped at
// net double bogey. Nine holes add an expected score for the other nine, as the rules do. The
// governing bodies don't publish that formula: 0.52 x index + 1.2 is the widely used approximation.
// Clubs have separate nine-hole ratings, so splitting the 18-hole one by par is approximate too.
export function differential(holes, t, hcp, index = hcp) {
  if (!rated(t) || t.ladies || holes.some((h) => !h.score || !h.si)) return null;
  const ns = holes.map((h) => h.n), nine = ns.length === 9 && (ns.every((n) => n <= 9) || ns.every((n) => n >= 10));
  if (new Set(ns).size !== ns.length || (ns.length !== 18 && !nine)) return null;
  const gross = total(holes.map((h) => Math.min(h.score, h.par + 2 + shotsOn(h.si, hcp))));
  const rating = nine ? (t.rating * total(ns.map((n) => t.par[n - 1]))) / total(t.par) : t.rating;
  return Math.round(((113 / t.slope) * (gross - rating) + (nine ? 0.52 * index + 1.2 : 0)) * 10) / 10;
}
// Handicap Index from score differentials, newest first (Rules of Handicapping 5.2)
export function handicapIndex(diffs) {
  const d = diffs.slice(0, 20), n = d.length; if (n < 3) return null;
  const use = n >= 20 ? 8 : n === 19 ? 7 : n >= 17 ? 6 : n >= 15 ? 5 : n >= 12 ? 4 : n >= 9 ? 3 : n >= 6 ? 2 : 1, off = { 3: 2, 4: 1, 6: 1 }[n] || 0;
  return { index: Math.min(54, Math.round((total([...d].sort((a, b) => a - b).slice(0, use)) / use - off) * 10) / 10), use, of: n };
}

// ---------- Stats ----------
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
// Whole hole entered: shots, penalties and putts add up to the score
export const complete = (h) => !!h.shots?.length && h.putts != null && h.shots.length + sum(h.shots, (s) => s.pen || 0) + h.putts === h.score;
export function stats(holes) {
  const hs = holes.filter((h) => h.score), withPutts = hs.filter((h) => h.putts != null), onIn2 = (h) => h.score - h.putts <= h.par - 2;
  const greens = withPutts.filter(onIn2), missed = withPutts.filter((h) => !onIn2(h));
  const drives = hs.filter((h) => h.par > 3 && complete(h)), hit = (h) => !h.shots[0].pen && (!h.shots[1] || h.shots[1].lie === "fairway");
  const sand = hs.filter((h) => complete(h) && h.shots.some((s) => s.lie === "sand" && s.d <= 50)), tracked = hs.filter(complete);
  const rate = (a, of) => ({ made: a.length, of: of.length, pct: of.length ? (100 * a.length) / of.length : null });
  return {
    n: hs.length, over: sum(hs, (h) => h.score - h.par), byPar: [3, 4, 5].map((p) => { const x = hs.filter((h) => h.par === p); return { par: p, n: x.length, avg: x.length ? sum(x, (h) => h.score) / x.length : null }; }),
    spread: [["Birdie or better", (o) => o < 0], ["Par", (o) => o === 0], ["Bogey", (o) => o === 1], ["Double or worse", (o) => o > 1]].map(([name, f]) => ({ name, n: hs.filter((h) => f(h.score - h.par)).length })),
    fairways: rate(drives.filter(hit), drives), greens: rate(greens, withPutts), saves: rate(missed.filter((h) => h.score <= h.par), missed),
    sand: rate(sand.filter((h) => { const i = h.shots.findIndex((s) => s.lie === "sand" && s.d <= 50); return sum(h.shots.slice(i), (s) => 1 + (s.pen || 0)) + h.putts <= 2; }), sand),
    putts: withPutts.length ? sum(withPutts, (h) => h.putts) / withPutts.length : null, puttsOnGreen: greens.length ? sum(greens, (h) => h.putts) / greens.length : null,
    threePutts: withPutts.filter((h) => h.putts > 2).length, puttHoles: withPutts.length, pens: tracked.length ? sum(tracked, (h) => sum(h.shots, (s) => s.pen || 0)) / tracked.length : null, tracked: tracked.length,
  };
}
// How each hole on a course has played, hardest first
export function byHole(rounds) {
  const at = {}; for (const r of rounds) for (const h of r.holes) if (h.score) (at[h.n] ||= []).push(h);
  return Object.entries(at).map(([n, x]) => ({ n: +n, played: x.length, over: sum(x, (h) => h.score - h.par) / x.length, best: Math.min(...x.map((h) => h.score)), doubles: x.filter((h) => h.score >= h.par + 2).length })).sort((a, b) => b.over - a.over || a.n - b.n);
}
