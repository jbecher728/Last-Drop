/* Last Drop: blood trail camera, GPS tracking on OpenStreetMap, stands, deer trails, food plots and a season log.
   Everything is stored on this device (localStorage). No account, no server. */
(() => {
"use strict";
const VERSION = "1.0.0";
const KEY = "lastdrop.v1";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const Android = window.LastDropAndroid || null;

/* ---------------- data ---------------- */
function seasonFor(d = new Date()) { // deer seasons run Sep–Jan, so Jan–Jun belongs to last year's season
  const y = d.getMonth() < 6 ? d.getFullYear() - 1 : d.getFullYear();
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
const DEFAULTS = () => ({
  v: 1,
  settings: { units: "yd", rings: "20,30,40", vibe: true, step: 3, layer: "osm", camMode: 0, sens: 55, dried: false },
  season: seasonFor(), seasons: [seasonFor()],
  deer: [], places: [], activeDeer: null, recording: false, view: null
});
let S;
try { S = Object.assign(DEFAULTS(), JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { S = DEFAULTS(); }
S.settings = Object.assign(DEFAULTS().settings, S.settings);
if (!S.seasons.includes(S.season)) S.seasons.push(S.season);
let saveT = 0;
function save(now) {
  clearTimeout(saveT);
  const w = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("Couldn't save: storage is full. Save a backup and delete old deer."); } };
  now ? w() : (saveT = setTimeout(w, 400));
}
window.addEventListener("pagehide", () => save(true));
document.addEventListener("visibilitychange", () => { if (document.hidden) save(true); });

const deerById = id => S.deer.find(d => d.id === id);
const placeById = id => S.places.find(p => p.id === id);
const activeDeer = () => deerById(S.activeDeer);
const units = () => S.settings.units;
const D = m => Geo.fmtStr(m, units());

/* ---------------- catalogs ---------------- */
const ICON = {
  stand: '<path d="M7 21 10 3h4l3 18M8.5 12h7M8 16.5h8M9.5 7.5h5"/>',
  trail: '<path d="M4 20c4-2 3-6 7-8s6-1 9-8"/><circle cx="6" cy="18" r="1"/><circle cx="18" cy="6" r="1"/>',
  plot: '<path d="M4 6h16v12H4z"/><path d="M8 18v-5M12 18v-7M16 18v-5"/>',
  drop: '<path d="M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z"/>',
  shot: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  bed: '<ellipse cx="12" cy="14" rx="8" ry="5"/><path d="M8 13c2-2 6-2 8 0"/>',
  hair: '<path d="M6 18c2-6 4-10 8-14M10 19c1-5 3-8 6-11M14 20c1-3 2-5 4-7"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  rub: '<path d="M10 21V3M14 21V3M10 9l4-2M10 14l4-1"/>',
  scrape: '<path d="M4 16c3-4 13-4 16 0"/><path d="M8 11l2-5M12 10V4M16 11l-2-5"/>',
  cross: '<path d="M5 5l14 14M19 5 5 19"/>',
  water: '<path d="M3 15c3-3 6 3 9 0s6 3 9 0M3 10c3-3 6 3 9 0s6 3 9 0"/>',
  cam: '<rect x="4" y="7" width="16" height="12" rx="2"/><circle cx="12" cy="13" r="3"/><path d="M9 7l1-2h4l1 2"/>',
  car: '<path d="M4 16V11l2-5h12l2 5v5z"/><circle cx="7.5" cy="16.5" r="1.5"/><circle cx="16.5" cy="16.5" r="1.5"/>',
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  deer: '<path d="M7 3v4l3 3M17 3v4l-3 3M10 10h4l2 4-4 7-4-7z"/>'
};
const svg = (k, extra = "") => `<svg viewBox="0 0 24 24" ${extra}>${ICON[k] || ICON.pin}</svg>`;
const SIGN = {
  rub: { n: "Rub", c: "#8a5a2b", i: "rub" }, scrape: { n: "Scrape", c: "#6b4a2b", i: "scrape" },
  bed: { n: "Bedding area", c: "#556b2f", i: "bed" }, cross: { n: "Crossing / funnel", c: "#7a6a2a", i: "cross" },
  water: { n: "Water", c: "#2a6f9a", i: "water" }, cam: { n: "Trail camera", c: "#444", i: "cam" },
  car: { n: "Parking / access", c: "#555", i: "car" }, other: { n: "Other", c: "#666", i: "pin" }
};
const MARK = {
  blood: { n: "Blood", c: "#e0303c", i: "drop" }, shot: { n: "Shot spot", c: "#ff7a1a", i: "shot" },
  lastseen: { n: "Last seen", c: "#d4a017", i: "eye" }, bed: { n: "Bed / stopped", c: "#9c5", i: "bed" },
  hair: { n: "Hair / sign", c: "#b98", i: "hair" }, recovered: { n: "Recovered", c: "#2fa05a", i: "check" }
};
const BLOOD_LOOKS = {
  "": "Not sure",
  bright: "Bright red (muscle / heart)",
  pink: "Pink, bubbly (lungs)",
  dark: "Dark red (liver)",
  matter: "With food or green/brown matter (gut)"
};
const BLOOD_TIP = {
  pink: "Lung blood: deer usually goes down close. Follow it.",
  dark: "Liver hits often bed down. Many hunters back out and give it a few hours.",
  matter: "Gut hits push easily. Back out, mark it, and give it a long wait, or call a tracking dog.",
  bright: "Bright blood is often muscle. Watch whether it slows; call a dog if it dries up."
};
const PLOTS = ["", "Clover", "Brassicas / turnips", "Corn", "Soybeans", "Oats / winter rye", "Alfalfa", "Chicory", "Mix", "Other"];
const WEAPONS = ["", "Bow", "Crossbow", "Rifle", "Shotgun", "Muzzleloader", "Handgun"];
const HITS = ["", "Heart / lungs", "Liver", "Gut", "Shoulder", "Neck", "Ham / leg", "Unsure"];

/* ---------------- ui helpers ---------------- */
let toastT;
function toast(msg, ms = 2600) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hidden"), ms);
}
let sheetClose = null;
function openSheet(html, onClose) {
  $("#sheetBody").innerHTML = html;
  $("#sheet").classList.remove("hidden"); $("#sheetBack").classList.remove("hidden");
  $("#sheet").scrollTop = 0;
  sheetClose = onClose || null;
  return $("#sheetBody");
}
function closeSheet() {
  if ($("#sheet").classList.contains("hidden")) return false;
  $("#sheet").classList.add("hidden"); $("#sheetBack").classList.add("hidden");
  const f = sheetClose; sheetClose = null; if (f) f();
  return true;
}
$("#sheetBack").onclick = closeSheet;
function confirmSheet(title, text, yes, onYes, danger = true) {
  const b = openSheet(`<h3>${esc(title)}</h3><p class="sub">${esc(text)}</p>
    <div class="acts"><button class="chip" data-a="no">Cancel</button><button class="chip ${danger ? "danger" : "primary"}" data-a="yes">${esc(yes)}</button></div>`);
  b.querySelector('[data-a=no]').onclick = closeSheet;
  b.querySelector('[data-a=yes]').onclick = () => { closeSheet(); onYes(); };
}
const opt = (list, val, labels) => list.map((v, i) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(labels ? labels[i] : (v || "—"))}</option>`).join("");
const fmtDate = t => t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const ago = t => {
  if (!t) return ""; const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60); if (h < 48) return `${h} h ${m % 60} min ago`;
  return `${Math.round(h / 24)} days ago`;
};
const toLocalInput = t => { if (!t) return ""; const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = v => v ? new Date(v).getTime() : null;

function saveFile(name, mime, text) {
  if (Android && Android.saveFile) { Android.saveFile(name, mime, text); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* keep the screen awake while the camera or a track is running */
let wakeLock = null;
async function keepAwake(on) {
  if (Android && Android.keepScreenOn) { Android.keepScreenOn(!!on); return; }
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => wakeLock = null); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not allowed right now */ }
}
const updateAwake = () => keepAwake(curView === "cam" || (S.recording && !!activeDeer()));
document.addEventListener("visibilitychange", () => { if (!document.hidden) updateAwake(); });

/* ---------------- map ---------------- */
const LAYERS = {
  osm: { n: "OpenStreetMap", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", max: 19,
    att: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
  topo: { n: "Topo (OpenTopoMap)", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", max: 17, sub: "abc",
    att: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' },
  sat: { n: "Satellite (Esri)", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", max: 19,
    att: "Imagery © Esri, Maxar, Earthstar Geographics" }
};
const map = L.map("map", { zoomControl: false, attributionControl: true, maxZoom: 21, tap: true });
map.attributionControl.setPrefix(false);
let tile = null;
function setLayer(k) {
  const l = LAYERS[k] || LAYERS.osm;
  if (tile) map.removeLayer(tile);
  tile = L.tileLayer(l.url, { maxNativeZoom: l.max, maxZoom: 21, attribution: l.att, subdomains: l.sub || "abc", crossOrigin: true }).addTo(map);
  S.settings.layer = k; save();
}
setLayer(S.settings.layer);
if (S.view) map.setView(S.view.c, S.view.z); else map.setView([39.8, -98.6], 4);
let lastZ = map.getZoom();
map.on("zoomend", () => { if ((lastZ >= 18) !== (map.getZoom() >= 18)) renderPlaces(); lastZ = map.getZoom(); });
map.on("moveend", () => { S.view = { c: [map.getCenter().lat, map.getCenter().lng], z: map.getZoom() }; save(); });

const gPlaces = L.layerGroup().addTo(map), gRings = L.layerGroup().addTo(map), gDeer = L.layerGroup().addTo(map),
      gDraw = L.layerGroup().addTo(map), gRange = L.layerGroup().addTo(map), gMe = L.layerGroup().addTo(map);

const icoPin = (k, color, size = 30) => L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  html: `<div class="ld-ico" style="width:${size}px;height:${size}px;background:${color}">${svg(k)}</div>` });
const icoDrop = () => L.divIcon({ className: "", iconSize: [18, 18], iconAnchor: [9, 18], html: '<div class="ld-drop"></div>' });

function popupHtml(title, lines, btns) {
  return `<b>${esc(title)}</b>${lines.filter(Boolean).map(l => `<div>${l}</div>`).join("")}
    <div class="pop-btns">${btns.map(([a, t]) => `<button data-a="${a}">${esc(t)}</button>`).join("")}</div>`;
}
function bindPopup(layer, htmlFn, handlers) {
  layer.bindPopup(htmlFn, { maxWidth: 260 });
  layer.on("popupopen", e => {
    e.popup.getElement().querySelectorAll("button[data-a]").forEach(b => b.onclick = ev => {
      L.DomEvent.stop(ev); map.closePopup(); handlers[b.dataset.a] && handlers[b.dataset.a]();
    });
  });
}

function renderPlaces() {
  gPlaces.clearLayers(); gRings.clearLayers();
  const rings = (S.settings.rings || "").split(",").filter(Boolean).map(Number);
  for (const p of S.places) {
    let layer;
    if (p.kind === "stand") {
      layer = L.marker([p.lat, p.lng], { icon: icoPin("stand", "#b5651d", 32) });
      layer.bindTooltip(esc(p.name || "Stand"), { permanent: true, direction: "bottom", offset: [0, 12], className: "ld-label" });
      for (const r of rings) {
        const m = Geo.toMeters(r, units());
        L.circle([p.lat, p.lng], { radius: m, color: "#f2b544", weight: 1, opacity: .7, fill: false, dashArray: "4 6", interactive: false }).addTo(gRings);
        if (map.getZoom() >= 18) L.marker(Geo.dest([p.lat, p.lng], 90, m), { interactive: false,
          icon: L.divIcon({ className: "", iconSize: [40, 14], iconAnchor: [-2, 7], html: `<span style="font-size:10px;color:#f2b544;text-shadow:0 0 3px #000">${r}${units()}</span>` }) }).addTo(gRings);
      }
    } else if (p.kind === "trail") {
      layer = L.polyline(p.pts, { color: "#d9a441", weight: 4, opacity: .95, dashArray: "1 8", lineCap: "round" });
      L.polyline(p.pts, { color: "#000", weight: 7, opacity: .25, interactive: false }).addTo(gPlaces);
    } else if (p.kind === "plot") {
      layer = L.polygon(p.pts, { color: "#7dd35f", weight: 2, fillColor: "#7dd35f", fillOpacity: .22 });
      layer.bindTooltip(esc(p.name || "Food plot"), { permanent: true, direction: "center", className: "ld-label" });
    } else {
      const s = SIGN[p.sub] || SIGN.other;
      layer = L.marker([p.lat, p.lng], { icon: icoPin(s.i, s.c, 26) });
    }
    bindPopup(layer, () => placePopup(p), {
      guide: () => guideTo(placeCenter(p), p.name || placeName(p)),
      range: () => openRange(p.id),
      edit: () => editPlace(p),
      del: () => confirmSheet("Delete this?", `${placeName(p)} will be removed.`, "Delete", () => { S.places = S.places.filter(x => x !== p); save(); renderAll(); })
    });
    layer.addTo(gPlaces);
  }
}
function placeName(p) {
  if (p.name) return p.name;
  return { stand: "Stand", trail: "Deer trail", plot: "Food plot" }[p.kind] || (SIGN[p.sub] || SIGN.other).n;
}
function placeCenter(p) {
  if (p.pts && p.pts.length) {
    if (p.kind === "plot") { const n = p.pts.length; return [p.pts.reduce((s, q) => s + q[0], 0) / n, p.pts.reduce((s, q) => s + q[1], 0) / n]; }
    return p.pts[0];
  }
  return [p.lat, p.lng];
}
function placeInfo(p) {
  if (p.kind === "trail") return `Trail · ${D(Geo.pathLen(p.pts))}`;
  if (p.kind === "plot") return `${Geo.acres(Geo.area(p.pts)).toFixed(2)} acres${p.crop ? " · " + esc(p.crop) : ""}${p.planted ? " · planted " + esc(p.planted) : ""}`;
  if (p.kind === "stand") return `Stand${p.height ? " · " + esc(p.height) + " ft" : ""}${p.wind ? " · best wind " + esc(p.wind) : ""}`;
  return (SIGN[p.sub] || SIGN.other).n;
}
function placePopup(p) {
  const btns = [["guide", "Guide me"], ["edit", "Edit"], ["del", "Delete"]];
  if (p.kind === "stand") btns.splice(1, 0, ["range", "Range from here"]);
  const me = fix ? `${D(Geo.dist([fix.lat, fix.lng], placeCenter(p)))} from you` : "";
  return popupHtml(placeName(p), [placeInfo(p), p.notes ? esc(p.notes) : "", me], btns);
}

function renderDeer() {
  gDeer.clearLayers();
  for (const d of S.deer.filter(d => d.season === S.season)) {
    const act = d.id === S.activeDeer;
    if (d.track && d.track.length > 1) {
      L.polyline(d.track.map(p => [p[0], p[1]]), { color: act ? "#ff7a1a" : "#c56a2a", weight: act ? 5 : 3, opacity: act ? .95 : .7 }).addTo(gDeer);
    }
    if (d.standId && d.shot && placeById(d.standId)) {
      const s = placeById(d.standId);
      L.polyline([[s.lat, s.lng], d.shot], { color: "#ff7a1a", weight: 2, dashArray: "6 6", interactive: false }).addTo(gDeer);
    }
    for (const m of d.marks || []) {
      const mk = MARK[m.type] || MARK.blood;
      const layer = m.type === "blood" ? L.marker([m.lat, m.lng], { icon: icoDrop() }) : L.marker([m.lat, m.lng], { icon: icoPin(mk.i, mk.c, 26) });
      bindPopup(layer, () => popupHtml(`${mk.n} · ${d.name}`, [
        fmtDate(m.t), m.looks ? esc(BLOOD_LOOKS[m.looks]) : "", m.amount ? `Amount: ${esc(m.amount)}` : "", m.note ? esc(m.note) : "",
        fix ? `${D(Geo.dist([fix.lat, fix.lng], [m.lat, m.lng]))} from you` : ""
      ], [["guide", "Guide me"], ["edit", "Edit"], ["deer", "Deer"], ["del", "Delete"]]), {
        guide: () => guideTo([m.lat, m.lng], `${mk.n} · ${d.name}`),
        edit: () => editMark(d, m),
        deer: () => openDeer(d),
        del: () => { d.marks = d.marks.filter(x => x !== m); if (m.type === "shot") d.shot = null; save(); renderAll(); }
      });
      layer.addTo(gDeer);
    }
  }
}

/* ---------------- GPS & compass ---------------- */
let fix = null, meMarker = null, accCircle = null, followFirst = !S.view, heading = null;
function onFix(pos) {
  const c = pos.coords;
  fix = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, t: pos.timestamp, course: c.heading };
  $("#gpsMsg").classList.add("hidden");
  const ll = [fix.lat, fix.lng];
  if (!meMarker) {
    accCircle = L.circle(ll, { radius: fix.acc, color: "#2f8bff", weight: 1, fillOpacity: .1, interactive: false }).addTo(gMe);
    meMarker = L.marker(ll, { interactive: false, zIndexOffset: 1000,
      icon: L.divIcon({ className: "", iconSize: [20, 20], iconAnchor: [10, 10], html: '<div class="ld-me"><div class="cone hidden"></div></div>' }) }).addTo(gMe);
  } else { meMarker.setLatLng(ll); accCircle.setLatLng(ll).setRadius(fix.acc); }
  if (followFirst) { followFirst = false; map.setView(ll, 17); }
  recordPoint();
  updateRange();
  updatePill();
}
function onFixErr(e) {
  const m = $("#gpsMsg");
  m.textContent = e.code === 1 ? "Location is off for Last Drop. Allow location to track your path." : "Waiting for GPS…";
  m.classList.remove("hidden");
}
if (navigator.geolocation) navigator.geolocation.watchPosition(onFix, onFixErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
else onFixErr({ code: 2 });

function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === "number") h = 360 - e.alpha;
  if (h == null) return;
  const so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  heading = (h + so + 360) % 360;
  const cone = document.querySelector(".ld-me .cone");
  if (cone) { cone.classList.remove("hidden"); cone.style.transform = `rotate(${heading}deg)`; }
  updateArrow();
}
let compassOn = false;
async function startCompass() {
  if (compassOn) return;
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      if ((await DeviceOrientationEvent.requestPermission()) !== "granted") return;
    }
  } catch { return; }
  compassOn = true;
  if ("ondeviceorientationabsolute" in window) window.addEventListener("deviceorientationabsolute", onOrient);
  else window.addEventListener("deviceorientation", onOrient);
}
startCompass();

/* ---------------- tracking a deer ---------------- */
function recordPoint() {
  const d = activeDeer();
  if (!d || !S.recording || !fix || fix.acc > 35) return;
  d.track = d.track || [];
  const last = d.track[d.track.length - 1];
  if (last && Geo.dist(last, [fix.lat, fix.lng]) < Number(S.settings.step || 3)) return;
  d.track.push([+fix.lat.toFixed(6), +fix.lng.toFixed(6), Date.now()]);
  save();
  renderDeer();
}
function updatePill() {
  const d = activeDeer(), pill = $("#trackPill");
  if (!d || d.season !== S.season) { pill.classList.add("hidden"); return; }
  pill.classList.remove("hidden");
  $("#tpName").textContent = d.name;
  const blood = (d.marks || []).filter(m => m.type === "blood").length;
  const bits = [`${D(Geo.pathLen(d.track || []))} walked`, `${blood} blood`];
  if (d.shotAt) bits.push(`shot ${ago(d.shotAt)}`);
  $("#tpStats").textContent = bits.join(" · ");
  $("#tpRec").textContent = S.recording ? "Pause" : "Resume";
  $(".dot-live").classList.toggle("paused", !S.recording);
  $("#camDeer").textContent = `Tracking: ${d.name}`;
}
$("#tpRec").onclick = () => { S.recording = !S.recording; save(); updatePill(); updateAwake(); toast(S.recording ? "Recording your path" : "Paused"); };
$("#trackPill").onclick = e => { if (e.target.id !== "tpRec") openDeer(activeDeer()); };
setInterval(updatePill, 30000);

function setActive(d, rec = true) {
  S.activeDeer = d ? d.id : null; S.recording = !!d && rec;
  if (d && d.status !== "tracking") d.status = "tracking";
  save(); renderAll(); updateAwake();
}

// make sure there is a deer to attach a marker to, then run cb(deer)
function withDeer(cb) {
  const d = activeDeer();
  if (d) return cb(d);
  const open = S.deer.filter(x => x.season === S.season && x.status === "tracking");
  const b = openSheet(`<h3>Which deer is this for?</h3>
    <div class="cards">${open.map(x => `<button class="card" data-id="${x.id}" style="width:100%;text-align:left"><div class="ci" style="background:#5a1d22">${svg("deer")}</div><div class="cm"><b>${esc(x.name)}</b><span>${fmtDate(x.shotAt)}</span></div></button>`).join("")}</div>
    <div class="acts"><button class="chip primary" data-a="new">New deer, start tracking</button></div>`);
  b.querySelectorAll("[data-id]").forEach(el => el.onclick = () => { const x = deerById(el.dataset.id); setActive(x); closeSheet(); cb(x); });
  b.querySelector("[data-a=new]").onclick = () => { const x = newDeer(); setActive(x); closeSheet(); cb(x); };
}
function newDeer(extra = {}) {
  const n = S.deer.filter(d => d.season === S.season).length + 1;
  const d = Object.assign({ id: uid(), season: S.season, name: `Deer ${n}`, status: "tracking", created: Date.now(), shotAt: Date.now(),
    weapon: "", kind: "", points: "", hit: "", standId: "", shot: null, shotDist: null, shotBrg: null, notes: "", track: [], marks: [] }, extra);
  S.deer.push(d); save();
  return d;
}
function addMark(d, type, ll, extra = {}) {
  const m = Object.assign({ id: uid(), type, lat: ll[0], lng: ll[1], t: Date.now(), note: "" }, extra);
  d.marks = d.marks || []; d.marks.push(m);
  if (type === "shot") d.shot = ll;
  if (type === "recovered") { d.status = "recovered"; d.recoveredAt = m.t; if (S.activeDeer === d.id) { S.activeDeer = null; S.recording = false; } }
  save(); renderAll();
  return m;
}
const freshFix = () => fix && Date.now() - fix.t < 60000 ? [fix.lat, fix.lng] : null;

/* ---------------- placing things on the map ---------------- */
let draw = null; // {kind, sub, pts, onDone}
function startDraw(kind, hint, onDone, opts = {}) {
  closeRange();
  draw = { kind, pts: [], onDone, point: !!opts.point };
  $("#drawHint").textContent = hint;
  $("#drawUndo").classList.toggle("hidden", draw.point);
  $("#drawDone").textContent = draw.point ? "Use my GPS" : "Done";
  $("#drawBar").classList.remove("hidden");
  $(".map-fabs").classList.add("hidden");
  showView("map");
  redrawDraft();
}
function endDraw() { draw = null; gDraw.clearLayers(); $("#drawBar").classList.add("hidden"); $(".map-fabs").classList.remove("hidden"); }
function redrawDraft() {
  gDraw.clearLayers();
  if (!draw) return;
  const style = draw.kind === "plot" ? { color: "#7dd35f", fillOpacity: .25 } : { color: "#d9a441", weight: 4 };
  if (draw.pts.length > 1) (draw.kind === "plot" ? L.polygon : L.polyline)(draw.pts, style).addTo(gDraw);
  draw.pts.forEach(p => L.circleMarker(p, { radius: 6, color: "#fff", weight: 2, fillColor: "#ff7a1a", fillOpacity: 1 }).addTo(gDraw));
  if (!draw.point) {
    const extra = draw.kind === "plot" && draw.pts.length > 2 ? ` · ${Geo.acres(Geo.area(draw.pts)).toFixed(2)} acres`
      : draw.pts.length > 1 ? ` · ${D(Geo.pathLen(draw.pts))}` : "";
    $("#drawHint").textContent = (draw.kind === "plot" ? "Tap the corners of the food plot" : "Tap along the deer trail") + ` (${draw.pts.length} points${extra})`;
  }
}
$("#drawUndo").onclick = () => { if (draw) { draw.pts.pop(); redrawDraft(); } };
$("#drawCancel").onclick = endDraw;
$("#drawDone").onclick = () => {
  if (!draw) return;
  if (draw.point) {
    const ll = freshFix(); if (!ll) return toast("No GPS fix yet. Tap the map instead.");
    const f = draw.onDone; endDraw(); f(ll); return;
  }
  const need = draw.kind === "plot" ? 3 : 2;
  if (draw.pts.length < need) return toast(`Tap at least ${need} points first.`);
  const f = draw.onDone, pts = draw.pts; endDraw(); f(pts);
};
map.on("click", e => {
  const ll = [e.latlng.lat, e.latlng.lng];
  if (draw) {
    if (draw.point) { const f = draw.onDone; endDraw(); f(ll); return; }
    draw.pts.push(ll); redrawDraft(); return;
  }
  if (range) { range.target = ll; range.follow = false; updateRange(); }
});

function pickPoint(hint, cb) { startDraw("point", hint + " (or use your GPS)", cb, { point: true }); }

$("#btnAdd").onclick = () => {
  const d = activeDeer();
  const tile = (a, ic, color, label, small) => `<button data-a="${a}"><span class="ci" style="background:${color}">${svg(ic)}</span>${label}${small ? `<small>${small}</small>` : ""}</button>`;
  const b = openSheet(`<h3>Add to the map</h3>
    <p class="sub">${d ? `Deer marks go on <b>${esc(d.name)}</b>.` : "Deer marks start a new deer track if none is active."}</p>
    <div class="menu-grid">
      ${tile("blood", "drop", "#e0303c", "Blood", "at your GPS or tap")}
      ${tile("shot", "shot", "#ff7a1a", "Shot spot", "where it stood")}
      ${tile("lastseen", "eye", "#d4a017", "Last seen", "where it went")}
      ${tile("bedm", "bed", "#7a9c3a", "Bed / stopped", "pooled blood")}
      ${tile("hair", "hair", "#a8826b", "Hair / sign", "on the trail")}
      ${tile("recovered", "check", "#2fa05a", "Recovered", "ends tracking")}
    </div>
    <h3 style="margin-top:16px">Your property</h3>
    <div class="menu-grid">
      ${tile("stand", "stand", "#b5651d", "Stand", "blind or tree stand")}
      ${tile("trail", "trail", "#a57a1c", "Deer trail", "draw a line")}
      ${tile("plot", "plot", "#4f9a3a", "Food plot", "draw a zone")}
      ${tile("sign", "rub", "#6b4a2b", "Sign", "rub, scrape, water…")}
    </div>`);
  const mark = (type, label) => () => { closeSheet(); withDeer(dd => pickPoint(`Tap where the ${label} is`, ll => {
    const m = addMark(dd, type, ll); if (type !== "recovered") editMark(dd, m, true); else toast(`${dd.name} recovered. Nice work.`);
  })); };
  const H = {
    blood: mark("blood", "blood"), shot: mark("shot", "deer stood at the shot"), lastseen: mark("lastseen", "deer was last seen"),
    bedm: mark("bed", "bed or pooled blood"), hair: mark("hair", "hair or sign"), recovered: mark("recovered", "deer was recovered"),
    stand: () => { closeSheet(); pickPoint("Tap where the stand is", ll => { const p = { id: uid(), kind: "stand", lat: ll[0], lng: ll[1], name: "" }; S.places.push(p); save(); renderAll(); editPlace(p, true); }); },
    trail: () => { closeSheet(); startDraw("trail", "Tap along the deer trail", pts => { const p = { id: uid(), kind: "trail", pts, name: "" }; S.places.push(p); save(); renderAll(); editPlace(p, true); }); },
    plot: () => { closeSheet(); startDraw("plot", "Tap the corners of the food plot", pts => { const p = { id: uid(), kind: "plot", pts, name: "", crop: "" }; S.places.push(p); save(); renderAll(); editPlace(p, true); }); },
    sign: () => { closeSheet(); pickPoint("Tap where the sign is", ll => { const p = { id: uid(), kind: "point", sub: "rub", lat: ll[0], lng: ll[1], name: "" }; S.places.push(p); save(); renderAll(); editPlace(p, true); }); }
  };
  b.querySelectorAll("[data-a]").forEach(el => el.onclick = H[el.dataset.a]);
};

/* ---------------- editors ---------------- */
function editPlace(p, isNew) {
  const kindLabel = placeName({ ...p, name: "" });
  let extra = "";
  if (p.kind === "stand") extra = `<div class="two">
      <label class="f">Height (ft)<input type="number" inputmode="numeric" name="height" value="${esc(p.height || "")}"></label>
      <label class="f">Best wind<select name="wind">${opt(["", "N", "NE", "E", "SE", "S", "SW", "W", "NW"], p.wind || "")}</select></label></div>`;
  if (p.kind === "plot") extra = `<div class="two">
      <label class="f">Crop<select name="crop">${opt(PLOTS, p.crop || "")}</select></label>
      <label class="f">Planted<input type="text" name="planted" placeholder="e.g. Aug 2026" value="${esc(p.planted || "")}"></label></div>
      <p class="sub">${Geo.acres(Geo.area(p.pts)).toFixed(2)} acres</p>`;
  if (p.kind === "trail") extra = `<p class="sub">${D(Geo.pathLen(p.pts))} long</p>`;
  if (p.kind === "point") extra = `<label class="f">Type<select name="sub">${Object.entries(SIGN).map(([k, v]) => `<option value="${k}" ${k === p.sub ? "selected" : ""}>${v.n}</option>`).join("")}</select></label>`;
  const b = openSheet(`<h3>${isNew ? "New" : "Edit"} ${esc(kindLabel.toLowerCase())}</h3>
    <label class="f">Name<input type="text" name="name" value="${esc(p.name || "")}" placeholder="${esc(kindLabel)}"></label>
    ${extra}
    <label class="f">Notes<textarea name="notes">${esc(p.notes || "")}</textarea></label>
    <div class="acts">${isNew ? "" : '<button class="chip danger" data-a="del">Delete</button>'}${p.kind !== "point" && !isNew ? '<button class="chip" data-a="redraw">Move / redraw</button>' : ""}<button class="chip primary" data-a="ok">Save</button></div>`);
  b.querySelector("[data-a=ok]").onclick = () => {
    b.querySelectorAll("[name]").forEach(el => p[el.name] = el.value.trim());
    save(); renderAll(); closeSheet();
  };
  const del = b.querySelector("[data-a=del]");
  if (del) del.onclick = () => confirmSheet("Delete this?", `${placeName(p)} will be removed.`, "Delete", () => { S.places = S.places.filter(x => x !== p); save(); renderAll(); });
  const rd = b.querySelector("[data-a=redraw]");
  if (rd) rd.onclick = () => {
    closeSheet();
    if (p.kind === "stand") pickPoint("Tap the new stand spot", ll => { p.lat = ll[0]; p.lng = ll[1]; save(); renderAll(); });
    else startDraw(p.kind, p.kind === "plot" ? "Tap the corners of the food plot" : "Tap along the deer trail", pts => { p.pts = pts; save(); renderAll(); });
  };
}

function editMark(d, m, isNew) {
  const mk = MARK[m.type] || MARK.blood;
  const blood = m.type === "blood";
  const b = openSheet(`<h3>${esc(mk.n)}${isNew ? " marked" : ""}</h3>
    <p class="sub">${esc(d.name)} · ${fmtDate(m.t)}</p>
    ${blood ? `<label class="f">Blood looks<select name="looks">${Object.entries(BLOOD_LOOKS).map(([k, v]) => `<option value="${k}" ${k === (m.looks || "") ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
    <label class="f">Amount<select name="amount">${opt(["", "Specks", "Drops", "Steady trail", "Pool / heavy"], m.amount || "")}</select></label>
    <p class="sub" id="bTip"></p>` : ""}
    <label class="f">Note<textarea name="note">${esc(m.note || "")}</textarea></label>
    <div class="acts"><button class="chip danger" data-a="del">Delete</button><button class="chip primary" data-a="ok">Save</button></div>`);
  const tip = () => { const t = b.querySelector("#bTip"); if (t) t.textContent = BLOOD_TIP[b.querySelector("[name=looks]").value] || ""; };
  if (blood) { b.querySelector("[name=looks]").onchange = tip; tip(); }
  b.querySelector("[data-a=ok]").onclick = () => { b.querySelectorAll("[name]").forEach(el => m[el.name] = el.value.trim()); save(); renderAll(); closeSheet(); };
  b.querySelector("[data-a=del]").onclick = () => { d.marks = d.marks.filter(x => x !== m); if (m.type === "shot") d.shot = null; save(); renderAll(); closeSheet(); };
}

function openDeer(d, isNew) {
  if (!d) return;
  const stands = S.places.filter(p => p.kind === "stand");
  const blood = (d.marks || []).filter(m => m.type === "blood").length;
  const shotLine = d.shotDist ? `${D(d.shotDist)} at ${Math.round(d.shotBrg)}° ${Geo.card(d.shotBrg)} from ${esc((placeById(d.standId) || {}).name || "stand")}` : "";
  const act = S.activeDeer === d.id;
  const b = openSheet(`<h3>${isNew ? "New deer" : esc(d.name)}</h3>
    <div class="kv"><span>Status</span><span><span class="status ${d.status}">${esc(d.status)}</span>${act ? (S.recording ? " · recording path" : " · paused") : ""}</span>
      <span>Path walked</span><span>${D(Geo.pathLen(d.track || []))} · ${blood} blood marks</span>
      ${shotLine ? `<span>Shot</span><span>${shotLine}</span>` : ""}
      ${d.recoveredAt ? `<span>Recovered</span><span>${fmtDate(d.recoveredAt)}${d.shotAt ? ` (${Math.round((d.recoveredAt - d.shotAt) / 60000)} min after the shot)` : ""}</span>` : ""}</div>
    <label class="f">Name<input type="text" name="name" value="${esc(d.name)}"></label>
    <div class="two">
      <label class="f">Shot time<input type="datetime-local" name="shotAt" value="${toLocalInput(d.shotAt)}"></label>
      <label class="f">Weapon<select name="weapon">${opt(WEAPONS, d.weapon)}</select></label>
      <label class="f">Deer<select name="kind">${opt(["", "Buck", "Doe", "Button buck", "Unknown"], d.kind)}</select></label>
      <label class="f">Points<input type="number" inputmode="numeric" name="points" value="${esc(d.points)}"></label>
      <label class="f">Hit<select name="hit">${opt(HITS, d.hit)}</select></label>
      <label class="f">Stand<select name="standId"><option value="">—</option>${stands.map(s => `<option value="${s.id}" ${s.id === d.standId ? "selected" : ""}>${esc(placeName(s))}</option>`).join("")}</select></label>
    </div>
    <label class="f">Notes (reaction, wind, weight…)<textarea name="notes">${esc(d.notes || "")}</textarea></label>
    <div class="acts">
      ${act ? `<button class="chip" data-a="pause">${S.recording ? "Pause path" : "Resume path"}</button><button class="chip" data-a="stop">Stop tracking</button>`
            : `<button class="chip" data-a="track">${d.status === "tracking" ? "Track this deer" : "Resume tracking"}</button>`}
      <button class="chip" data-a="map">Show on map</button>
      <button class="chip" data-a="gpx">Export GPX</button>
    </div>
    <div class="acts">
      ${d.status !== "recovered" ? '<button class="chip" data-a="rec">Recovered here</button>' : ""}
      ${d.status !== "lost" ? '<button class="chip" data-a="lost">Mark lost</button>' : ""}
      <button class="chip danger" data-a="del">Delete</button>
      <button class="chip primary" data-a="ok">Save</button>
    </div>`);
  const collect = () => b.querySelectorAll("[name]").forEach(el => {
    d[el.name] = el.name === "shotAt" ? fromLocalInput(el.value) : el.value.trim();
  });
  const A = {
    ok: () => { collect(); save(); renderAll(); closeSheet(); },
    pause: () => { collect(); S.recording = !S.recording; save(); renderAll(); updateAwake(); closeSheet(); },
    stop: () => { collect(); S.activeDeer = null; S.recording = false; save(); renderAll(); updateAwake(); closeSheet(); },
    track: () => { collect(); setActive(d); closeSheet(); showView("map"); toast(`Tracking ${d.name}. Your path is recording.`); },
    map: () => { collect(); save(); closeSheet(); showDeerOnMap(d); },
    gpx: () => { collect(); exportGpx(d); },
    rec: () => { collect(); const ll = freshFix() || (d.track && d.track.length ? d.track[d.track.length - 1] : null) || d.shot;
      if (!ll) return toast("No location yet. Use + on the map → Recovered, and tap the spot.");
      addMark(d, "recovered", [ll[0], ll[1]]); updateAwake(); closeSheet(); toast(`${d.name} recovered. Nice work.`); },
    lost: () => { collect(); d.status = "lost"; if (S.activeDeer === d.id) { S.activeDeer = null; S.recording = false; } save(); renderAll(); updateAwake(); closeSheet(); },
    del: () => confirmSheet(`Delete ${d.name}?`, "Its track and all its marks will be deleted.", "Delete", () => {
      S.deer = S.deer.filter(x => x !== d); if (S.activeDeer === d.id) { S.activeDeer = null; S.recording = false; } save(); renderAll(); updateAwake(); })
  };
  b.querySelectorAll("[data-a]").forEach(el => el.onclick = A[el.dataset.a]);
}
function showDeerOnMap(d) {
  showView("map");
  const pts = [...(d.track || []).map(p => [p[0], p[1]]), ...(d.marks || []).map(m => [m.lat, m.lng])];
  if (d.season !== S.season) { S.season = d.season; save(); renderAll(); }
  if (pts.length === 1) map.setView(pts[0], 18);
  else if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 19 });
  else toast("No track or marks for this deer yet.");
}

function exportGpx(d) {
  const t = ms => new Date(ms).toISOString();
  const wpt = (d.marks || []).map(m => `  <wpt lat="${m.lat}" lon="${m.lng}"><time>${t(m.t)}</time><name>${esc((MARK[m.type] || MARK.blood).n)}</name>${m.note ? `<desc>${esc(m.note)}</desc>` : ""}</wpt>`).join("\n");
  const trk = (d.track || []).map(p => `      <trkpt lat="${p[0]}" lon="${p[1]}"><time>${t(p[2])}</time></trkpt>`).join("\n");
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Last Drop" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(d.name)}</name></metadata>
${wpt}
  <trk><name>${esc(d.name)}</name><trkseg>
${trk}
  </trkseg></trk>
</gpx>`;
  saveFile(`LastDrop-${d.name.replace(/[^\w-]+/g, "_")}.gpx`, "application/gpx+xml", gpx);
}

/* ---------------- range finder & direction ---------------- */
let range = null; // {from:'me'|placeId, target:[lat,lng]|null, follow:bool, guide:string|null}
function openRange(fromId) {
  if (draw) endDraw();
  const stands = S.places.filter(p => p.kind === "stand");
  range = { from: fromId || (stands[0] ? stands[0].id : "me"), target: null, follow: false, guide: null };
  $("#rpFrom").innerHTML = `<option value="me">My GPS</option>` + stands.map(s => `<option value="${s.id}">${esc(placeName(s))}</option>`).join("");
  $("#rpFrom").value = range.from;
  $("#rpTitle").textContent = "Range finder";
  $(".rp-from").classList.remove("hidden"); $("#rpUseMe").classList.remove("hidden"); $("#rpSaveShot").classList.remove("hidden");
  $("#rangePanel").classList.remove("hidden"); $(".map-fabs").classList.add("hidden"); $("#btnRange").classList.add("on");
  showView("map"); startCompass();
  updateRange();
}
function guideTo(ll, name) {
  openRange();
  range.from = "me"; range.target = ll; range.guide = name;
  $("#rpTitle").textContent = `Guide to ${name}`;
  $(".rp-from").classList.add("hidden"); $("#rpUseMe").classList.add("hidden"); $("#rpSaveShot").classList.add("hidden");
  updateRange();
  const me = freshFix();
  if (me) map.fitBounds([me, ll], { padding: [60, 60], maxZoom: 19 }); else map.setView(ll, Math.max(map.getZoom(), 17));
}
function closeRange() {
  range = null; gRange.clearLayers();
  $("#rangePanel").classList.add("hidden"); $(".map-fabs").classList.remove("hidden"); $("#btnRange").classList.remove("on");
}
$("#rpClose").onclick = closeRange;
$("#btnRange").onclick = () => range ? closeRange() : openRange();
$("#rpFrom").onchange = e => { range.from = e.target.value; updateRange(); };
$("#rpUseMe").onclick = () => { if (!freshFix()) return toast("Waiting for GPS…"); range.follow = true; updateRange(); toast("Target follows you. Walk to where the deer stood."); };
$("#rpSaveShot").onclick = () => {
  const o = rangeOrigin();
  if (!range.target || !o || range.from === "me") return toast("Pick a stand in “From” and set a target first.");
  const dist = Geo.dist(o, range.target), brg = Geo.bearing(o, range.target), target = range.target, standId = range.from;
  const open = S.deer.filter(x => x.season === S.season && x.status === "tracking");
  const b = openSheet(`<h3>Log this shot</h3>
    <p class="sub">${D(dist)} at ${Math.round(brg)}° ${Geo.card(brg)} from ${esc(placeName(placeById(standId)))}</p>
    <div class="cards">${open.map(x => `<button class="card" data-id="${x.id}" style="width:100%;text-align:left"><div class="ci" style="background:#5a1d22">${svg("deer")}</div><div class="cm"><b>${esc(x.name)}</b><span>Add the shot to this deer</span></div></button>`).join("")}</div>
    <div class="acts"><button class="chip primary" data-a="new">New deer</button></div>`);
  const apply = d => {
    d.standId = standId; d.shotDist = dist; d.shotBrg = brg;
    (d.marks || []).filter(m => m.type === "shot").forEach(m => d.marks.splice(d.marks.indexOf(m), 1));
    addMark(d, "shot", target); closeRange(); closeSheet(); setActive(d); openDeer(d, false);
  };
  b.querySelectorAll("[data-id]").forEach(el => el.onclick = () => apply(deerById(el.dataset.id)));
  b.querySelector("[data-a=new]").onclick = () => apply(newDeer({ shotAt: Date.now() }));
};
function rangeOrigin() {
  if (!range) return null;
  if (range.from === "me") return freshFix();
  const p = placeById(range.from); return p ? [p.lat, p.lng] : null;
}
function updateRange() {
  if (!range) return;
  if (range.follow) range.target = freshFix();
  gRange.clearLayers();
  const o = rangeOrigin(), t = range.target;
  if (o && t) {
    const dist = Geo.dist(o, t), brg = Geo.bearing(o, t), [v, u] = Geo.fmt(dist, units());
    $("#rpDist").textContent = v; $("#rpUnit").textContent = u;
    $("#rpBearing").textContent = `${Math.round(brg)}°`; $("#rpCard").textContent = Geo.card(brg);
    L.polyline([o, t], { color: "#f2b544", weight: 3, dashArray: "8 6", interactive: false }).addTo(gRange);
    L.circleMarker(t, { radius: 9, color: "#fff", weight: 2, fillColor: "#f2b544", fillOpacity: 1, interactive: false }).addTo(gRange);
  } else {
    $("#rpDist").textContent = "–"; $("#rpUnit").textContent = units(); $("#rpBearing").textContent = "–"; $("#rpCard").textContent = "";
  }
  const me = freshFix();
  let hint;
  if (!o) hint = range.from === "me" ? "Waiting for GPS…" : "Pick where to measure from.";
  else if (!t) hint = "Tap the map where the deer stood, or tap “Target = my GPS” and walk there.";
  else if (range.guide) hint = me ? `Follow the arrow. ${Math.round(Geo.bearing(me, t))}° ${Geo.card(Geo.bearing(me, t))}.` : "Waiting for GPS…";
  else hint = me && range.from !== "me" ? `You are ${D(Geo.dist(me, t))} from the target. The arrow points you to it.` : "The arrow points you to the target.";
  if (heading == null && t) hint += " (Arrow needs a compass; it shows north-up until one is found.)";
  $("#rpHint").textContent = hint;
  updateArrow();
}
function updateArrow() {
  if (!range || !range.target) return;
  const me = freshFix(); if (!me) return;
  const brg = Geo.bearing(me, range.target);
  $("#rpArrow").style.transform = `rotate(${brg - (heading || 0)}deg)`;
}

/* ---------------- map buttons ---------------- */
$("#btnLocate").onclick = () => { const ll = freshFix(); if (!ll) return toast("Waiting for GPS…"); map.setView(ll, Math.max(map.getZoom(), 17)); startCompass(); };
$("#btnLayers").onclick = () => {
  const b = openSheet(`<h3>Map style</h3><div class="seg">${Object.entries(LAYERS).map(([k, l]) => `<button data-k="${k}" class="${k === S.settings.layer ? "on" : ""}">${esc(l.n)}</button>`).join("")}</div>
    <p class="sub">Tip: browse your property at home on Wi-Fi so tiles are already saved when you have no signal.</p>`);
  b.querySelectorAll("[data-k]").forEach(el => el.onclick = () => { setLayer(el.dataset.k); closeSheet(); });
};

/* ---------------- Blood Cam ---------------- */
let lastVibe = 0;
function camUi() {
  const s = S.settings;
  $("#camModeName").textContent = BloodCam.MODES[s.camMode] + (s.dried ? " · dried blood" : "");
  $("#camVibe").classList.toggle("on", !!s.vibe);
  $("#camDried").classList.toggle("on", !!s.dried);
  $("#camSens").value = s.sens;
  BloodCam.set({ mode: s.camMode, sens: s.sens / 100, dried: !!s.dried });
}
BloodCam.set({
  onState(st) {
    const a = $("#camAlert");
    if (st.changed || !a.dataset.init) {
      a.dataset.init = 1;
      a.textContent = st.detected ? "Blood detected!" : "Scanning…";
      a.classList.toggle("hit", st.detected);
      $("#camMark").classList.toggle("hidden", !st.detected);
      if (st.detected && S.settings.vibe && navigator.vibrate && Date.now() - lastVibe > 2000) { navigator.vibrate([120, 70, 120]); lastVibe = Date.now(); }
    }
    if (!st.detected) a.textContent = st.tooMuch ? "Too much red in view. Lower sensitivity." : "Scanning…";
  }
});
async function startCam() {
  camUi();
  $("#camErr").classList.add("hidden");
  $("#camAlert").textContent = "Starting camera…"; $("#camAlert").classList.remove("hit"); delete $("#camAlert").dataset.init;
  $("#camTorch").classList.remove("on");
  const d = activeDeer(); $("#camDeer").textContent = d ? `Tracking: ${d.name}` : "No deer being tracked";
  try { await BloodCam.start($("#camVideo"), $("#camCanvas"), $("#camOverlay")); }
  catch (e) {
    $("#camAlert").textContent = "";
    $("#camErr").textContent = e && e.name === "NotAllowedError" ? "Camera permission was denied. Allow the camera for Last Drop, then come back to this tab."
      : (e && e.message) || "Couldn't start the camera.";
    $("#camErr").classList.remove("hidden");
  }
}
$("#camMode").onclick = () => { S.settings.camMode = (S.settings.camMode + 1) % BloodCam.MODES.length; save(); camUi(); };
$("#camDried").onclick = () => { S.settings.dried = !S.settings.dried; save(); camUi(); toast(S.settings.dried ? "Dried blood mode: catches dark, brownish red. Expect more false hits." : "Fresh blood mode"); };
$("#camVibe").onclick = () => { S.settings.vibe = !S.settings.vibe; save(); camUi(); $("#setVibe").checked = S.settings.vibe; };
$("#camSens").oninput = e => { S.settings.sens = +e.target.value; save(); camUi(); };
$("#camTorch").onclick = async () => {
  try {
    const r = await BloodCam.setTorch(!$("#camTorch").classList.contains("on"));
    if (r === null) return toast("This phone's browser can't control the flashlight. Use a handheld light.");
    $("#camTorch").classList.toggle("on", !!r);
  } catch { toast("Couldn't switch the flashlight."); }
};
$("#camMark").onclick = () => {
  const ll = freshFix();
  if (!ll) return toast("No GPS fix yet. Step into the open for a moment and try again.");
  withDeer(d => { addMark(d, "blood", ll, { note: "From Blood Cam" }); if (!S.recording && S.activeDeer === d.id) { S.recording = true; save(); }
    toast(`Blood marked on ${d.name} (${(d.marks || []).filter(m => m.type === "blood").length})`); updatePill(); });
};

/* ---------------- lists ---------------- */
function renderSeasons() {
  const sel = $("#seasonSel");
  S.seasons.sort().reverse();
  sel.innerHTML = S.seasons.map(s => `<option ${s === S.season ? "selected" : ""}>${esc(s)}</option>`).join("");
}
$("#seasonSel").onchange = e => { S.season = e.target.value; save(); renderAll(); };
$("#seasonNew").onclick = () => {
  const latest = S.seasons.slice().sort().pop(), y = parseInt(latest, 10) + 1;
  const def = `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
  const b = openSheet(`<h3>New season</h3><label class="f">Season name<input type="text" name="s" value="${def}"></label>
    <div class="acts"><button class="chip primary" data-a="ok">Create</button></div>`);
  b.querySelector("[data-a=ok]").onclick = () => {
    const v = b.querySelector("[name=s]").value.trim(); if (!v) return;
    if (!S.seasons.includes(v)) S.seasons.push(v);
    S.season = v; save(); renderAll(); closeSheet();
  };
};
$("#deerNew").onclick = () => { const d = newDeer(); setActive(d); openDeer(d, true); };

function renderDeerList() {
  const list = S.deer.filter(d => d.season === S.season).sort((a, b) => (b.shotAt || b.created) - (a.shotAt || a.created));
  const c = s => list.filter(d => d.status === s).length;
  $("#seasonStats").innerHTML = [["Deer", list.length], ["Recovered", c("recovered")], ["Tracking", c("tracking")], ["Lost", c("lost")]]
    .map(([n, v]) => `<div class="stat"><b>${v}</b><span>${n}</span></div>`).join("");
  $("#deerList").innerHTML = list.length ? list.map(d => {
    const blood = (d.marks || []).filter(m => m.type === "blood").length;
    const bits = [fmtDate(d.shotAt), d.weapon, d.kind && (d.kind + (d.points ? ` ${d.points} pt` : "")), `${D(Geo.pathLen(d.track || []))} tracked`, `${blood} blood`].filter(Boolean);
    return `<li class="card" data-id="${d.id}"><div class="ci" style="background:${d.status === "recovered" ? "#1d4a2e" : d.status === "lost" ? "#3a3a3a" : "#5a1d22"}">${svg("deer")}</div>
      <div class="cm"><b>${esc(d.name)}${d.id === S.activeDeer ? " ●" : ""}</b><span>${esc(bits.join(" · "))}</span></div><span class="status ${d.status}">${esc(d.status)}</span></li>`;
  }).join("") : `<li class="empty">No deer logged for ${esc(S.season)} yet.<br>After a shot, tap the red button and Last Drop records your path while you track.</li>`;
  $$("#deerList [data-id]").forEach(el => el.onclick = () => openDeer(deerById(el.dataset.id)));
}

let placeFilter = "all";
$$("#placeFilter .chip").forEach(b => b.onclick = () => {
  placeFilter = b.dataset.k; $$("#placeFilter .chip").forEach(x => x.classList.toggle("on", x === b)); renderPlaceList();
});
function renderPlaceList() {
  const list = S.places.filter(p => placeFilter === "all" || p.kind === placeFilter);
  const color = p => p.kind === "stand" ? "#b5651d" : p.kind === "trail" ? "#a57a1c" : p.kind === "plot" ? "#4f9a3a" : (SIGN[p.sub] || SIGN.other).c;
  const ic = p => p.kind === "point" ? (SIGN[p.sub] || SIGN.other).i : p.kind;
  $("#placeList").innerHTML = list.length ? list.map(p => `<li class="card" data-id="${p.id}"><div class="ci" style="background:${color(p)}">${svg(ic(p))}</div>
      <div class="cm"><b>${esc(placeName(p))}</b><span>${placeInfo(p)}${fix ? " · " + D(Geo.dist([fix.lat, fix.lng], placeCenter(p))) + " away" : ""}</span></div></li>`).join("")
    : `<li class="empty">Nothing here yet. On the map, tap + to add stands, deer trails, food plots and sign.</li>`;
  $$("#placeList [data-id]").forEach(el => el.onclick = () => {
    const p = placeById(el.dataset.id);
    const b = openSheet(`<h3>${esc(placeName(p))}</h3><p class="sub">${placeInfo(p)}</p>${p.notes ? `<p>${esc(p.notes)}</p>` : ""}
      <div class="acts"><button class="chip" data-a="show">Show on map</button><button class="chip" data-a="guide">Guide me</button>
      ${p.kind === "stand" ? '<button class="chip" data-a="range">Range from here</button>' : ""}<button class="chip primary" data-a="edit">Edit</button></div>`);
    const A = {
      show: () => { closeSheet(); showView("map"); p.pts ? map.fitBounds(p.pts, { padding: [40, 40], maxZoom: 19 }) : map.setView([p.lat, p.lng], 18); },
      guide: () => { closeSheet(); guideTo(placeCenter(p), placeName(p)); },
      range: () => { closeSheet(); openRange(p.id); map.setView([p.lat, p.lng], Math.max(map.getZoom(), 18)); },
      edit: () => editPlace(p)
    };
    b.querySelectorAll("[data-a]").forEach(x => x.onclick = A[x.dataset.a]);
  });
}

/* ---------------- settings & backup ---------------- */
function renderSettings() {
  $("#setUnits").value = S.settings.units; $("#setRings").value = S.settings.rings;
  $("#setVibe").checked = !!S.settings.vibe; $("#setStep").value = String(S.settings.step);
  $("#appVer").textContent = VERSION + (Android ? " (Android)" : " (web)");
}
$("#setUnits").onchange = e => { S.settings.units = e.target.value; save(); renderAll(); };
$("#setRings").onchange = e => { S.settings.rings = e.target.value; save(); renderPlaces(); };
$("#setVibe").onchange = e => { S.settings.vibe = e.target.checked; save(); };
$("#setStep").onchange = e => { S.settings.step = +e.target.value; save(); };
$("#bkExport").onclick = () => saveFile(`LastDrop-backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json", JSON.stringify(S, null, 1));
$("#bkImport").onclick = () => $("#bkFile").click();
$("#bkFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !Array.isArray(data.deer) || !Array.isArray(data.places)) throw 0;
    confirmSheet("Restore this backup?", `It has ${data.deer.length} deer and ${data.places.length} places, and replaces what is on this device now.`, "Restore", () => {
      S = Object.assign(DEFAULTS(), data); S.settings = Object.assign(DEFAULTS().settings, data.settings);
      save(true); renderAll(); toast("Backup restored");
    }, false);
  } catch { toast("That file isn't a Last Drop backup."); }
};

/* ---------------- views ---------------- */
let curView = "map";
function showView(v) {
  if (v === curView) return;
  if (curView === "cam" && v !== "cam") BloodCam.stop();
  curView = v;
  $$(".view").forEach(el => el.classList.toggle("active", el.id === "view-" + v));
  $$(".tab").forEach(el => el.classList.toggle("active", el.dataset.view === v));
  if (v === "map") setTimeout(() => map.invalidateSize(), 0);
  if (v === "cam") startCam();
  if (v === "deer") renderDeerList();
  if (v === "places") renderPlaceList();
  if (v === "more") renderSettings();
  updateAwake();
}
$$(".tab").forEach(t => t.onclick = () => { closeSheet(); showView(t.dataset.view); });
document.addEventListener("visibilitychange", () => {
  if (curView !== "cam") return;
  if (document.hidden) BloodCam.stop(); else startCam();
});

function renderAll() {
  renderSeasons(); renderPlaces(); renderDeer(); updatePill();
  if (curView === "deer") renderDeerList();
  if (curView === "places") renderPlaceList();
  updateRange();
}

// Android back button: close the top-most thing, return true if handled
window.ldBack = () => {
  if (closeSheet()) return true;
  if (draw) { endDraw(); return true; }
  if (range) { closeRange(); return true; }
  if (curView !== "map") { showView("map"); return true; }
  return false;
};

renderAll(); renderSettings(); updateAwake();
if ("serviceWorker" in navigator && location.protocol === "https:" && !Android) navigator.serviceWorker.register("sw.js").catch(() => {});
window.LastDrop = { S, Geo, version: VERSION }; // for debugging
})();
