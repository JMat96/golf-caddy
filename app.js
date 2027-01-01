// app.js: the screens. The golf maths is in core.js, map drawing in map.js.
import * as C from "./core.js";
import { findCourses, downloadCourse, blankCourse, parseCourse, addKnownHoles, upgradePoulton, isPoulton, applyTee, toText, fromText } from "./osm.js";
import { DEMO, demoElements } from "./demo.js";
import { POULTON_MAP, POULTON_SHAPES } from "./poulton.js";
import { HoleMap } from "./map.js";

// ---------- Saved data (stays on this phone) ----------
const read = (k, d) => { try { return JSON.parse(localStorage.getItem("gc." + k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem("gc." + k, JSON.stringify(v)); return true; } catch { toast("Couldn't save. Your phone's storage may be full."); return false; } };
const month = new Date().getMonth();
const db = {
  courses: read("courses", {}), rounds: read("rounds", []), round: read("round", null), bag: read("bag", C.DEFAULT_BAG),
  set: { hcp: 11.9, winter: month < 3 || month > 9, sat: false, courseId: null, ...read("set", {}) },
};
const save = (...keys) => keys.map((k) => write(k, db[k])).every(Boolean);
// Brings anything saved by an older version up to date
function tidySaved() {
  for (const c of Object.values(db.courses)) {
    if (addKnownHoles(c)) save("courses");
    if (upgradePoulton(c)) { if (db.round?.courseId === c.id) db.round.tee = teeInfo(c); save("courses", "round"); }
    if (!isPoulton(c)) continue;
    const old = [db.round, ...db.rounds].filter((r) => r?.courseId === c.id && r.holes.some((h) => h.si === undefined)); // played on the wrong card
    for (const r of old) for (const h of r.holes) { h.par = c.tees[1].par[h.n - 1]; h.si = c.tees[1].si[h.n - 1]; }
    if (old.length) save("round", "rounds");
  }
}
// What a round needs to remember about the tees, even if the course is changed later
function teeInfo(c, i = c.tee) { const t = c.tees?.[i]; return t ? { name: t.name, rating: t.rating, slope: t.slope, par: t.par, ladies: !!t.ladies, gets: C.rated(t) ? C.courseHandicap(db.set.hcp, t) : null } : null; }

// ---------- Small helpers ----------
const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plus = (n) => (n > 0 ? "+" + n : n === 0 ? "level" : "−" + -n);
const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(1);
const LIES = { tee: "Tee", fairway: "Fairway", rough: "Rough", sand: "Bunker", deep: "Thick rough", trees: "Trees" };
const view = $("#view"), sheet = $("#sheet");
let tab = history.state?.tab || "play", toastTimer;
function toast(t) { const el = $("#toast"); el.textContent = t; el.popover = "manual"; if (el.showPopover) { if (el.matches(":popover-open")) el.hidePopover(); el.showPopover(); } /* in front of an open sheet */ el.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("on"), 3500); }
const actions = {}; // every button says what it does with data-act="name"
document.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) actions[b.dataset.act]?.(b.dataset, b); });
$("#tabs").addEventListener("click", (e) => { const t = e.target.dataset.tab; if (t) goTab(t); });
// The phone's back button goes from any tab to Play, then out of the app. So only leaving Play adds a
// step to the history. Sheets don't need one: Android's back button closes an open <dialog> by itself.
const TABS = [...document.querySelectorAll("#tabs button")].map((b) => b.dataset.tab);
function goTab(t) {
  if (t === "play" && history.state?.tab) return history.back(); // popstate shows Play
  if (t !== "play") history[history.state?.tab ? "replaceState" : "pushState"]({ tab: t }, "");
  showTab(t);
}
function showTab(t) { const by = TABS.indexOf(t) - TABS.indexOf(tab); tab = t; render(); slide(by, view.children); }
addEventListener("popstate", (e) => { if (sheet.open) sheet.close(); showTab(e.state?.tab || "play"); });
// New content glides in from the right (by > 0) or the left (by < 0)
function slide(by, els) {
  if (!by || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const el of els) el.animate([{ transform: `translateX(${by > 0 ? 40 : -40}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 200, easing: "cubic-bezier(.2,0,0,1)" });
}
const slideHole = (by) => slide(by, view.querySelectorAll(".top div, .map svg, .play > .page")); // the buttons stay put
function render() {
  document.querySelectorAll("#tabs button").forEach((b) => (b.dataset.tab === tab ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  play.map?.destroy(); play.map = null; shutPanel();
  ({ play: drawPlay, rounds: drawRounds, stats: drawStats, bag: drawBag, courses: drawCourses })[tab]();
  view.scrollTop = 0;
}

// ---------- GPS ----------
const gps = { pos: null, acc: null, error: null, watch: null };
function startGps() {
  if (gps.watch != null || !navigator.geolocation) return;
  gps.watch = navigator.geolocation.watchPosition((p) => { Object.assign(gps, { pos: { lat: p.coords.latitude, lon: p.coords.longitude }, acc: p.coords.accuracy * 1.094, error: null }); onGps(); },
    (e) => { gps.error = e.code === 1 ? "Location is blocked" : "No GPS yet"; onGps(); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
function stopGps() { if (gps.watch != null) navigator.geolocation.clearWatch(gps.watch); gps.watch = null; }
const whereAmI = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), () => no(new Error("I couldn't get your location. Check it's allowed for this site.")), { enableHighAccuracy: true, timeout: 15000 }) : no(new Error("This phone won't share its location.")));
let lock; // keeps the screen on during a round
async function keepAwake() { try { if (db.round && document.visibilityState === "visible") lock = await navigator.wakeLock?.request("screen"); } catch { /* not supported */ } }
document.addEventListener("visibilitychange", keepAwake);

// ======================== PLAY ========================
const play = { map: null, ball: null, plan: false, target: null, advice: null, pick: null, lie: "tee", lieSet: false, clubSet: null };
const course = () => db.courses[db.round?.courseId];
const isDemo = () => course()?.id === "way-1"; // made up, so there is no real photo of it
const photoOn = () => db.set.sat && !isDemo();
const hole = () => course().holes[db.round.at];
const card = () => db.round.holes[db.round.at];
// Competition mode. Rule 4.3a bans a device recommending a club or line from where the ball is
// during a round. It allows distances, forecasts, recording shots, and advice made beforehand.
// So nothing in this mode may call C.caddy() once the round has started.
const comp = () => !!db.round?.comp;
// Start from the tee you actually play: move along the hole if the card yardage differs from the map
function teeSpot(h) {
  if (h.placed != null && h.placed === h.tee) return h.line[0]; // put there by hand
  const len = C.lineLength(h.line), extra = len - (h.yards || len), [a, b] = h.line;
  if (extra > 4) return C.pointAlong(h.line, Math.min(extra, len * 0.4));
  if (extra < -4 && extra > -110) { const d = C.dist(a, b); return [a[0] + ((a[0] - b[0]) / d) * -extra, a[1] + ((a[1] - b[1]) / d) * -extra]; }
  return a;
}
const credit = () => (isDemo() ? "Made-up demo course" : `© OpenStreetMap${photoOn() ? ", Esri, Maxar, Earthstar Geographics" : ""}`);
const shotsText = (h) => { const n = C.shotsOn(h.si, db.round.tee?.gets); return n ? `, ${n > 0 ? `${n} shot${n > 1 ? "s" : ""}` : `give ${-n}`}` : ""; };
function drawPlay() {
  if (db.round && !course()) { db.round = null; save("round"); }
  if (!db.round) return drawStart();
  shutPanel();
  const h = hole(), done = db.round.holes.filter((x) => x.score), total = done.reduce((s, x) => s + x.score - x.par, 0), k = card();
  view.innerHTML = `<div class="play"><header class="top">
    <button data-act="card" aria-label="Score so far">${done.length ? `<b class="num">${(total > 0 ? "+" : "") + (total || "E")}</b>` : "Card"}</button>
    <button data-act="step" data-by="-1" aria-label="Previous hole">‹</button><div><h1>Hole ${h.n}</h1><small>Par ${k.par}${h.yards ? `, ${h.yards} yds` : ""}${shotsText(h)}</small></div><button data-act="step" data-by="1" aria-label="Next hole">›</button></header>
    ${h.line ? `<div class="map"><svg aria-label="Map of hole ${h.n}"></svg>
      <div class="yards"><span>Back <b class="num" id="yb"></b></span><b class="num" id="ym"></b><span>Front <b class="num" id="yf"></b></span><small id="src"></small></div>
      <div class="note">${credit()}</div></div>
    <div id="last"></div>
    <div class="panel"><button class="grab" id="caddy" data-act="more" aria-expanded="false" aria-controls="more"></button>
      <div id="more" hidden><div id="detail"></div>
        <div class="pair"><label>Club<select id="club">${comp() ? `<option value="">Pick a club</option>` : ""}${db.bag.map((b) => `<option>${esc(b.name)}</option>`).join("")}</select></label><label>Lie<select id="lie">${Object.entries(LIES).map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label></div>
        <div class="tools">${isDemo() ? "" : `<button data-act="sat" aria-pressed="${db.set.sat}">Photo</button>`}<button data-act="plan" id="plan"></button><button data-act="recentre">Reset map</button></div>
        <div id="tagged"></div><button class="cond" data-act="wind" id="windb"></button></div></div>` : `<div class="page" style="flex:1"><h2>This hole isn't on the map yet</h2><p>Place the tee and green on the aerial photo, and you'll get yardages and club advice.</p><button class="go" data-act="setup" data-n="${db.round.at}" data-id="${esc(db.round.courseId)}">Place tee and green</button></div>`}
    <div class="act">${h.line ? `<button class="go" data-act="log" id="log"></button>` : "<span></span>"}<button data-act="finish">${k.score ? `Scored ${k.score}, edit` : "Finish hole"}</button></div></div>`;
  if (!h.line) return;
  Object.assign(play, { ball: null, target: null, advice: null, pick: null, plan: false, lieSet: false, clubSet: null, fitAt: null });
  play.map = new HoleMap($(".map svg"), { onTarget: (p) => { play.target = p; play.aimed = true; play.pick = null; showMarks(); }, onBall: (p) => { play.ball = p; play.lieSet = false; refresh(true); } });
  play.map.sat = photoOn(); play.map.show(course(), h);
  $("#lie").onchange = (e) => { play.lie = e.target.value; play.lieSet = true; refresh(true); };
  $("#club").onchange = (e) => { play.clubSet = e.target.value; const o = play.advice && [play.advice.best, ...play.advice.others].find((x) => x.club === play.clubSet); if (o) choose(o); logLabel(); };
  swipePanel($("#caddy"));
  play.pinAt = "middle"; windLabel(); drawLast();
  play.learned = C.learn(db.bag, C.results(db.rounds)); // finished rounds only, so advice doesn't wander mid-round
  startGps(); keepAwake(); locate(true);
}
const DIRS = ["North", "North east", "East", "South east", "South", "South west", "West", "North west"];
function typedWeather() {
  const t = $("#wtemp").value;
  return { ...(db.round.wind || { from: 270 }), mph: Math.max(0, Math.min(60, +$("#wmph").value || 0)), temp: t === "" ? null : Math.max(-15, Math.min(45, +t)) };
}
function setWind(w) { db.round.wind = w; save("round"); windLabel(); play.stale = true; }
// c: the course. Returns { mph, from, temp, at }
async function forecast(c) {
  const { lat, lon } = c.origin, r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,wind_speed_10m,wind_direction_10m&wind_speed_unit=mph`, { signal: AbortSignal.timeout(10000) }).then((x) => (x.ok ? x.json() : Promise.reject())).catch(() => { throw new Error("Couldn't get the forecast. Set it by hand instead."); });
  return { mph: Math.round(r.current.wind_speed_10m), from: Math.round(r.current.wind_direction_10m), temp: Math.round(r.current.temperature_2m), at: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) };
}
const STYLES = { safe: "Play safe", normal: "Balanced", attack: "Attack" };
function windLabel() {
  const b = $("#windb"), w = db.round?.wind; if (!b) return;
  const way = w && DIRS[Math.round(w.from / 45) % 8], short = way?.split(" ").map((x) => x[0].toUpperCase()).join("");
  const wx = [w?.mph ? `${w.mph} mph ${comp() ? "from the " + way.toLowerCase() : short}` : w ? "No wind" : "Set the weather", w?.temp != null && `${w.temp}°C`].filter(Boolean).join(", ");
  b.innerHTML = `<span>${[wx, ...(comp() ? ["Competition mode"] : [`Pin ${play.pinAt || "middle"}`, STYLES[db.set.style || "normal"]])].join(" · ")}</span><span aria-hidden="true">›</span>`;
}
// What each club carries today, allowing for temperature and winter but not wind
const carriesToday = (clubs, temp, winter) => clubs.map((b) => ({ name: b.name, normal: Math.round(b.carry), today: Math.round(b.carry * C.conditionsFactor(temp, winter)) }));
const STRIKES = ["Good", "Fat", "Thin", "Shank"];
// The strip for tagging the shot you've just hit. Once tagged, it moves into the panel.
function drawLast() {
  const el = $("#last"), k = card(), s = k.shots.at(-1); if (!el) return;
  el.innerHTML = $("#tagged").innerHTML = ""; if (!s) return;
  const name = `Shot ${k.shots.length}, ${esc(s.club || "no club")}`;
  if (s.strike && !play.retag) { $("#tagged").innerHTML = `<div class="last done"><span>${k.end ? "Ball marked. " : ""}${name}: <b>${s.strike}${s.pen ? ", +1 penalty" : ""}</b></span><button data-act="retag">Change</button></div>`; return; }
  el.innerHTML = `<div class="last"><span>${k.end ? "Ball marked. " : ""}How was it? ${name}</span><div class="tags">${STRIKES.map((x) => `<button data-act="strike" data-v="${x}" aria-pressed="${s.strike === x}">${x}</button>`).join("")}<button data-act="pen" aria-pressed="${!!s.pen}">+1 pen</button><button data-act="undo">Undo</button></div></div>`;
}
function locate(force) {
  const h = hole(), here = gps.pos && C.toXY(gps.pos.lat, gps.pos.lon, course().origin), far = here ? C.beside(h.line, here).gap : Infinity;
  // Just walked off the last green? Then show this hole from its tee.
  const lastGreen = here && !(h.green && C.inside(here, h.green)) && course().areas.some((a) => a.kind === "green" && C.inside(here, a.poly));
  play.live = !play.plan && far < 400 && !lastGreen;
  if (play.live) {
    const moved = !play.ball || C.dist(play.ball, here) > 5; play.gpsAt = here;
    if (moved || force) { play.ball = here; play.lieSet = play.lieSet && !moved; }
    refresh(moved || force);
  } else {
    if (!play.ball || force) play.ball = card().shots.length && play.plan && play.ball ? play.ball : teeSpot(h);
    refresh(force);
  }
}
function onGps() { if (tab === "play" && play.map && !play.plan && !sheet.open) { const was = play.live; locate(false); if (play.live && !was) refresh(true); } else if (tab === "play" && play.map) status(); }
function status() {
  const el = $("#src"); if (!el) return;
  el.textContent = play.live ? `GPS ±${Math.max(1, Math.round(gps.acc))} yds` : play.plan ? "Planning" : gps.error ? "From tee, no GPS" : gps.pos ? "From the tee" : "Finding GPS";
  const p = $("#plan"); p.textContent = play.plan ? "Use GPS" : "Plan ahead"; p.setAttribute("aria-pressed", play.plan);
}
// The button names the club it will log. In competition mode that's blank until he picks one, so it's never a hint.
function logLabel() { const c = $("#club").value; $("#log").textContent = play.onGreen ? "Mark ball" : c ? `Log ${c}` : "Log shot"; }

// ---------- The pull-up panel: one line until you press or swipe it up ----------
let panelBack; // lets the phone's back button close the panel
function shutPanel() { play.open = false; panelBack?.destroy(); panelBack = null; }
function openPanel(on) {
  shutPanel(); play.open = on;
  if (on && window.CloseWatcher) { panelBack = new CloseWatcher(); panelBack.onclose = () => openPanel(false); }
  $("#more").hidden = !on; $("#caddy").setAttribute("aria-expanded", on); showMarks();
  if (on && !matchMedia("(prefers-reduced-motion: reduce)").matches) $(".panel").animate([{ transform: "translateY(80px)" }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2,0,0,1)" });
}
function swipePanel(el) {
  let y = 0;
  el.onpointerdown = (e) => { y = e.clientY; play.swiped = false; el.setPointerCapture(e.pointerId); };
  el.onpointerup = (e) => { const up = y - e.clientY; if (Math.abs(up) > 24) { play.swiped = true; if (up > 0 !== !!play.open) openPanel(up > 0); } };
}
function say(line, detail, small = "") { $("#caddy").innerHTML = `<span><b>${line}</b>${small && `<small>${small}</small>`}</span><i aria-hidden="true"></i>`; $("#detail").innerHTML = detail; }
function refresh(think) {
  const h = hole(), y = C.yardages(play.ball, h), round = (n) => Math.max(0, Math.round(n));
  $("#yf").textContent = round(y.front); $("#ym").textContent = round(y.middle); $("#yb").textContent = round(y.back); status();
  if (!play.lieSet) { const l = C.lieAt(course(), h, play.ball); play.lie = !card().shots.length && C.dist(play.ball, teeSpot(h)) < 30 ? "tee" : LIES[l] ? l : l === "green" ? "fairway" : "rough"; }
  $("#lie").value = play.lie; play.onGreen = C.lieAt(course(), h, play.ball) === "green"; logLabel();
  play.map.setMarks({ canMoveBall: !play.live });
  if (!think) return showMarks();
  if (!play.fitAt || C.dist(play.fitAt, play.ball) > 30) { play.fitAt = play.ball; play.map.marks.ball = play.ball; play.map.fit(); } // zoom in as you get closer
  play.target = null; play.aimed = false; play.hazards = []; play.advice = null; play.pick = null; showMarks();
  if (comp()) return drawFacts();
  say("Working it out…", ""); clearTimeout(play.timer);
  play.timer = setTimeout(() => {
    if (play.onGreen) { say("On the green", "<p>Mark your ball so the app learns from your approach, then finish the hole when you've putted out.</p>"); return; }
    play.hazards = C.hazardsAhead(course(), h, play.ball).slice(0, 4);
    play.advice = C.caddy({ course: course(), hole: h, from: play.ball, lie: play.lie, bag: play.learned.clubs, duffs: play.learned.duffs, hcp: db.set.hcp, winter: db.round.winter ?? db.set.winter, wind: db.round.wind, temp: db.round.wind?.temp, pinAt: play.pinAt, style: db.set.style || "normal" });
    if (play.advice) { play.clubSet = null; choose(play.advice.best); } else say("No suggestion from here", "");
  }, 40);
}
const pct = (x) => Math.round(x * 100) + "%";
function aimText(o) {
  const n = Math.round(o.off);
  return o.club === "Punch out" ? "back to the middle" : Math.abs(n) < 3 ? (o.atPin ? "at the middle" : "down the middle") : `${Math.abs(n)} yds ${n < 0 ? "left" : "right"}`;
}
const riskText = (o) => [["OB", o.ob], ["water", o.water], ["trees", o.trees], ["bunker", o.sand]].filter((x) => x[1] >= 0.02).map(([n, v]) => `${pct(v)} ${n}`).join(", ");
const hazardLine = () => (play.hazards?.length ? `<p class="haz">${play.hazards.map((z) => `<span>${z.kind}${z.side === "middle" ? "" : " " + z.side} <b>${Math.round(z.reach)}</b> to <b>${Math.round(z.carry)}</b></span>`).join("")}</p>` : "");
// Competition mode: distances only, plus the plan written before the round. The plan is the same
// wherever the ball is, so it never becomes advice based on the ball's position.
function drawFacts() {
  play.hazards = C.hazardsAhead(course(), hole(), play.ball).slice(0, 4); const p = card().plan;
  showMarks();
  say(p ? `${esc(p.club)}, <span>${esc(p.aim)}</span>` : "Distances only", `${hazardLine() || "<p>No mapped hazards ahead.</p>"}<p class="soft">Tap the map to measure to any point.</p>`, p ? "Your tee shot plan, made before the round" : "");
}
// One plain reason, comparing with the longest other club when it's riskier
function why(o, best, others) {
  if (o !== best) { const d = o.cost - best.cost; return d >= 0.05 ? ` Costs about ${d.toFixed(1)} of a shot more than ${esc(best.club)}.` : ` Scores about the same as ${esc(best.club)}${o.trouble > best.trouble + 0.01 ? ", with more risk" : ""}.`; }
  const t = [], big = others.filter((x) => x.left < best.left - 8 && x.trouble > best.trouble + 0.04).sort((a, b) => a.left - b.left)[0];
  if (big && !best.atPin) t.push(` ${esc(big.club)} gets you ${Math.round(best.left - big.left)} closer, but trouble goes from ${pct(best.trouble)} to ${pct(big.trouble)}.`);
  const w = C.windOn(db.round.wind, play.ball, C.pin(hole())), a = Math.round(Math.abs(w.along)), s = Math.round(Math.abs(w.across));
  if (a >= 4 || s >= 4) t.push(` Wind: ${[a >= 4 && `${a} mph ${w.along < 0 ? "into you" : "behind you"}`, s >= 4 && `${s} mph across to the ${w.across > 0 ? "right" : "left"}`].filter(Boolean).join(", ")}.`);
  const lost = db.round.wind?.temp != null && !o.club.includes("pitch") && o.club !== "Punch out" ? Math.round(play.learned.clubs.find((b) => b.name === o.club).carry * (C.conditionsFactor(db.round.wind.temp, false) - 1)) : 0;
  if (Math.abs(lost) >= 2) t.push(` ${db.round.wind.temp}°C ${lost < 0 ? "takes" : "adds"} about ${Math.abs(lost)} yds ${lost < 0 ? "off" : "to"} it.`);
  return t.join("");
}
function choose(o) {
  play.pick = o; play.target = o.aim; play.aimed = true; const { best, others } = play.advice, list = [best, ...others];
  say(`${esc(o.club)}, <span>${aimText(o)}</span>`, `<div class="opts">${list.map((x, i) => `<button data-act="option" data-i="${i}" aria-pressed="${x === o}">${esc(x.club)}<small>${pct(x.trouble)} risk</small></button>`).join("")}</div>
    <p class="stats"><span><b>${pct(o.good)}</b> ${o.atPin ? "green" : "fairway"}</span><span><b>${pct(o.trouble)}</b> trouble</span>${o.atPin ? "" : `<span><b>${Math.round(o.left)}</b> left</span>`}</p>
    <p>${riskText(o) ? `Misses: ${riskText(o)}.` : "Hardly any trouble."}${why(o, best, others)}</p>${hazardLine()}`);
  const club = o.club.replace(" pitch", ""), sel = $("#club"); if (db.bag.some((b) => b.name === club)) sel.value = club; else if (o.club === "Punch out") sel.value = db.bag.find((b) => b.name === "7-iron")?.name || sel.value;
  logLabel(); showMarks();
}
function showMarks() {
  if (!play.map) return;
  play.map.setMarks({ ball: play.ball, target: play.target, ends: play.open ? play.pick?.ends.filter((_, i) => i % 3 === 0) : null, hazards: play.open ? play.hazards : [], shots: card().shots.filter((s) => s.pos).map((s) => C.toXY(s.pos.lat, s.pos.lon, course().origin)) });
}
Object.assign(actions, {
  more: () => { if (play.swiped) play.swiped = false; else openPanel(!play.open); },
  card: () => { const d = db.round.holes.filter((x) => x.on); openSheet(`<div class="row"><h1>Scorecard</h1><button class="fix" data-act="close">Close</button></div><div class="holes" style="margin-top:14px">${d.map((x) => `<button data-act="goto" data-n="${x.n - 1}" class="${x.score >= x.par + 2 ? "dbl" : x.score && x.score < x.par ? "bird" : ""}" aria-label="Hole ${x.n}, ${x.score ? "scored " + x.score : "not played"}"><small>${x.n}</small><b>${x.score || "–"}</b></button>`).join("")}</div>${cardSummary(db.round, d.filter((x) => x.score))}<p class="soft">Tap a hole to go to it.</p><p><button data-act="endround" style="width:100%">End round</button></p>`); },
  goto: (d) => { const by = +d.n - db.round.at; db.round.at = +d.n; save("round"); play.stale = false; sheet.close(); drawPlay(); slideHole(by); },
  option: (d) => choose([play.advice.best, ...play.advice.others][d.i]),
  sat: () => { db.set.sat = !db.set.sat; save("set"); $("[data-act=sat]").setAttribute("aria-pressed", db.set.sat); $(".note").textContent = credit(); play.map.setSatellite(db.set.sat); },
  recentre: () => { play.map.fit(); if (play.advice) choose(play.advice.best); },
  plan: () => { play.plan = !play.plan; if (play.plan) { openPanel(false); toast("Drag the blue dot to plan from anywhere."); } locate(!play.plan); if (play.plan) refresh(true); },
  step: (d) => { const n = db.round.holes.length, r = db.round; for (let i = 0; i < n; i++) { r.at = (r.at + +d.by + n) % n; if (r.holes[r.at].on) break; } save("round"); drawPlay(); slideHole(+d.by); },
  log: () => {
    const h = hole(), k = card(), o = course().origin, here = C.toLatLon(play.ball, o), sim = !play.live;
    if (play.onGreen) { if (!sim) { k.end = here; save("round"); } navigator.vibrate?.(30); toast(sim ? "Now finish the hole." : "Marked. Finish the hole when you've putted out."); drawLast(); return; }
    if (!$("#club").value) { openPanel(true); toast("Pick the club you hit, then log it."); return; }
    const first = !k.shots.length && play.lie === "tee", d = first && h.yards ? h.yards : C.dist(play.ball, C.pin(h)), club = $("#club").value, mine = play.learned.clubs.find((b) => b.name === club), best = play.advice?.best;
    // sim marks shots logged from a planned spot rather than real GPS, so the app never learns from them
    k.shots.push({ d: Math.round(d), lie: play.lie, club, pen: 0, strike: null, sim, full: C.dist(play.ball, C.pin(h)) > mine.carry * 0.93, wind: db.round.wind, advised: best?.club ?? null, expected: best ? +best.cost.toFixed(2) : null, pos: here, aim: play.aimed && play.target ? C.toLatLon(play.target, o) : null }); save("round");
    navigator.vibrate?.(30); play.lieSet = false; play.retag = false; if (play.open) openPanel(false); if (comp()) $("#club").value = "";
    if (sim && (play.pick || play.target)) { play.plan = true; play.ball = play.pick?.middle || play.target; } // when planning, jump to where that shot usually ends up
    drawLast(); refresh(sim);
  },
  retag: () => { play.retag = true; drawLast(); },
  strike: (d) => { play.retag = false; const s = card().shots.at(-1); s.strike = s.strike === d.v ? null : d.v; save("round"); drawLast(); },
  pen: () => { const s = card().shots.at(-1); s.pen = s.pen ? 0 : 1; save("round"); drawLast(); },
  undo: () => { const k = card(); if (k.end) delete k.end; else { const s = k.shots.pop(); if (s.sim && !play.live) play.ball = C.toXY(s.pos.lat, s.pos.lon, course().origin); } save("round"); drawLast(); refresh(true); },
  wind: () => {
    const w = db.round.wind || { mph: 0, from: 270, temp: null }, list = comp() ? db.round.carries : carriesToday(play.learned.clubs, w.temp, db.round.winter);
    openSheet(`<div class="row"><h1>${comp() ? "Weather" : "Conditions"}</h1><button class="fix" data-act="close">Done</button></div>${comp() ? "" : `<div class="set"><b>Pin</b>${["front", "middle", "back"].map((v) => `<button data-act="setpin" data-v="${v}" aria-pressed="${play.pinAt === v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("")}</div><div class="set"><b>Style</b>${Object.entries(STYLES).map(([v, t]) => `<button data-act="setstyle" data-v="${v}" aria-pressed="${(db.set.style || "normal") === v}">${t}</button>`).join("")}</div>`}<p style="margin-top:16px"><button ${comp() ? 'class="go"' : ""} data-act="getwind" style="width:100%">${w.at ? `Update the forecast (last ${w.at})` : "Get the forecast"}</button></p><p class="soft">${comp() ? "Information only in competition mode. It doesn't change your distances, plan or carries." : "Forecast wind is measured in the open. Trees often shelter you, so turn it down if it feels calmer."}</p>
      <label class="count" style="grid-template-columns:1fr 110px"><b>Temperature, °C</b><input type="number" id="wtemp" min="-15" max="45" value="${w.temp ?? ""}"></label><label class="count" style="grid-template-columns:1fr 110px"><b>Wind, mph</b><input type="number" inputmode="numeric" id="wmph" min="0" max="60" value="${w.mph}"></label><h3>Blowing from</h3><div class="chips">${DIRS.map((n, i) => `<button data-act="wfrom" data-v="${i * 45}" aria-pressed="${Math.round(w.from / 45) % 8 === i}">${n}</button>`).join("")}</div>
      ${list ? `<h2>${comp() ? "Carries, worked out before you started" : "Your carries today"}</h2><table><tr><th>Club</th><th>Normal</th><th>${comp() ? "Before the round" : "Today"}</th></tr>${list.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.normal}</td><td><b>${x.today}</b></td></tr>`).join("")}</table><p class="soft">Allows for temperature${db.round.winter ? " and winter layers" : ""}, not wind. Normal means 20°C.</p>` : ""}<p class="soft">Weather data by Open-Meteo.com</p>`);
    $("#wmph").onchange = $("#wtemp").onchange = () => { setWind(typedWeather()); if (!comp()) { const t = sheet.scrollTop; actions.wind(); sheet.scrollTop = t; } };
  },
  setpin: (d) => { play.pinAt = d.v; play.stale = true; windLabel(); actions.wind(); },
  setstyle: (d) => { db.set.style = d.v; save("set"); play.stale = true; windLabel(); actions.wind(); },
  wfrom: (d) => { setWind({ ...typedWeather(), from: +d.v }); actions.wind(); },
  getwind: (d, b) => busy(b, "Checking…", async () => { setWind(await forecast(course())); actions.wind(); }),
  finish: () => editHole(db.round, db.round.at, () => { save("round"); if (db.round.holes.filter((x) => x.on).every((x) => x.score)) { drawPlay(); toast("That's every hole. Tap your score, top left, to end the round."); } else actions.step({ by: 1 }); }),
  endround: () => {
    const n = db.round.holes.filter((x) => x.score).length;
    openSheet(`<h1>End this round?</h1><p>${n ? `${n} hole${n > 1 ? "s" : ""} scored. It'll move to Rounds.` : "No holes scored, so there's nothing to save."}</p><div class="row">${n ? `<button class="go" data-act="saveround">Save round</button>` : ""}<button class="danger" data-act="binround">Delete it</button></div><p><button data-act="close" style="width:100%">Keep playing</button></p>`);
  },
  saveround: () => { const r = db.round; r.holes = r.holes.filter((x) => x.score); db.rounds.unshift(r); if (!save("rounds")) { db.rounds.shift(); return; } sortRounds(); db.round = null; save("round"); stopGps(); lock?.release?.(); sheet.close(); goTab("rounds"); openRound(db.rounds.indexOf(r)); },
  binround: () => { db.round = null; save("round"); stopGps(); lock?.release?.(); sheet.close(); render(); },
  close: () => sheet.close(),
});
function drawStart() {
  const list = Object.values(db.courses);
  view.innerHTML = `<div class="page"><h1>New round</h1>${list.length ? `<p><label>Course<br><select id="cs" style="width:100%">${list.map((c) => `<option value="${esc(c.id)}" ${c.id === db.set.courseId ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label></p><div id="tees"></div>
    <p>Holes</p><div class="row"><button data-act="start" data-from="0" data-to="18" class="go">All 18</button><button data-act="start" data-from="0" data-to="9">1 to 9</button><button data-act="start" data-from="9" data-to="18">10 to 18</button></div>
    <h2>Conditions</h2><label class="row"><span>Winter golf<br><small>The ball barely rolls, and layers cost you 2%. Temperature comes from the forecast.</small></span><input class="fix" type="checkbox" id="win" ${db.set.winter ? "checked" : ""}></label>
    <label class="row" style="margin-top:14px"><span>Competition or handicap card<br><small>Turns off live club advice, which the Rules don't allow. You get distances, shot logging and a plan made now, before you start.</small></span><input class="fix" type="checkbox" id="comp"></label>`
    : `<p>Pick a course to get started. It works with no signal.</p><p><button class="go" data-act="poulton" style="width:100%">Add Poulton Park</button></p><p><button data-act="demo" style="width:100%">Try the made-up demo course</button></p>`}</div>`;
  if (list.length) { drawTees(); $("#cs").onchange = () => { db.set.courseId = $("#cs").value; save("set"); drawTees(); }; }
  $("#win")?.addEventListener("change", (e) => { db.set.winter = e.target.checked; save("set"); });
}
const teeLine = (t) => `${C.total(t.yards).toLocaleString("en-GB")} yards, par ${C.total(t.par)}${C.rated(t) ? `, rating ${t.rating}, slope ${t.slope}` : ""}`;
const teeButtons = (c) => `<div class="chips">${c.tees.map((t, i) => `<button data-act="tee" data-id="${esc(c.id)}" data-i="${i}" aria-pressed="${i === c.tee}">${esc(t.name)}</button>`).join("")}</div>`;
function drawTees() {
  const c = db.courses[$("#cs").value], t = c.tees?.[c.tee], n = C.rated(t) ? C.courseHandicap(db.set.hcp, t) : null;
  $("#tees").innerHTML = t ? `<p style="margin-bottom:6px">Tees</p>${teeButtons(c)}<p class="soft">${teeLine(t)}${t.ladies ? " (ladies' card and ratings)" : ""}.${n != null ? ` <b>You get ${n} shot${n === 1 ? "" : "s"}</b> over 18 holes off ${db.set.hcp}.` : ""}</p>` : "";
}
// Points and handicap score under a scorecard
function cardSummary(r, holes) {
  const t = r.tee; if (!t || t.gets == null || !holes.length) return "";
  const diff = C.differential(holes, t, t.gets, r.hcp);
  return `<p><b>${C.total(holes.map((h) => C.points(h, t.gets)))} points</b> from ${holes.length} hole${holes.length > 1 ? "s" : ""}, off ${t.gets}, ${esc(t.name)} tees.${diff != null ? ` It counts as about <b>${diff.toFixed(1)}</b> towards your handicap.` : ""}</p>`;
}
actions.tee = (d) => {
  const c = db.courses[d.id]; if (db.round?.courseId === d.id) return toast("You're playing this one. End the round first.");
  applyTee(c, +d.i); save("courses"); if (sheet.open) openCourse(d.id); else drawTees();
};
actions.start = (d, b) => busy(b, "Starting…", async () => {
  const c = db.courses[$("#cs").value], isComp = $("#comp").checked, clubs = C.learn(db.bag, C.results(db.rounds)).clubs;
  // A competition plan has to be finished before the round, so it waits for the forecast
  const wx = isComp ? await forecast(c).catch(() => null) : null, plans = isComp ? await makePlan(c, +d.from, +d.to, b, wx) : []; db.set.courseId = c.id;
  db.round = { id: Date.now(), date: new Date().toLocaleDateString("en-CA"), courseId: c.id, course: c.name, tee: teeInfo(c), hcp: db.set.hcp, winter: db.set.winter, comp: isComp, wind: wx, carries: isComp ? carriesToday(clubs, wx?.temp, db.set.winter) : null, at: +d.from, holes: c.holes.map((h, i) => ({ n: h.n, par: h.par, si: h.si, on: i >= +d.from && i < +d.to, score: null, putts: null, firstPutt: null, shots: [], cause: null, again: null, plan: plans[i] || null })) };
  save("round", "set"); render(); if (!isComp) forecast(c).then((w) => { if (!db.round) return; setWind(w); play.stale = false; if (tab === "play" && play.map && !sheet.open) refresh(true); }).catch(() => {});
});
// Works out a tee shot for every hole before the round starts, using the forecast at that moment.
async function makePlan(c, from, to, b, wx) {
  const L = C.learn(db.bag, C.results(db.rounds)), out = [];
  for (let i = from; i < to; i++) {
    b.textContent = `Planning hole ${i + 1}…`; await new Promise((ok) => setTimeout(ok, 10));
    const h = c.holes[i]; if (!h.line) continue;
    const r = C.caddy({ course: c, hole: h, from: teeSpot(h), lie: "tee", bag: L.clubs, duffs: L.duffs, hcp: db.set.hcp, winter: db.set.winter, wind: wx, temp: wx?.temp, style: db.set.style || "normal" });
    if (r) out[i] = { club: r.best.club, aim: aimText(r.best) };
  }
  return out;
}

// ======================== HOLE SHEET (score, putts, what went wrong) ========================
function openSheet(html) { sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
let ed = null;
function editHole(round, i, done) {
  const h = round.holes[i]; ed = { round, i, done, h: structuredClone(h), fixed: h.score != null };
  if (ed.h.putts == null) ed.h.putts = 2;
  if (!ed.fixed) autoScore(); drawEdit();
}
const logged = (h) => h.shots.length + h.shots.reduce((s, x) => s + (x.pen || 0), 0);
function autoScore() { if (!ed.fixed) ed.h.score = ed.h.shots.length ? logged(ed.h) + ed.h.putts : ed.h.par; }
function drawEdit() {
  const { h } = ed, over = h.score - h.par, count = (label, key) => `<div class="count"><b>${label}</b><button data-act="bump" data-k="${key}" data-by="-1" aria-label="Fewer ${label.toLowerCase()}">−</button><span class="num">${h[key]}</span><button data-act="bump" data-k="${key}" data-by="1" aria-label="More ${label.toLowerCase()}">+</button></div>`;
  const gap = h.shots.length ? h.score - logged(h) - h.putts : 0, top = sheet.scrollTop;
  openSheet(`<div class="row"><h1>Hole ${h.n}, par ${h.par}</h1><button class="fix" data-act="close">Close</button></div>${count("Score", "score")}${count("Putts", "putts")}
    ${h.putts ? `<label class="count" style="grid-template-columns:1fr 170px"><b>First putt, feet</b><input type="number" inputmode="numeric" id="fp" min="0" max="200" value="${h.firstPutt ?? ""}"></label>` : ""}
    ${over >= 2 ? `<h3 style="margin-top:14px">What cost you?</h3><div class="chips">${C.CAUSES.map((c) => `<button data-act="cause" data-c="${c}" aria-pressed="${h.cause === c}">${c}</button>`).join("")}</div><h3>Would you pick the same club and target again?</h3><div class="chips"><button data-act="again" data-v="yes" aria-pressed="${h.again === "yes"}">Yes, bad swing</button><button data-act="again" data-v="no" aria-pressed="${h.again === "no"}">No, bad choice</button></div>` : ""}
    <h3 style="margin-top:16px">Shots before the green</h3>${h.shots.length ? "" : `<p class="soft">Add them here, or copy them from Shot Scope, to get strokes gained. Leave it empty if you just want the score.</p>`}${h.shots.length ? `<p class="soft">Yards to the pin, lie, club, and +1 for a penalty.</p>` : ""}
    ${h.shots.map((s, i) => `<div class="shot"><input type="number" inputmode="numeric" data-s="${i}" data-f="d" value="${s.d}" aria-label="Shot ${i + 1} yards to the pin"><select data-s="${i}" data-f="lie" aria-label="Shot ${i + 1} lie">${Object.entries(LIES).map(([v, t]) => `<option value="${v}" ${s.lie === v ? "selected" : ""}>${t}</option>`).join("")}</select><select data-s="${i}" data-f="club" aria-label="Shot ${i + 1} club"><option value="">Club</option>${db.bag.map((b) => `<option ${s.club === b.name ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select><button data-act="shotpen" data-i="${i}" aria-pressed="${!!s.pen}" aria-label="Shot ${i + 1} penalty">+1</button><button data-act="delshot" data-i="${i}" aria-label="Remove shot ${i + 1}">✕</button></div>`).join("")}
    <button data-act="addshot" style="margin-top:6px">Add a shot</button>
    ${gap ? `<p class="bad" style="color:var(--red)">${logged(h)} shots and ${h.putts} putts make ${logged(h) + h.putts}, not ${h.score}. Fix it and this hole counts for strokes gained.</p>` : ""}
    <p style="margin-top:18px"><button class="go" data-act="savehole" style="width:100%">Save ${h.score}</button></p>`);
  sheet.scrollTop = top;
}
sheet.addEventListener("change", (e) => {
  const t = e.target; if (!ed) return;
  if (t.id === "fp") ed.h.firstPutt = +t.value || null;
  else if (t.dataset.s != null) { ed.h.shots[t.dataset.s][t.dataset.f] = t.dataset.f === "d" ? +t.value || 0 : t.value; autoScore(); if (t.dataset.f !== "d") drawEdit(); }
});
Object.assign(actions, {
  bump: (d) => { ed.h[d.k] = Math.max(d.k === "score" ? 1 : 0, Math.min(20, ed.h[d.k] + +d.by)); if (d.k === "score") ed.fixed = true; else autoScore(); drawEdit(); },
  cause: (d) => { ed.h.cause = ed.h.cause === d.c ? null : d.c; drawEdit(); }, again: (d) => { ed.h.again = ed.h.again === d.v ? null : d.v; drawEdit(); },
  addshot: () => { const s = ed.h.shots; s.push({ d: s.length ? 100 : ed.round.courseId in db.courses ? db.courses[ed.round.courseId].holes[ed.h.n - 1].yards || 350 : 350, lie: s.length ? "fairway" : "tee", pen: 0 }); autoScore(); drawEdit(); },
  shotpen: (d) => { const s = ed.h.shots[d.i]; s.pen = s.pen ? 0 : 1; autoScore(); drawEdit(); },
  delshot: (d) => { ed.h.shots.splice(d.i, 1); autoScore(); drawEdit(); },
  savehole: () => { if (ed.h.score < ed.h.par + 2) ed.h.cause = ed.h.again = null; ed.round.holes[ed.i] = ed.h; const f = ed.done; ed = null; sheet.close(); f(); },
});

// ======================== ROUNDS ========================
const totals = (r) => ({ n: r.holes.length, score: r.holes.reduce((s, h) => s + h.score, 0), over: r.holes.reduce((s, h) => s + h.score - h.par, 0) });
// A plain line graph. points: numbers; labels: text under some of them
function lineChart(points, labels, name, { sign = true, zero = true } = {}) {
  const W = 360, H = 190, hi = Math.max(zero ? 1 : Math.min(...points) + 1, ...points), lo = zero ? Math.min(0, ...points) : Math.floor(Math.min(...points)), x = (i) => 34 + (points.length < 2 ? 150 : (i * (W - 70)) / (points.length - 1)), y = (v) => 156 - ((v - lo) * 136) / (hi - lo || 1);
  const step = hi - lo > 50 ? 20 : hi - lo > 25 ? 10 : hi - lo > 14 ? 5 : hi - lo > 6 ? 2 : 1; let g = "";
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<path d="M34 ${y(v)}H${W - 30}" stroke="#d5ddd8"/><text x="28" y="${y(v) + 4}" text-anchor="end">${sign && v > 0 ? "+" : ""}${v}</text>`;
  const every = Math.ceil(labels.length / 6), last = points.length - 1;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}">${g}<path d="M${points.map((p, i) => x(i) + " " + y(p)).join("L")}" fill="none" stroke="#10382a" stroke-width="3" stroke-linejoin="round"/>${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p)}" r="3.5" fill="#10382a"/>`).join("")}${labels.map((l, i) => (i % every === 0 ? `<text x="${x(i)}" y="180" text-anchor="middle">${esc(l)}</text>` : "")).join("")}<text x="${x(last) + 7}" y="${y(points[last]) + 4}" style="font-weight:700;fill:#10201a">${sign && points[last] > 0 ? "+" : ""}${+points[last].toFixed(1)}</text></svg>`;
}
const shortDate = (d) => { const [, m, day] = d.split("-"); return `${+day}/${+m}`; };
function tally(items) { const t = {}; items.forEach((x) => (t[x] = (t[x] || 0) + 1)); return Object.entries(t).sort((a, b) => b[1] - a[1]); }
function gains(rounds) { const sum = [0, 0, 0, 0]; let n = 0; for (const r of rounds) for (const h of r.holes) { const g = C.strokesGained(h, db.set.hcp); if (g) { n++; g.forEach((v, i) => (sum[i] += v)); } } return { sum, n }; }
function gainsHtml({ sum, n }, holes, per) {
  if (!n) return `<p class="soft">Log your shots, or add them to a hole afterwards, to see this.</p>`;
  per = per && n >= 9; // too few holes to scale up
  const v = sum.map((x) => (per ? (x / n) * 18 : x)), worst = v.indexOf(Math.min(...v));
  return `<div class="key">${C.AREAS.map((a, i) => `<div><span class="num ${v[i] >= 0 ? "good" : "bad"}">${signed(v[i])}</span><br><span class="soft">${a}</span></div>`).join("")}</div><p class="soft">Against a typical ${db.set.hcp} handicap${per ? ", per 18 holes" : ""}, from ${n} of ${holes} holes with every shot entered. The handicap baseline is an estimate.${v[worst] < -0.3 ? ` ${C.AREAS[worst]} cost you most.` : ""}</p>`;
}
function drawRounds() {
  const rs = db.rounds;
  view.innerHTML = `<div class="page"><h1>Rounds</h1>${rs.length ? "" : `<p>Your rounds will show up here. You can add ones you've already played too, so your stats and handicap start with some history.</p>`}<p><button data-act="past" style="width:100%">Add a past round</button></p><div class="list">${rs.map((r, i) => { const t = totals(r); return `<button data-act="round" data-i="${i}"><span>${esc(r.course)}<br><small>${shortDate(r.date)}, ${t.n} holes</small></span><b class="num" style="font-size:28px">${t.score} <small>${plus(t.over)}</small></b></button>`; }).join("")}</div></div>`;
}
const sortRounds = () => db.rounds.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
const today = () => new Date().toLocaleDateString("en-CA");
// ---------- Adding a round after the event ----------
let past = null;
actions.past = () => {
  const cs = Object.values(db.courses); if (!cs.length) return toast("Add a course first.");
  past = { id: cs.some((c) => c.id === db.set.courseId) ? db.set.courseId : cs[0].id, from: 0, to: 18, date: today(), v: {} }; past.tee = db.courses[past.id].tee; drawPast();
};
function drawPast() {
  const c = db.courses[past.id], t = c.tees?.[past.tee], top = sheet.scrollTop;
  openSheet(`<div class="row"><h1>Past round</h1><button class="fix" data-act="close">Close</button></div>
    <p><label>Course<br><select id="pc" style="width:100%">${Object.values(db.courses).map((x) => `<option value="${esc(x.id)}" ${x.id === past.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label></p><p><label>Date<br><input type="date" id="pd" value="${past.date}" max="${today()}" style="width:100%"></label></p>
    ${c.tees ? `<div class="chips">${c.tees.map((x, i) => `<button data-act="ptee" data-i="${i}" aria-pressed="${i === past.tee}">${esc(x.name)}</button>`).join("")}</div>` : ""}<div class="chips">${[[0, 18, "All 18"], [0, 9, "1 to 9"], [9, 18, "10 to 18"]].map(([a, b, n]) => `<button data-act="pholes" data-a="${a}" data-b="${b}" aria-pressed="${past.from === a && past.to === b}">${n}</button>`).join("")}</div>
    <table id="pt"><tr><th>Hole</th><th>Par</th><th>Score</th><th>Putts</th></tr>${c.holes.slice(past.from, past.to).map((h, j) => { const i = past.from + j, v = past.v[i] || {}; return `<tr><td><b>${h.n}</b></td><td>${t?.par[i] ?? h.par}</td>${["score", "putts"].map((k) => `<td><input type="number" inputmode="numeric" min="0" max="20" data-i="${i}" data-k="${k}" value="${v[k] ?? ""}" aria-label="Hole ${h.n} ${k}"></td>`).join("")}</tr>`; }).join("")}</table>
    <p class="soft">Leave putts blank if you don't remember. You can add shots to a hole afterwards.</p><p><button class="go" data-act="savepast" style="width:100%">Save round</button></p>`);
  sheet.scrollTop = top;
  $("#pc").onchange = (e) => { past.id = e.target.value; past.tee = db.courses[past.id].tee; drawPast(); };
  $("#pd").onchange = (e) => (past.date = e.target.value);
  $("#pt").onchange = (e) => { const { i, k } = e.target.dataset, v = e.target.value === "" ? null : Math.round(+e.target.value); (past.v[i] ||= {})[k] = v != null && v >= (k === "score" ? 1 : 0) && v <= 20 ? v : null; e.target.value = past.v[i][k] ?? ""; };
}
Object.assign(actions, {
  ptee: (d) => { past.tee = +d.i; drawPast(); }, pholes: (d) => { past.from = +d.a; past.to = +d.b; drawPast(); },
  savepast: () => {
    const c = db.courses[past.id], t = c.tees?.[past.tee], holes = [], mon = +past.date.slice(5, 7);
    if (!past.date || past.date > today()) return toast("Pick the day you played.");
    for (let i = past.from; i < past.to; i++) {
      const v = past.v[i]; if (!v?.score) continue;
      if (v.putts != null && v.putts >= v.score) return toast(`Hole ${i + 1} needs more shots than putts.`);
      holes.push({ n: i + 1, par: t?.par[i] ?? c.holes[i].par, si: (t ? t.si[i] : c.holes[i].si) || null, on: true, score: v.score, putts: v.putts ?? null, firstPutt: null, shots: [], cause: null, again: null, plan: null });
    }
    if (!holes.length) return toast("Put in at least one score.");
    const round = { id: Date.now(), date: past.date, courseId: c.id, course: c.name, tee: teeInfo(c, past.tee), hcp: db.set.hcp, winter: mon < 4 || mon > 10, comp: false, past: true, at: 0, holes };
    db.rounds.push(round); sortRounds(); if (!save("rounds")) { db.rounds.splice(db.rounds.indexOf(round), 1); return; }
    past = null; sheet.close(); drawRounds(); openRound(db.rounds.indexOf(round));
  },
});

// ======================== STATS ========================
const realRounds = () => db.rounds.filter((r) => r.courseId !== "way-1"); // the made-up demo course never counts
const diffOf = (r) => C.differential(r.holes, r.tee, r.tee?.gets, r.hcp);
// Every score that counts, newest first: rounds in the app, then any typed in from before
const record = () => [...realRounds().map((r) => ({ r, d: diffOf(r) })).filter((x) => x.d != null), ...(db.set.earlier || []).map((d) => ({ d }))];
let range = 20, trend = "over";
const TRENDS = {
  over: ["Over par", "Shots over par per nine holes", (s) => (s.over / s.n) * 9], greens: ["Greens", "Greens hit in regulation, percent", (s) => s.greens.pct], fairways: ["Fairways", "Fairways hit, percent", (s) => s.fairways.pct],
  putts: ["Putts", "Putts per nine holes", (s) => (s.putts == null ? null : s.putts * 9)], saves: ["Par saves", "Pars saved after missing the green, percent", (s) => s.saves.pct],
};
const share = (x) => (x.of ? `${Math.round(x.pct)}%` : "–"), outOf = (x) => (x.of ? `${x.made} of ${x.of}` : ""), many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const tile = (v, name, small = "") => `<div><span class="num">${v}</span><br><span class="soft">${name}${small ? `<br>${small}` : ""}</span></div>`;
function handicapHtml() {
  const rec = record(), now = C.handicapIndex(rec.map((x) => x.d)), mine = +db.set.hcp, steps = [];
  for (let k = rec.length; k-- > 0; ) if (rec[k].r) { const x = C.handicapIndex(rec.slice(k).map((y) => y.d)); if (x) steps.push([x.index, shortDate(rec[k].r.date)]); }
  const line = steps.slice(-12);
  return `<h2 style="margin-top:14px">Handicap</h2><div class="key">${tile(now ? now.index.toFixed(1) : "–", "Worked out here", now ? `Best ${now.use} of ${many(now.of, "score")}` : `Needs 3 scores, you have ${rec.length}`)}${tile(mine.toFixed(1), "The app is using", "Change it in Bag")}</div>
    ${line.length > 1 ? lineChart(line.map((x) => x[0]), line.map((x) => x[1]), "Line graph of your worked-out handicap after each round", { sign: false, zero: false }) : ""}
    ${now && now.index !== mine ? `<p><button data-act="usehcp" data-v="${now.index}" style="width:100%">Use ${now.index.toFixed(1)} in the app</button></p>` : ""}<p><button data-act="earlier" style="width:100%">${db.set.earlier?.length ? `Earlier scores (${db.set.earlier.length})` : "Add your earlier handicap scores"}</button></p>
    <details><summary>How this is worked out</summary><p class="soft">It uses full nines and 18s from tees with a rating and slope: your best 8 of the last 20 scores, or fewer while you build up. It leaves out the daily weather adjustment and the limits on how fast a handicap can rise. Nine-hole scores use an approximation. Your official handicap is on the England Golf app, and only rounds you register before teeing off count towards it. A round with live club advice can't be one of them.</p></details>`;
}
function drawStats() {
  const all = realRounds(), rs = all.slice(0, range), holes = rs.flatMap((r) => r.holes), s = C.stats(holes), dbl = holes.filter((h) => h.score >= h.par + 2);
  if (!all.length) { view.innerHTML = `<div class="page"><h1>Stats</h1><p>Play a round, or add a past one under Rounds, and this fills in.</p>${handicapHtml()}</div>`; return; }
  const causes = tally(dbl.map((h) => h.cause).filter(Boolean)), no = dbl.filter((h) => h.again === "no").length, yes = dbl.filter((h) => h.again === "yes").length, cost = dbl.reduce((t, h) => t + h.score - h.par - 1, 0);
  const T = TRENDS[trend], pts = [...rs].reverse().map((r) => [T[2](C.stats(r.holes)), shortDate(r.date)]).filter((x) => x[0] != null).slice(-20);
  const main = tally(rs.map((r) => r.courseId))[0][0], here = rs.filter((r) => r.courseId === main), hard = C.byHole(here), signedAvg = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(1);
  const holeTable = (x) => `<table><tr><th>Hole</th><th>To par</th><th>Best</th><th>Doubles</th><th>Played</th></tr>${x.map((h) => `<tr><td><b>${h.n}</b></td><td>${signedAvg(h.over)}</td><td>${h.best}</td><td>${h.doubles}</td><td>${h.played}</td></tr>`).join("")}</table>`;
  view.innerHTML = `<div class="page"><h1>Stats</h1>${handicapHtml()}
    <h2>Your game</h2><div class="chips">${[[5, "Last 5"], [20, "Last 20"], [9999, "All"]].map(([n, t]) => `<button data-act="range" data-n="${n}" aria-pressed="${range === n}">${t}</button>`).join("")}</div><p class="soft">${many(rs.length, "round")}, ${many(s.n, "hole")}</p>
    <div class="key">${tile(signedAvg((s.over / s.n) * 18), "To par, per 18")}${tile(s.putts == null ? "–" : (s.putts * 18).toFixed(1), "Putts per 18", s.puttHoles ? `${s.threePutts} three-putt${s.threePutts === 1 ? "" : "s"}` : "")}${tile(share(s.fairways), "Fairways hit", outOf(s.fairways) || "Needs your shots logged")}${tile(share(s.greens), "Greens in regulation", outOf(s.greens) || "Needs your putts")}${tile(share(s.saves), "Par saved after missing the green", outOf(s.saves))}${tile(s.pens == null ? "–" : (s.pens * 18).toFixed(1), "Penalties per 18", s.tracked ? `From ${many(s.tracked, "logged hole")}` : "Needs your shots logged")}${s.sand.of ? tile(share(s.sand), "Up and down from sand", outOf(s.sand)) : ""}${s.puttsOnGreen != null ? tile(s.puttsOnGreen.toFixed(2), "Putts when you hit the green") : ""}</div>
    <h2>Trend</h2><div class="chips">${Object.entries(TRENDS).map(([k, x]) => `<button data-act="trend" data-k="${k}" aria-pressed="${trend === k}">${x[0]}</button>`).join("")}</div><p class="soft">${T[1]}, each round</p>${pts.length > 1 ? lineChart(pts.map((x) => x[0]), pts.map((x) => x[1]), `Line graph: ${T[1]}, by round`, { sign: trend === "over" }) : "<p>Needs two rounds with this recorded.</p>"}
    <h2>Scoring</h2><table><tr><th></th><th>Average</th><th>Holes</th></tr>${s.byPar.filter((x) => x.n).map((x) => `<tr><td><b>Par ${x.par}s</b></td><td>${x.avg.toFixed(2)}</td><td>${x.n}</td></tr>`).join("")}<tr><th></th><th>Share</th><th>Holes</th></tr>${s.spread.map((x) => `<tr><td><b>${x.name}</b></td><td>${Math.round((100 * x.n) / s.n)}%</td><td>${x.n}</td></tr>`).join("")}</table>
    <h2>Hole by hole</h2><p class="soft">${esc(here[0].course)}, hardest first</p>${holeTable(hard.slice(0, 5))}${hard.length > 5 ? `<details><summary>Show the rest</summary>${holeTable(hard.slice(5))}</details>` : ""}
    <h2>Doubles or worse</h2>${dbl.length ? `<p>${dbl.length} in ${holes.length} holes. Making bogey on each would have saved ${many(cost, "shot")}.</p><div class="list">${causes.map(([c, n]) => `<div><span>${esc(c)}</span><b class="num" style="font-size:24px">${n}</b></div>`).join("")}</div>${yes + no ? `<p>${many(no, "bad choice")}, ${many(yes, "bad swing")}.</p>` : ""}` : "<p>None yet. Long may it last.</p>"}
    <h2>Strokes gained</h2>${gainsHtml(gains(rs), holes.length, true)}</div>`;
}
const redrawStats = () => { const t = view.scrollTop; drawStats(); view.scrollTop = t; };
Object.assign(actions, {
  range: (d) => { range = +d.n; redrawStats(); }, trend: (d) => { trend = d.k; redrawStats(); },
  usehcp: (d) => { db.set.hcp = +d.v; save("set"); redrawStats(); toast(`The app now uses ${(+d.v).toFixed(1)}.`); },
  earlier: () => openSheet(`<div class="row"><h1>Earlier scores</h1><button class="fix" data-act="close">Close</button></div><p>Copy your score differentials from the England Golf app, newest first, with a space between each. They look like 14.2, and they aren't the scores you shot.</p><p><textarea id="diffs" rows="5" style="width:100%" aria-label="Score differentials">${(db.set.earlier || []).join(" ")}</textarea></p><p class="soft">Up to 20. Leave out any round that's already in this app, or it'll count twice.</p><p><button class="go" data-act="saveearlier" style="width:100%">Save</button></p>`),
  saveearlier: () => {
    const v = $("#diffs").value.replace(/[−–]/g, "-").split(/[^0-9.+-]+/).filter(Boolean).map(Number);
    if (v.some((x) => !(x > -10 && x < 80))) return toast("One of those isn't a differential. They look like 14.2."); if (v.length > 20) return toast("That's more than 20. Just use the newest 20.");
    db.set.earlier = v; save("set"); sheet.close(); drawStats();
  },
});
actions.round = (d) => openRound(+d.i);
function openRound(i) {
  const r = db.rounds[i], t = totals(r); let run = 0;
  openSheet(`<div class="row"><h1>${esc(r.course)}</h1><button class="fix" data-act="close">Close</button></div><p><b class="num" style="font-size:44px">${t.score}</b> ${plus(t.over)}, ${t.n} holes, ${shortDate(r.date)}</p>
    <div class="holes">${r.holes.map((h, j) => `<button data-act="edhole" data-i="${i}" data-j="${j}" class="${h.score >= h.par + 2 ? "dbl" : h.score < h.par ? "bird" : ""}" aria-label="Hole ${h.n}, scored ${h.score}"><small>${h.n}</small><b>${h.score}</b></button>`).join("")}</div>${cardSummary(r, r.holes)}<p class="soft">Tap a hole to fix it or add its shots.</p>
    <div class="key">${(() => { const s = C.stats(r.holes), n = (x) => (x.of ? `${x.made}/${x.of}` : "–"); return tile(n(s.fairways), "Fairways") + tile(n(s.greens), "Greens") + tile(s.putts == null ? "–" : Math.round(s.putts * s.puttHoles), "Putts") + tile(n(s.saves), "Pars saved after missing the green"); })()}</div>
    <h2>Shots over par</h2>${lineChart(r.holes.map((h) => (run += h.score - h.par)), r.holes.map((h) => h.n), "Line graph of shots over par after each hole")}
    <h2>Strokes gained</h2>${gainsHtml(gains([r]), t.n)}<p style="margin-top:24px"><button class="danger" data-act="delround" data-i="${i}">Delete round</button></p>`);
}
actions.edhole = (d) => editHole(db.rounds[d.i], +d.j, () => { save("rounds"); drawRounds(); openRound(+d.i); });
actions.delround = (d, b) => { if (b.dataset.sure) { db.rounds.splice(d.i, 1); save("rounds"); sheet.close(); drawRounds(); } else { b.dataset.sure = 1; b.textContent = "Tap again to delete"; } };

// ======================== BAG ========================
function drawBag() {
  const shots = C.results(db.rounds), L = C.learn(db.bag, shots), side = (n) => (Math.abs(n) < 1 ? "straight" : `${Math.round(Math.abs(n))} ${n < 0 ? "left" : "right"}`);
  view.innerHTML = `<div class="page"><h1>Bag</h1><p class="soft">Carry is in yards. Miss is where the average shot ends up: minus is left. Spread is how far either side of that most shots finish. It started from your 30 December Trackman session.</p>
    <table><tr><th>Club</th><th>Carry</th><th>Miss</th><th>Spread</th><th>Caddy uses</th></tr>${db.bag.map((b, i) => `<tr><td><b>${esc(b.name)}</b></td>${["carry", "bias", "spread"].map((k) => `<td><input type="number" data-i="${i}" data-k="${k}" value="${b[k]}" aria-label="${esc(b.name)} ${k}"></td>`).join("")}<td>${L.clubs[i].n ? `<b>${Math.round(L.clubs[i].carry)}</b><br><small>${side(L.clubs[i].bias)}</small>` : "–"}</td></tr>`).join("")}</table>
    <p class="soft">Caddy uses blends your numbers with real shots from finished rounds. After about 10 tagged shots with a club, your own results count for more than what's typed in.</p>${L.tagged ? `<p>${shots.filter((s) => C.BAD_STRIKES.includes(s.strike)).length} of ${L.tagged} tagged shots were fat, thin or shanked.</p>` : ""}
    <h2>Handicap</h2><input type="number" step="0.1" id="hcp" value="${db.set.hcp}" style="width:120px" aria-label="Handicap"><p class="soft">Used for your shots and the club advice. Stats works one out from your rounds.</p>
    <h2>Shot database</h2><p>${allShots().length} shot${allShots().length === 1 ? "" : "s"} saved. The spreadsheet file has every one, with club, lie, distance, strike, weather and where it finished.</p><button data-act="csv">Save as a spreadsheet</button>
    <h2>Backup</h2><p class="soft">Everything is stored on this phone only, so save a copy now and then.</p><div class="row"><button data-act="backup">Save a copy</button><button data-act="restore">Load a copy</button></div><input type="file" id="file" accept=".json,application/json" hidden></div>`;
  view.querySelectorAll("table input").forEach((el) => (el.onchange = () => { const v = +el.value; if (el.dataset.k !== "bias" && !(v > 0)) { el.value = db.bag[el.dataset.i][el.dataset.k]; return toast("That needs to be above zero."); } db.bag[el.dataset.i][el.dataset.k] = v; save("bag"); }));
  $("#hcp").onchange = (e) => { const v = +e.target.value; if (v >= -8 && v <= 54 && e.target.value !== "") { db.set.hcp = v; save("set"); } else e.target.value = db.set.hcp; };
  $("#file").onchange = async (e) => {
    try {
      const j = JSON.parse(await e.target.files[0].text());
      if (j.app !== "golf-caddy" || !Array.isArray(j.rounds) || !Array.isArray(j.bag) || typeof j.courses !== "object") throw 0;
      const have = new Set(db.rounds.map((r) => r.id)); // adds missing rounds, never deletes any
      db.rounds = [...db.rounds, ...j.rounds.filter((r) => !have.has(r.id))]; sortRounds(); if (!db.set.earlier?.length && Array.isArray(j.earlier)) { db.set.earlier = j.earlier.filter(Number.isFinite); save("set"); } db.courses = { ...j.courses, ...db.courses }; db.bag = j.bag; tidySaved();
      if (save("rounds", "courses", "bag")) { drawBag(); toast("Copy loaded."); }
    } catch { toast("That file isn't a copy from this app."); }
  };
}
const allShots = () => db.rounds.flatMap((r) => r.holes.flatMap((h) => (h.shots || []).map((s, i) => ({ r, h, s, i, next: h.shots[i + 1]?.pos || h.end }))));
actions.csv = () => {
  const head = ["date", "course", "tees", "competition", "winter", "hole", "par", "shot", "club", "lie", "yards_to_pin", "went", "side_of_aim", "strike", "penalty", "wind_mph", "wind_from", "temp_c", "advised", "expected_strokes", "planned_only", "hole_score"];
  const rows = allShots().map(({ r, h, s, i, next }) => { const x = C.results([{ holes: [{ shots: [s], end: next }] }])[0]; return [r.date, r.course, r.tee?.name, !!r.comp, !!r.winter, h.n, h.par, i + 1, s.club, s.lie, s.d, x ? Math.round(x.length) : "", x?.side != null ? Math.round(x.side) : "", s.strike, s.pen || 0, s.wind?.mph, s.wind?.from, s.wind?.temp, s.advised, s.expected, !!s.sim, h.score]; });
  const cell = (v) => { v = String(v ?? ""); if (/^[=+@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  download("\ufeff" + [head, ...rows].map((x) => x.map(cell).join(",")).join("\n"), "golf-shots.csv", "text/csv");
};
function download(text, name, type) { const el = document.createElement("a"); el.href = URL.createObjectURL(new Blob([text], { type })); el.download = name; el.click(); setTimeout(() => URL.revokeObjectURL(el.href), 5000); }
actions.restore = () => $("#file").click();
actions.backup = () => download(JSON.stringify({ app: "golf-caddy", rounds: db.rounds, courses: db.courses, bag: db.bag, earlier: db.set.earlier || [] }), `golf-caddy-${new Date().toLocaleDateString("en-CA")}.json`, "application/json");

// ======================== COURSES ========================
let found = [];
function drawCourses() {
  const list = Object.values(db.courses);
  view.innerHTML = `<div class="page"><h1>Courses</h1>${list.length ? `<div class="list">${list.map((c) => { const n = c.holes.filter((h) => h.line).length; return `<button data-act="course" data-id="${esc(c.id)}"><span>${esc(c.name)}<br><small>${n} of 18 holes mapped${c.tees ? `, ${esc(c.tees[c.tee].name)} tees` : ""}</small></span><span class="soft">Edit</span></button>`; }).join("")}</div>` : ""}
    <h2>Add a course</h2><div class="list">${db.courses.poulton || list.some((c) => /poulton/i.test(c.name)) ? "" : `<button data-act="poulton"><span>Poulton Park<br><small>Built in</small></span><span class="soft">Add</span></button>`}<button data-act="near"><span>Find courses near me</span><span class="soft">Search</span></button><button data-act="own"><span>Map one myself<br><small>For courses missing from the map</small></span><span class="soft">Start</span></button><button data-act="demo"><span>Demo course<br><small>Made up, for trying things out</small></span><span class="soft">Add</span></button></div><div id="found"></div></div>`;
}
async function busy(b, text, job) { const was = b.innerHTML; b.disabled = true; b.textContent = text; try { await job(); } catch (e) { toast(e.message || "Something went wrong."); if (b.isConnected) { b.disabled = false; b.innerHTML = was; } } }
function addCourse(c) {
  db.courses[c.id] = c; if (!save("courses")) { delete db.courses[c.id]; return; } db.set.courseId = c.id; save("set"); render();
  const n = c.holes.filter((h) => h.line).length; toast(n === 18 ? `${c.name} is ready, and works offline.` : `${c.name}: ${n} of 18 holes mapped. You can place the rest yourself.`);
}
function listFound(cs) { found = cs; $("#found").innerHTML = cs.length ? `<h2>Found</h2><div class="list">${cs.slice(0, 20).map((c, i) => `<button data-act="get" data-i="${i}"><span>${esc(c.name)}<br><small>${c.away.toFixed(1)} miles away</small></span><span class="soft">Download</span></button>`).join("")}</div>` : "<p>No mapped courses within 5 miles.</p>"; $("#found").scrollIntoView({ behavior: "smooth" }); }
Object.assign(actions, {
  demo: () => addCourse(parseCourse(demoElements(), DEMO)),
  near: (d, b) => busy(b, "Searching…", async () => { const p = await whereAmI(), cs = await findCourses(p.lat, p.lon); drawCourses(); listFound(cs); }),
  get: (d, b) => busy(b, "Downloading…", async () => addCourse(await downloadCourse(found[d.i]))),
  poulton: () => addCourse(fromText(POULTON_SHAPES, POULTON_MAP)), // built in, so no download
  own: () => openSheet(`<h1>Map a course</h1><p>Do this at the course, or somewhere with its location. You'll place each tee and green on an aerial photo.</p><p><label>Name<br><input id="oname" style="width:100%"></label></p><div class="row"><button data-act="close">Cancel</button><button class="go" data-act="ownhere">Use where I am now</button></div>`),
  ownhere: (d, b) => { const name = $("#oname").value.trim(); if (!name) return toast("Give it a name first."); busy(b, "Finding you…", async () => { const p = await whereAmI(), c = blankCourse(name, p.lat, p.lon); sheet.close(); addCourse(c); openCourse(c.id); }); },
  course: (d) => openCourse(d.id),
  delcourse: (d, b) => { if (db.round?.courseId === d.id) return toast("You're playing this one. End the round first."); if (b.dataset.sure) { delete db.courses[d.id]; save("courses"); sheet.close(); render(); } else { b.dataset.sure = 1; b.textContent = "Tap again to delete"; } },
});
actions.addtee = (d) => {
  const c = db.courses[d.id]; if (db.round?.courseId === d.id) return toast("You're playing this one. End the round first.");
  (c.tees ||= []).push({ name: c.tees.length ? "New tee" : "Yellow", rating: null, slope: null, ...Object.fromEntries(["par", "yards", "si"].map((k) => [k, c.holes.map((h) => h[k])])) });
  applyTee(c, c.tees.length - 1); save("courses"); openCourse(d.id); toast("Now type in what's on the card.");
};
function openCourse(id) {
  const c = db.courses[id], t = c.tees?.[c.tee];
  openSheet(`<div class="row"><h1>${esc(c.name)}</h1><button class="fix" data-act="close">Close</button></div>${t ? `${teeButtons(c)}<p class="soft">${teeLine(t)}</p><div class="rate"><label>Name<input id="tname" value="${esc(t.name)}"></label><label>Rating<input type="number" step="0.1" id="trating" value="${t.rating ?? ""}"></label><label>Slope<input type="number" id="tslope" value="${t.slope ?? ""}"></label></div>` : ""}<p><button data-act="addtee" data-id="${esc(id)}">Add ${t ? "another tee" : "tees and ratings"}</button></p><p class="soft">Check this against the scorecard. OB is how many yards left or right of the hole's line it starts. Leave it blank if there isn't any.</p>
    <table id="card"><tr><th>Hole</th><th>Par</th><th>Yards</th><th>SI</th><th>OB left</th><th>OB right</th><th></th></tr>${c.holes.map((h, i) => `<tr><td><b>${h.n}</b></td>${["par", "yards", "si", "obLeft", "obRight"].map((k) => `<td><input type="number" inputmode="numeric" data-i="${i}" data-k="${k}" value="${h[k] ?? ""}" aria-label="Hole ${h.n} ${k}"></td>`).join("")}<td><button data-act="setup" data-id="${esc(id)}" data-n="${i}" style="padding:0 6px;font-size:14px;${h.line ? "" : "border-color:var(--red);color:var(--red)"}">Map</button></td></tr>`).join("")}</table>
    <label class="count" style="grid-template-columns:1fr 110px"><span><b>Trees start</b><br><small>Yards from the hole's line, where trees aren't on the map</small></span><input type="number" id="corr" value="${c.corridor}"></label>
    <details><summary>Map data, for fixing problems</summary><p class="soft" style="overflow-wrap:anywhere">${esc(`centre ${c.origin.lat},${c.origin.lon}, id ${c.id} |${toText(c)}`)}</p></details>
    <p><button class="danger" data-act="delcourse" data-id="${esc(id)}">Delete course</button></p>`);
  $("#card").onchange = (e) => { const { i, k } = e.target.dataset, v = +e.target.value || null; if (k === "par" && !(v >= 3 && v <= 6)) { e.target.value = c.holes[i].par; return toast("Par needs to be 3 to 6."); } c.holes[i][k] = v; if (t?.[k]) t[k][i] = v; save("courses"); const r = db.round; if (r?.courseId === id && (k === "par" || k === "si")) { r.holes[i][k] = v; r.tee = teeInfo(c); save("round"); } };
  for (const [el, k, lo, hi] of [["#trating", "rating", 25, 85], ["#tslope", "slope", 55, 155]]) if (t) $(el).onchange = (e) => { const v = +e.target.value || null; if (v && (v < lo || v > hi)) { e.target.value = t[k] ?? ""; return toast(`That should be between ${lo} and ${hi}.`); } t[k] = v; save("courses"); if (db.round?.courseId === id) { db.round.tee = teeInfo(c); save("round"); } };
  if (t) $("#tname").onchange = (e) => { t.name = e.target.value.trim() || t.name; save("courses"); };
  $("#corr").onchange = (e) => { c.corridor = Math.max(15, +e.target.value || 35); save("courses"); };
}
// Back from placing a tee or green returns to the course, like its Done button
sheet.addEventListener("cancel", (e) => { const b = e.target === sheet && $("[data-act=backcourse]", sheet); if (b) { e.preventDefault(); b.click(); } });
sheet.addEventListener("close", () => { ed = null; setup?.map.destroy(); setup = null; if (tab === "play") { if (play.stale && play.map) { play.stale = false; refresh(true); } else if (!play.map || !db.round) render(); } });

// ---------- Placing a tee and green by hand ----------
let setup = null;
actions.setup = (d) => {
  const c = db.courses[d.id], h = c.holes[d.n], back = tab === "courses";
  openSheet(`<div class="row"><h1>Hole ${h.n}</h1><button class="fix" data-act="${back ? "backcourse" : "close"}" data-id="${esc(d.id)}">Done</button></div><p id="tip"></p><div class="map" style="height:58dvh"><svg></svg><div class="note">Photo: Esri, Maxar, Earthstar Geographics. Map © OpenStreetMap</div></div><div class="row" style="margin-top:10px"><button data-act="place" data-w="tee">Place tee</button><button data-act="place" data-w="green">Place green</button></div>`);
  setup = { c, h, tee: h.line?.[0] || null, green: h.line ? C.pin(h) : null };
  setup.map = new HoleMap($(".map svg", sheet), { onTap: (p) => {
    if (setup.what === "tee") setup.tee = p; else { // use the real green if one is mapped there, or draw a rough circle
      const real = c.areas.find((x) => x.kind === "green" && (C.inside(p, x.poly) || C.dist(p, C.centre(x.poly)) < 15));
      h.green = real?.poly || Array.from({ length: 16 }, (_, i) => [p[0] + 12 * Math.cos((i / 16) * 6.283), p[1] + 13 * Math.sin((i / 16) * 6.283)]); setup.green = C.centre(h.green); }
    if (setup.tee && setup.green) { h.line = [setup.tee, ...(h.line?.slice(1, -1) || []), setup.green]; if (c.tees) h.placed = c.tee; else h.yards = Math.round(C.lineLength(h.line)); save("courses"); }
    setup.map.hole = h; setup.map.drawShapes(); setup.map.setMarks({ ball: setup.tee, shots: [] }); placing(setup.what === "tee" && !setup.green ? "green" : setup.what);
  } });
  setup.map.sat = true; const near = c.holes.slice(0, d.n).reverse().find((x) => x.line);
  setup.map.show(c, h.line ? h : { ...h, line: null }); setup.map.setMarks({ ball: setup.tee });
  if (!h.line && near) { setup.map.mid = C.pin(near); setup.map.apply(); }
  placing(setup.tee ? "green" : "tee");
};
function placing(w) { setup.what = w; $("#tip").textContent = `Tap the photo where the ${w === "tee" ? "tee" : "middle of the green"} is.${setup.h.line ? ` It measures ${Math.round(C.lineLength(setup.h.line))} yards.` : ""}`; sheet.querySelectorAll("[data-act=place]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.w === w)); }
actions.place = (d) => placing(d.w);
actions.backcourse = (d) => { setup?.map.destroy(); setup = null; openCourse(d.id); };

// ---------- Go ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
navigator.storage?.persist?.(); // ask the phone not to clear saved rounds
tidySaved();
render();
