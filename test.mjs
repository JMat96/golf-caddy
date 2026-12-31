// Run with: node test.mjs
import assert from "node:assert";
import * as c from "./core.js";
import { parseCourse } from "./osm.js";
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
assert.equal(c.lieAt(course, H(1), [0, 351]), "green"); assert.equal(c.lieAt(course, H(1), [-9 , 218]), "fairway"); assert.equal(c.lieAt(course, H(1), [50, 200]), "trees"); assert.equal(c.lieAt(course, H(1), [-60, 200]), "ob");
const show = (n, from, lie, extra = {}) => { const t = performance.now(), r = c.caddy({ course, hole: H(n), from, lie, bag: c.DEFAULT_BAG, hcp: 12, winter: true, ...extra }), ms = performance.now() - t;
  const f = (x) => `${x.club} off ${x.off.toFixed(0)} cost ${x.cost.toFixed(2)} good ${(x.good * 100).toFixed(0)}% ob ${(x.ob * 100).toFixed(0)} wet ${(x.water * 100).toFixed(0)} trees ${(x.trees * 100).toFixed(0)} leaves ${x.left.toFixed(0)}`;
  console.log(`hole ${n} from ${c.dist(from, c.pin(H(n))).toFixed(0)} ${lie}: ${f(r.best)}  [${ms.toFixed(0)}ms]`); r.others.forEach((x) => console.log("     ", f(x))); return r; };
show(1, H(1).line[0], "tee"); show(2, H(2).line[0], "tee"); show(3, H(3).line[0], "tee"); show(7, H(7).line[0], "tee"); show(7, [630, 235], "fairway"); show(1, [0, 300], "rough"); show(1, [0, 335], "rough"); show(3, [210, 230], "fairway"); show(3, [255, 230], "trees");
// a left-pulling club should be aimed right
const l = c.caddy({ course: { ...course, areas: course.areas.filter((a) => a.kind === "green"), boundary: null }, hole: H(2), from: H(2).line[0], lie: "tee", hcp: 12, winter: false, bag: [{ name: "X", carry: 150, bias: -12, spread: 4 }] });
assert(l.best.off > 3, "aims right for a left miss"); 
console.log("par-4 360 from tee at 12:", c.expected("tee", 360, 12).toFixed(2), "all tests passed");
