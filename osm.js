// osm.js: finds golf courses in OpenStreetMap and turns them into the shape core.js uses.
import { toXY, boxOf, centre, dist, inside, beside } from "./core.js";

// Free public servers. If one is busy, the next is tried.
const SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
let lastFail = 0;
async function ask(query) {
  // These servers are free and block phones that keep retrying, so leave them alone for a bit after a failure
  if (Date.now() - lastFail < 45000) throw new Error("The map servers were busy. Give it a minute before trying again.");
  for (const url of SERVERS) {
    try {
      const r = await fetch(url, { method: "POST", body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(30000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (!j.remark) return j.elements;
    } catch { /* busy or offline: try the next server */ }
  }
  lastFail = Date.now();
  throw new Error("The map servers are busy or you're offline. Try again in a minute.");
}
export async function findCourses(lat, lon, radius = 8000) {
  const els = await ask(`[out:json][timeout:25];nwr["leisure"="golf_course"](around:${radius},${lat},${lon});out center tags;`);
  return els.map((e) => ({ type: e.type, osm: e.id, name: e.tags?.name || "Unnamed course", lat: e.center?.lat ?? e.lat, lon: e.center?.lon ?? e.lon }))
    .map((c) => ({ ...c, away: Math.hypot(...toXY(c.lat, c.lon, { lat, lon })) / 1760 })).sort((a, b) => a.away - b.away);
}
export async function downloadCourse(c) {
  const near = `(around:1500,${c.lat},${c.lon})`;
  const els = await ask(`[out:json][timeout:40];(${c.type}(${c.osm});nwr["golf"]${near};way["natural"~"^(wood|water|scrub)$"]${near};way["landuse"="forest"]${near};way["waterway"~"^(stream|river|ditch|drain|brook)$"]${near};);out geom;`);
  return parseCourse(els, c);
}

const KIND = { green: "green", tee: "tee", fairway: "fairway", bunker: "bunker", water_hazard: "water", lateral_water_hazard: "water" };
// An area's outline(s): one for a simple way, one per outer ring for a relation
function rings(e, xy) {
  if (e.geometry) return [e.geometry.map(xy)];
  const parts = (e.members || []).filter((m) => m.role !== "inner" && m.geometry).map((m) => m.geometry.map(xy)), out = [];
  while (parts.length) { // join pieces end to end until each ring closes
    const ring = parts.shift(); let grew = true;
    while (grew && dist(ring[0], ring[ring.length - 1]) > 0.5) {
      grew = false;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], end = ring[ring.length - 1];
        if (dist(end, p[0]) < 0.5) ring.push(...p.slice(1)); else if (dist(end, p[p.length - 1]) < 0.5) ring.push(...p.slice(0, -1).reverse()); else continue;
        parts.splice(i, 1); grew = true; break;
      }
    }
    out.push(ring);
  }
  return out;
}
export function parseCourse(els, c) {
  const origin = { lat: c.lat, lon: c.lon }, xy = (p) => toXY(p.lat, p.lon, origin).map((v) => Math.round(v * 10) / 10);
  const areas = [], streams = [], lines = []; let boundary = null;
  for (const e of els) {
    const t = e.tags || {};
    if (e.id === c.osm && e.type === c.type) { boundary = rings(e, xy).sort((a, b) => b.length - a.length)[0] || null; continue; }
    if (t.golf === "hole" && e.geometry) { lines.push({ t, line: e.geometry.map(xy) }); continue; }
    if (t.waterway && e.geometry) { if (t.tunnel !== "culvert" && t.tunnel !== "yes") streams.push(e.geometry.map(xy)); continue; }
    const kind = KIND[t.golf] || (t.natural === "water" ? "water" : t.natural || t.landuse === "forest" ? "wood" : null);
    if (kind) for (const poly of rings(e, xy)) if (poly.length > 2) areas.push({ kind, poly, box: boxOf(poly) });
  }
  const kept = onlyThisCourse({ areas, streams, boundary }); areas.length = 0; areas.push(...kept.areas); streams.length = 0; streams.push(...kept.streams);
  const greens = areas.filter((a) => a.kind === "green"), holes = [];
  for (const { t, line } of lines) {
    if (boundary && !inside(line[line.length - 1], boundary)) continue; // next door's course
    const nums = (t.ref || "").match(/\d+/g) || [];
    const end = line[line.length - 1], near = greens.map((g) => ({ g, d: inside(end, g.poly) ? 0 : dist(end, centre(g.poly)) })).sort((a, b) => a.d - b.d)[0];
    for (const n of nums.map(Number)) if (n >= 1 && n <= 18 && !holes.some((h) => h.n === n))
      holes.push({ n, par: +t.par || null, si: +t.handicap || null, line, green: near && near.d < 45 ? near.g.poly : null });
  }
  holes.sort((a, b) => a.n - b.n);
  // Nine-hole course: play the same nine again as 10 to 18
  if (holes.length && holes.every((h) => h.n <= 9)) holes.push(...holes.map((h) => ({ ...h, n: h.n + 9 })));
  return finish({ id: `${c.type}-${c.osm}`, name: c.name, origin, holes, areas, streams, boundary, corridor: 35 });
}
export function blankCourse(name, lat, lon) {
  return finish({ id: "own-" + Date.now(), name, origin: { lat, lon }, holes: [], areas: [], streams: [], boundary: null, corridor: 35 });
}
// Leaves out next door's course: keeps only things within 60 yards of this one
function onlyThisCourse({ areas, streams, boundary }) {
  if (!boundary) return { areas: [...areas], streams: [...streams] };
  const b = boxOf(boundary), near = (x) => x[2] > b[0] - 60 && x[0] < b[2] + 60 && x[3] > b[1] - 60 && x[1] < b[3] + 60;
  return { areas: areas.filter((a) => near(a.box) && (["wood", "water"].includes(a.kind) || a.poly.some((p) => inside(p, boundary)))), streams: streams.filter((s) => near(boxOf(s))) };
}

// ---------- Courses as short text, so one can be built into the app ----------
// One line per shape: a letter for its kind, then x,y pairs in yards from the course centre.
const LETTER = { green: "g", tee: "t", fairway: "f", bunker: "b", water: "w", wood: "o" };
// Drops points that barely change a shape's outline
function simplify(p, tol) {
  if (p.length < 3) return p;
  let far = 0, at = 0; const [a, b] = [p[0], p[p.length - 1]], len = dist(a, b);
  for (let i = 1; i < p.length - 1; i++) { const d = len < 0.01 ? dist(a, p[i]) : Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / len; if (d > far) { far = d; at = i; } }
  return far <= tol ? [a, b] : [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)];
}
export function toText(c) {
  const k = onlyThisCourse(c), out = (letter, p, tol) => letter + simplify(p, tol).map((q) => q.map(Math.round).join(",")).join(" ");
  return [c.boundary && out("x", c.boundary, 2), ...k.areas.map((a) => out(LETTER[a.kind], a.poly, a.kind === "wood" ? 5 : a.kind === "fairway" ? 1.5 : 1)), ...k.streams.map((s) => out("s", s, 2))].filter(Boolean).join("|");
}
export function fromText(text, { id, name, lat, lon }) {
  const course = { id, name, origin: { lat, lon }, holes: [], areas: [], streams: [], boundary: null, corridor: 35 };
  for (const line of text.trim().split("|")) {
    const pts = line.trim().slice(1).split(" ").map((p) => p.split(",").map(Number)), l = line.trim()[0], kind = Object.keys(LETTER).find((k) => LETTER[k] === l);
    if (l === "x") course.boundary = pts; else if (l === "s") course.streams.push(pts); else if (kind) course.areas.push({ kind, poly: pts, box: boxOf(pts) });
  }
  return finish(course);
}

// ---------- Poulton Park ----------
// OpenStreetMap has its greens, tees and fairways but no hole numbers, so the order is set here.
// Each line runs from the tee, through the fairway, to the green. They were matched up by
// comparing distances with the scorecard. Holes 10 to 18 play the same greens again.
const P = {
  1: [[53.42022, -2.54986], [53.42011, -2.5516], [53.42011, -2.55317]],
  2: [[53.42039, -2.55304], [53.42106, -2.55156]],
  3: [[53.42135, -2.55165], [53.4219, -2.553], [53.42227, -2.554], [53.42271, -2.55555], [53.42342, -2.55701]],
  4: [[53.42346, -2.55805], [53.42364, -2.5596], [53.42362, -2.5611], [53.42353, -2.56253]],
  5: [[53.4233, -2.56335], [53.42331, -2.565], [53.42333, -2.5666], [53.42335, -2.56727]],
  6: [[53.42376, -2.56621], [53.4237, -2.5638]],
  7: [[53.42425, -2.56204], [53.42406, -2.5604], [53.42393, -2.559], [53.42369, -2.55753]],
  8: [[53.42372, -2.55654], [53.42314, -2.55505], [53.42264, -2.553], [53.42205, -2.55205], [53.42181, -2.55162]],
  9: [[53.42122, -2.55101], [53.4203, -2.5493]],
};
for (let n = 1; n <= 9; n++) P[n + 9] = P[n];
// Holes that start from a different tee second time round, matched to the club's yardages
P[3] = [[53.42122, -2.55101], ...P[3].slice(1)];
P[18] = P[9]; P[9] = [[53.42156, -2.55091], P[9][1]];
P[7] = [[53.42405, -2.56219], ...P[7].slice(1)];
// The club's own scorecard (poultonparkgolfclub.co.uk/scorecard, read 31 December 2026).
// 11, 13 and 17 have no mapped tee, so the app steps back from the front nine's tee to the card yardage.
const MEN = [4, 3, 5, 4, 4, 3, 4, 4, 3, 4, 3, 5, 4, 4, 3, 4, 5, 3];
export const POULTON_TEES = [
  { name: "White", rating: 68.8, slope: 129, par: MEN, yards: [249, 144, 521, 338, 290, 184, 416, 442, 200, 316, 187, 475, 387, 311, 191, 351, 522, 174], si: [18, 16, 5, 15, 9, 17, 2, 1, 6, 12, 11, 13, 7, 8, 14, 4, 3, 10] },
  { name: "Yellow", rating: 67.6, slope: 127, par: MEN, yards: [244, 137, 515, 333, 282, 176, 351, 435, 194, 244, 184, 470, 382, 303, 187, 334, 516, 168], si: [17, 15, 4, 13, 9, 16, 3, 1, 8, 18, 12, 10, 7, 5, 14, 6, 2, 11] },
  { name: "Red", ladies: true, rating: 72.1, slope: 128, par: MEN.map((p, i) => (i === 7 ? 5 : p)), yards: [234, 126, 459, 326, 276, 165, 327, 430, 185, 234, 181, 414, 377, 293, 181, 340, 492, 157], si: [15, 17, 7, 11, 8, 18, 2, 4, 10, 16, 14, 9, 5, 6, 12, 3, 1, 13] },
];
// Copies one tee's par, yards and stroke index onto the holes. The rest of the app reads them from there.
export function applyTee(course, i) {
  course.tee = i; const t = course.tees[i];
  course.holes.forEach((h, j) => { for (const k of ["par", "yards", "si"]) h[k] = t[k][j] ?? null; h.par ??= 4; h.tee = i; });
}
const length = (line) => line.slice(1).reduce((s, p, j) => s + dist(line[j], p), 0);
export const isPoulton = (c) => Math.hypot(...toXY(53.4219, -2.55785, c.origin)) < 900 && !c.id.startsWith("own-");
// Fills in Poulton's hole order and card. Also run on courses saved before this existed.
export function addKnownHoles(course) {
  if (!isPoulton(course) || course.holes.some((h) => h.line)) return false;
  const greens = course.areas.filter((a) => a.kind === "green");
  course.name = "Poulton Park"; course.corridor = 25; // tight and tree-lined, but few of its trees are on the map
  course.holes = Array.from({ length: 18 }, (_, i) => {
    const n = i + 1, line = P[n].map(([lat, lon]) => toXY(lat, lon, course.origin)), end = line[line.length - 1];
    const g = greens.map((a) => ({ a, d: dist(end, centre(a.poly)) })).sort((a, b) => a.d - b.d)[0];
    return { n, line, green: g?.d < 25 ? g.a.poly : null, obLeft: null, obRight: null };
  });
  course.tees = structuredClone(POULTON_TEES); applyTee(course, 1);
  return true;
}
// Poulton Park saved by an older version had no tees and some wrong pars. This adds the real card,
// and keeps out of bounds, tree lines and any tee that was moved by hand.
const OLD_TEES = { 3: [53.42135, -2.55165], 7: [53.42425, -2.56204], 9: [53.42122, -2.55101], 12: [53.42156, -2.55091], 18: [53.42156, -2.55091] };
export function upgradePoulton(course) {
  if (!isPoulton(course) || course.tees || course.holes.length !== 18) return false;
  for (const h of course.holes) {
    const was = OLD_TEES[h.n], now = P[h.n][0];
    if (h.line && was && dist(h.line[0], toXY(...was, course.origin)) < 2) h.line[0] = toXY(...now, course.origin);
  }
  course.tees = structuredClone(POULTON_TEES); applyTee(course, 1);
  return true;
}
function finish(course) {
  course.holes = Array.from({ length: 18 }, (_, i) => {
    const n = i + 1, h = course.holes.find((x) => x.n === n) || { n, line: null, green: null }, len = h.line ? length(h.line) : 0;
    return { ...h, par: h.par ?? (len ? (len < 250 ? 3 : len < 475 ? 4 : 5) : 4), si: h.si ?? null, yards: len ? Math.round(len) : null, obLeft: null, obRight: null };
  });
  addKnownHoles(course);
  return course;
}
