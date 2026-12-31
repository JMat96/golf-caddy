// osm.js: finds golf courses in OpenStreetMap and turns them into the shape core.js uses.
import { toXY, boxOf, centre, dist, inside, beside } from "./core.js";

// Free public servers. If one is busy, the next is tried.
const SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
async function ask(query) {
  for (const url of SERVERS) {
    try {
      const r = await fetch(url, { method: "POST", body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(30000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (!j.remark) return j.elements;
    } catch { /* busy or offline: try the next server */ }
  }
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
// Poulton Park's card. Pars add to 69. Yellow yards and stroke indexes are only filled in
// where the club's own hole pages gave them; the rest should be typed in off the card.
const POULTON = { par: [4, 3, 5, 4, 4, 3, 4, 5, 3, 4, 3, 5, 4, 4, 3, 4, 4, 3], yards: { 1: 244, 10: 244, 4: 333, 13: 382, 6: 176, 15: 187, 7: 351, 16: 334 }, si: { 1: 17, 10: 18, 4: 12, 13: 7, 6: 16, 15: 14, 7: 3, 16: 6 } };
function finish(course) {
  const card = /poulton park/i.test(course.name) ? POULTON : null;
  course.holes = Array.from({ length: 18 }, (_, i) => {
    const n = i + 1, h = course.holes.find((x) => x.n === n) || { n, line: null, green: null }, len = h.line ? h.line.slice(1).reduce((s, p, j) => s + dist(h.line[j], p), 0) : 0;
    return { ...h, par: card?.par[i] ?? h.par ?? (len ? (len < 250 ? 3 : len < 475 ? 4 : 5) : 4), si: card?.si[n] ?? h.si ?? null, yards: card?.yards[n] ?? (len ? Math.round(len) : null), obLeft: null, obRight: null };
  });
  return course;
}
