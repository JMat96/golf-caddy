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
  if (on("fairway")) return "fairway";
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

const rollFor = (carry, winter) => (carry > 215 ? 18 : carry > 185 ? 12 : carry > 160 ? 8 : carry > 130 ? 5 : 2) * (winter ? 0.3 : 1);

// The same 160 "luck" values for every option, so clubs are compared fairly
const LUCK = (() => {
  let s = 12345; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const n = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r());
  return Array.from({ length: 160 }, (_, i) => ({ side: n(), len: n(), short: Math.abs(n()), duff: i < 8 ? 0.25 + r() * 0.3 : 0 }));
})();

// ---------- The caddy ----------
// Plays every sensible club at a range of aims, 160 times each, and adds up what each costs.
export function caddy({ course, hole, from, lie, bag, hcp, winter }) {
  const target = pin(hole), toPin = dist(from, target), here = beside(hole.line, from), start = expected(lie, toPin, hcp);
  const lieLoss = { rough: 0.94, sand: 0.88, trees: 0.8 }[lie] || 1, cold = winter ? 0.95 : 1, options = [];
  const clubs = bag.filter((c) => lie === "tee" || c.name !== "Driver").map((c) => ({ ...c, eff: c.carry * cold * lieLoss }));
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
        const sd = c.pitch ? 0.09 : 0.055, power = clip ? 0.2 : k.duff || 1 + sd * (k.len - k.short) + (atPin ? sd * 0.4 : 0);
        const carry = c.eff * ease * power, wide = c.bias + k.side * c.spread * (k.duff ? 0.4 : 1);
        const land = [from[0] + fwd[0] * carry + right[0] * wide, from[1] + fwd[1] * carry + right[1] * wide], roll = rollFor(c.carry, winter) * (k.duff ? 0.3 : ease);
        const end = [land[0] + fwd[0] * roll, land[1] + fwd[1] * roll];
        let l = clip ? "trees" : lieAt(course, hole, land);
        if (!clip && l !== "water" && l !== "ob") l = course.streams.some((s) => s.some((p, i) => i && segmentsCross(land, end, s[i - 1], p)) || beside(s, land).gap < 2.5) ? "water" : lieAt(course, hole, end);
        count[l] = (count[l] || 0) + 1;
        if (!k.duff) { sx += end[0]; sy += end[1]; solid++; }
        ends.push(end);
        const left = dist(end, target);
        cost += 1 + (l === "ob" ? 1 + start : l === "water" ? 1 + expected("rough", left + 12, hcp) : expected(l === "tee" ? "fairway" : l, left, hcp));
      }
      const n = LUCK.length, share = (l) => (count[l] || 0) / n, aim = [from[0] + fwd[0] * reach, from[1] + fwd[1] * reach];
      const across = [Math.cos(angle), -Math.sin(angle)], off = (aim[0] - base[0]) * across[0] + (aim[1] - base[1]) * across[1];
      options.push({ club: c.name, carry: c.eff * ease, cost: cost / n, trouble: share("ob") + share("water") + share("trees"), ob: share("ob"), water: share("water"), trees: share("trees"), sand: share("sand"),
        good: atPin ? share("green") : share("fairway") + share("green"), atPin, aim, off, middle: [sx / solid, sy / solid], ends, left: dist([sx / solid, sy / solid], target) });
    }
  }
  if (!options.length) return null;
  // Best aim for each club, then the best club. Near-ties go to the one with less trouble,
  // because big numbers are what cost me most.
  const pick = (list) => { const best = Math.min(...list.map((o) => o.cost)); return list.filter((o) => o.cost <= best + 0.05).sort((a, b) => a.trouble - b.trouble || a.cost - b.cost)[0]; };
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

// Average distance each club has really gone on the course (GPS point to GPS point)
export function realDistances(rounds) {
  const seen = {};
  for (const r of rounds) for (const h of r.holes) h.shots?.forEach((s, i) => {
    const n = h.shots[i + 1];
    if (s.club && s.pos && n?.pos && !s.pen && ["tee", "fairway"].includes(s.lie) && !/pitch/.test(s.club)) (seen[s.club] ||= []).push(dist(toXY(s.pos.lat, s.pos.lon, s.pos), toXY(n.pos.lat, n.pos.lon, s.pos)));
  });
  return Object.fromEntries(Object.entries(seen).map(([c, a]) => [c, { n: a.length, avg: a.reduce((x, y) => x + y, 0) / a.length }]));
}
export const CAUSES = ["Lost ball or OB", "Trees", "Water", "Fat or thin", "Shank or pulled wedge", "Bunker", "Chipping", "Three-putt", "Went for too much"];
