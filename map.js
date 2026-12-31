// map.js: draws one hole with the tee at the bottom and the green at the top.
// Drag to move, pinch to zoom, tap to set a target, drag the markers.
import { toLatLon, toXY, dist, pin, boxOf } from "./core.js";
const NS = "http://www.w3.org/2000/svg";
const COLOUR = { fairway: "#8fce6c", green: "#cdf3a4", bunker: "#f4e4b4", water: "#3f8fc4", wood: "#205c39", tee: "#a9d98c" };
const ORDER = ["wood", "fairway", "tee", "water", "bunker", "green"];
const path = (pts, close) => "M" + pts.map((p) => p.join(" ")).join("L") + (close ? "Z" : "");

export class HoleMap {
  constructor(svg, { onTarget, onBall, onTap }) {
    Object.assign(this, { svg, onTarget, onBall, onTap, marks: {}, sat: false });
    svg.innerHTML = `<g class="w"><g class="tiles"></g><g class="shapes"></g></g><g class="marks"></g>`;
    [this.world, this.tiles, this.shapes, this.markLayer] = ["w", "tiles", "shapes", "marks"].map((c) => svg.querySelector("." + c));
    this.touches = new Map();
    svg.addEventListener("pointerdown", (e) => this.down(e)); svg.addEventListener("pointermove", (e) => this.move(e));
    for (const t of ["pointerup", "pointercancel"]) svg.addEventListener(t, (e) => this.up(e, t));
    svg.addEventListener("wheel", (e) => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, [e.offsetX, e.offsetY]); }, { passive: false });
    this.ro = new ResizeObserver(() => this.course && this.fit()); this.ro.observe(svg);
  }
  destroy() { this.ro.disconnect(); }
  // ---------- view: screen = matrix x world ----------
  show(course, hole) { this.course = course; this.hole = hole; this.drawShapes(); this.fit(); }
  fit() {
    const { width: W, height: H } = this.svg.getBoundingClientRect(); if (!W) return;
    const line = this.hole?.line, b = line ? pin(this.hole) : [0, 1], ball = this.marks.ball;
    // Frame from the ball to the green, but never closer than about 90 yards
    let a = line && ball && dist(ball, b) < dist(line[0], b) + 115 && dist(ball, b) > 15 ? ball : line?.[0] || [0, 0], len = dist(a, b) || 1;
    if (len < 90) { a = [b[0] + ((a[0] - b[0]) * 90) / len, b[1] + ((a[1] - b[1]) * 90) / len]; len = 90; }
    this.up_ = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]; this.W = W; this.H = H;
    // Leave room for the flag at the top and the credit at the bottom, and sit between the side panels
    const play = !!this.svg.closest(".play"); this.cx = W / 2 + (play ? 12 : 0); this.cy = H / 2 + (play ? 4 : 0);
    this.mid = line ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a;
    this.k = line ? Math.min((H - 92) / len, 5) : 0.6;
    if (!line && this.course.boundary) { // no hole yet: show the whole course
      const x = boxOf(this.course.boundary); this.mid = [(x[0] + x[2]) / 2, (x[1] + x[3]) / 2]; this.k = 0.94 * Math.min(W / (x[2] - x[0]), H / (x[3] - x[1]));
    }
    this.apply();
  }
  apply() {
    const [ux, uy] = this.up_, rx = uy, ry = -ux, k = this.k, [mx, my] = this.mid;
    this.world.setAttribute("transform", `matrix(${k * rx} ${-k * ux} ${k * ry} ${-k * uy} ${this.cx - k * (mx * rx + my * ry)} ${this.cy + k * (mx * ux + my * uy)})`);
    this.drawMarks(); clearTimeout(this.tt); this.tt = setTimeout(() => this.drawTiles(), 120);
  }
  toScreen(p) { const [ux, uy] = this.up_, dx = p[0] - this.mid[0], dy = p[1] - this.mid[1]; return [this.cx + this.k * (dx * uy - dy * ux), this.cy - this.k * (dx * ux + dy * uy)]; }
  toWorld([sx, sy]) { const [ux, uy] = this.up_, r = (sx - this.cx) / this.k, u = (this.cy - sy) / this.k; return [this.mid[0] + r * uy + u * ux, this.mid[1] - r * ux + u * uy]; }
  zoom(f, at) { const before = this.toWorld(at); this.k = Math.max(0.15, Math.min(8, this.k * f)); const after = this.toWorld(at); this.mid = [this.mid[0] + before[0] - after[0], this.mid[1] + before[1] - after[1]]; this.apply(); }
  // ---------- drawing ----------
  drawShapes() {
    const { course, hole } = this, s = [], faint = this.sat ? ' fill-opacity=".12"' : "", edge = this.sat ? ' stroke="#fff" stroke-width="1.2" vector-effect="non-scaling-stroke"' : "";
    for (const kind of ORDER) for (const a of course.areas) if (a.kind === kind) s.push(`<path d="${path(a.poly, 1)}" fill="${COLOUR[kind]}"${faint}${kind === "wood" && this.sat ? "" : edge}/>`);
    for (const l of course.streams) s.push(`<path d="${path(l)}" fill="none" stroke="${COLOUR.water}" stroke-width="3"/>`);
    if (course.boundary) s.push(`<path d="${path(course.boundary, 1)}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="7 5" vector-effect="non-scaling-stroke"/>`);
    if (hole?.green) s.push(`<path d="${path(hole.green, 1)}" fill="${COLOUR.green}"${faint} stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
    if (hole?.line) s.push(`<path d="${path(hole.line)}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.5" stroke-dasharray="3 6" vector-effect="non-scaling-stroke"/>`);
    this.shapes.innerHTML = s.join("");
  }
  setSatellite(on) { this.sat = on; this.drawShapes(); this.drawTiles(); }
  drawTiles() {
    if (!this.sat || !this.W) { this.tiles.innerHTML = ""; return; }
    // Work out which 256-pixel aerial photo squares cover the screen
    const o = this.course.origin, z = Math.max(15, Math.min(19, Math.round(Math.log2((this.k * 171000 * Math.cos((o.lat * Math.PI) / 180)) )))), n = 2 ** z;
    const tx = (lon) => ((lon + 180) / 360) * n, ty = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n; };
    const xy = (X, Y) => toXY((Math.atan(Math.sinh(Math.PI * (1 - (2 * Y) / n))) * 180) / Math.PI, (X / n) * 360 - 180, o);
    const c = [[0, 0], [this.W, 0], [0, this.H], [this.W, this.H]].map((p) => toLatLon(this.toWorld(p), o)), xs = c.map((p) => Math.floor(tx(p.lon))), ys = c.map((p) => Math.floor(ty(p.lat)));
    const out = [];
    for (let X = Math.min(...xs); X <= Math.max(...xs); X++) for (let Y = Math.min(...ys); Y <= Math.max(...ys) && out.length < 90; Y++) {
      const a = xy(X, Y), b = xy(X + 1, Y), d = xy(X, Y + 1);
      out.push(`<image href="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${Y}/${X}" width="1.004" height="1.004" preserveAspectRatio="none" transform="matrix(${b[0] - a[0]} ${b[1] - a[1]} ${d[0] - a[0]} ${d[1] - a[1]} ${a[0]} ${a[1]})"/>`);
    }
    this.tiles.innerHTML = out.join("");
  }
  setMarks(m) { Object.assign(this.marks, m); this.drawMarks(); }
  drawMarks() {
    if (!this.up_) return;
    const { ball, target, ends, shots } = this.marks, P = (p) => this.toScreen(p), s = [];
    const pills = (this.marks.hazards || []).map((z) => P(z.at));
    const label = (p, t, dx = 0) => { if (pills.some((q) => Math.abs(q[0] - p[0] - dx) < 36 && Math.abs(q[1] - p[1]) < 20)) dx = pills.some((q) => q[0] > p[0] + 8 && Math.abs(q[1] - p[1]) < 20) ? -46 : 26; s.push(`<text class="lbl" x="${p[0] + dx}" y="${p[1]}">${t}</text>`); };
    for (const e of ends || []) { const p = P(e); s.push(`<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#ffd23f" fill-opacity=".75"/>`); }
    if (this.hole?.line) { const p = P(pin(this.hole)); s.push(`<path d="M${p[0]} ${p[1]}v-26" stroke="#10201a" stroke-width="2.5"/><path d="M${p[0]} ${p[1] - 27}l15 6l-15 6z" fill="#d02a1e"/>`); }
    (shots || []).forEach((q, i) => { const p = P(q); s.push(`<circle cx="${p[0]}" cy="${p[1]}" r="9" fill="#10201a"/><text x="${p[0]}" y="${p[1] + 4}" text-anchor="middle" fill="#fff" style="font:700 13px Barlow,sans-serif">${i + 1}</text>`); });
    if (ball && target) {
      const a = P(ball), b = P(target), g = P(pin(this.hole));
      s.push(`<path d="M${a}L${b}L${g}" fill="none" stroke="#10201a" stroke-width="4.5" stroke-opacity=".5"/><path d="M${a}L${b}L${g}" fill="none" stroke="#fff" stroke-width="2.2"/>`);
      const left = dist(target, pin(this.hole));
      if (dist(a, b) > 55) label([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.round(dist(ball, target)), -20); if (left > 18 && dist(b, g) > 45) label([(b[0] + g[0]) / 2, (b[1] + g[1]) / 2], Math.round(left), -20);
      s.push(`<circle cx="${b[0]}" cy="${b[1]}" r="15" fill="#fff" fill-opacity=".25" stroke="#fff" stroke-width="3"/><circle cx="${b[0]}" cy="${b[1]}" r="2.5" fill="#fff"/>`);
    }
    // Yards to carry each bunker or stream
    for (const z of this.marks.hazards || []) { const p = P(z.at), t = Math.round(z.carry); s.push(`<rect x="${p[0] - 17}" y="${p[1] - 10}" width="34" height="19" rx="9.5" fill="${z.kind === "Bunker" ? "#f4e4b4" : "#a9d6f2"}"/><text x="${p[0]}" y="${p[1] + 4.5}" text-anchor="middle" fill="#10201a" style="font:700 14px Barlow,sans-serif">${t}</text>`); }
    if (ball) { const a = P(ball); s.push(`<circle cx="${a[0]}" cy="${a[1]}" r="9" fill="#1769d2" stroke="#fff" stroke-width="3"/>`); }
    this.markLayer.innerHTML = s.join("");
  }
  // ---------- fingers ----------
  at(e) { const r = this.svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  down(e) {
    this.svg.setPointerCapture(e.pointerId); const p = this.at(e); this.touches.set(e.pointerId, p); this.start = p; this.moved = this.touches.size > 1;
    const hit = (m) => m && dist(this.toScreen(m), p) < 28;
    this.drag = this.touches.size > 1 ? null : hit(this.marks.target) ? "target" : this.marks.canMoveBall && hit(this.marks.ball) ? "ball" : null;
  }
  move(e) {
    const was = this.touches.get(e.pointerId); if (!was) return;
    const now = this.at(e); if (dist(now, this.start) > 7) this.moved = true;
    if (this.touches.size === 2) {
      const other = [...this.touches.entries()].find(([id]) => id !== e.pointerId)[1], f = dist(now, other) / (dist(was, other) || 1);
      this.touches.set(e.pointerId, now); this.zoom(f, [(now[0] + other[0]) / 2, (now[1] + other[1]) / 2]); return;
    }
    this.touches.set(e.pointerId, now); if (!this.moved) return;
    if (this.drag) { this.setMarks({ [this.drag]: this.toWorld(now), ends: null }); return; }
    const a = this.toWorld(was), b = this.toWorld(now); this.mid = [this.mid[0] + a[0] - b[0], this.mid[1] + a[1] - b[1]]; this.apply();
  }
  up(e, type) {
    const p = this.touches.get(e.pointerId); if (!p) return; this.touches.delete(e.pointerId);
    if (type === "pointercancel") return;
    if (this.drag && this.moved) (this.drag === "ball" ? this.onBall : this.onTarget)?.(this.toWorld(p));
    else if (!this.moved && !this.touches.size) this.onTap ? this.onTap(this.toWorld(p)) : this.onTarget?.(this.toWorld(p));
    this.drag = null;
  }
}
