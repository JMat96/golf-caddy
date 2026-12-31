// demo.js: a made-up nine-hole course, so the app can be tried (and tested) with no signal.
// It is built in the same shape OpenStreetMap sends, so it also checks the map reader.
import { toLatLon } from "./core.js";
export const DEMO = { type: "way", osm: 1, name: "Demo course (made up)", lat: 53.4, lon: -2.6 };
export function demoElements() {
  const geo = (pts) => pts.map((p) => toLatLon(p, DEMO)), els = [];
  const add = (tags, pts, id = els.length + 10) => els.push({ type: "way", id, tags, geometry: geo(pts) });
  const blob = (x, y, rx, ry, n = 14) => { const p = Array.from({ length: n }, (_, i) => [x + rx * Math.cos((i / n) * 6.283) * (1 + 0.1 * Math.sin(i * 2)), y + ry * Math.sin((i / n) * 6.283)]); return [...p, p[0]]; };
  add({ leisure: "golf_course" }, [[-45, -60], [900, -60], [900, 560], [-45, 560], [-45, -60]], 1);
  const lens = [[4, 351], [3, 150], [5, 480], [4, 333], [4, 303], [3, 187], [4, 398], [5, 465], [3, 170]];
  lens.forEach(([par, len], i) => {
    const x = i * 105, up = i % 2 === 0, Y = (d) => (up ? d : 480 - d), bend = par > 3 ? (i % 3) * 9 - 9 : 0, mid = len * 0.62;
    add({ golf: "hole", ref: String(i + 1), par: String(par), handicap: String([5, 17, 7, 11, 9, 13, 1, 3, 15][i]) }, par === 3 ? [[x, Y(0)], [x, Y(len)]] : [[x, Y(0)], [x + bend, Y(mid)], [x, Y(len)]]);
    add({ golf: "tee" }, [[x - 6, Y(-6)], [x + 6, Y(-6)], [x + 6, Y(6)], [x - 6, Y(6)], [x - 6, Y(-6)]]);
    add({ golf: "green" }, blob(x, Y(len), 12, 14));
    add({ golf: "bunker" }, blob(x + 19, Y(len - 9), 5, 7, 8));
    if (par > 3) {
      const L = [], R = []; for (let d = 110; d <= len - 22; d += 20) { const c = d < mid ? bend * d / mid : bend * (len - d) / (len - mid), w = 14 + 3 * Math.sin(d / 40); L.push([x + c - w, Y(d)]); R.unshift([x + c + w, Y(d)]); }
      add({ golf: "fairway" }, [...L, ...R, L[0]]);
      add({ golf: "bunker" }, blob(x + bend + 21, Y(225), 5, 9, 8));
    }
    if (i < 8) add({ natural: "wood" }, [[x + 38, 30], [x + 67, 30], [x + 67, 450], [x + 38, 450], [x + 38, 30]]);
  });
  add({ waterway: "stream" }, [[585, 372], [630, 366], [680, 373]]);
  return els;
}
