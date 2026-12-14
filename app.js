// Archery Trainer PWA -- kamera, MediaPipe, zīmēšana, skaņa, datu glabāšana un CSV eksports.
window.__appOk = true;
import {
  CFG, JOINT_NAMES, EXTRA_NAMES, EXTRA_UNITS, EXTRA_DEFAULT_TOL, TONES, BONES, P, JOINT_POINT,
  computeJointAngles, computeExtras, landmarkPoints, wristFeatures, ghostPoints,
  PersonSelector, Settings, Trainer,
} from "./core.js";

const $ = (id) => document.getElementById(id);
const nowS = () => performance.now() / 1000;
const SESSION = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);

// ------------------------------------------------------------------ glabāšana
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const settings = new Settings();
settings.load(LS.get("settings"));
const saveSettings = () => LS.set("settings", settings.toJSON());

let shots = LS.get("shots", []);
const saveShots = () => LS.set("shots", shots);

// kadru žurnāls IndexedDB (var būt liels)
const idb = {
  db: null,
  open() {
    return new Promise((res) => {
      const rq = indexedDB.open("archery", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("frames", { autoIncrement: true });
      rq.onsuccess = () => { this.db = rq.result; res(); };
      rq.onerror = () => res();
    });
  },
  add(row) { if (this.db) this.db.transaction("frames", "readwrite").objectStore("frames").add(row); },
  all() {
    return new Promise((res) => {
      if (!this.db) return res([]);
      const rq = this.db.transaction("frames").objectStore("frames").getAll();
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res([]);
    });
  },
  count() {
    return new Promise((res) => {
      if (!this.db) return res(0);
      const rq = this.db.transaction("frames").objectStore("frames").count();
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(0);
    });
  },
  clear() { if (this.db) this.db.transaction("frames", "readwrite").objectStore("frames").clear(); },
};

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

const store = {
  loadRef() { return LS.get("ref:" + settings.profile); },
  saveRef(ref) { LS.set("ref:" + settings.profile, ref); },
  logShot(o) {
    const row = {
      session: SESSION, profile: settings.profile, distance_m: settings.distance, shot_no: o.shot_no, mode: o.mode,
      time: new Date().toISOString(), duration_s: o.duration_s, outcome: o.outcome, tolerance: o.tolerance,
      release_found: o.release_found, path_deg: o.path_deg, ring10: "",
    };
    JOINT_NAMES.forEach((n, k) => {
      row[n + "_out_pct"] = o.tracker ? r1(o.tracker.outPct(k)) : "";
      row[n + "_alerts"] = o.tracker ? o.tracker.alertCounts[k] : "";
      row[n + "_max_dev"] = o.tracker ? r1(o.tracker.maxDev[k]) : "";
    });
    const t = o.timing || {};
    for (const key of ["draw_s", "hold_s", "follow_s", "total_s"]) row[key] = t[key] === null || t[key] === undefined ? "" : t[key];
    EXTRA_NAMES.forEach((n, k) => {
      const on = o.tracker && o.tracker.refExtra;
      row[n + "_out_pct"] = on ? r1(o.tracker.xOutPct(k)) : "";
      row[n + "_alerts"] = on ? o.tracker.xAlerts[k] : "";
      row[n + "_max_dev"] = on ? r1(o.tracker.xMax[k]) : "";
    });
    shots.push(row);
    saveShots();
    return shots.length - 1;
  },
  logFrame(f) {
    if (!settings.logFrames) return;
    idb.add([SESSION, settings.profile, r3(f.t), f.state, f.stage, r1(f.vFast), r1(f.vSlow),
      ...f.raw.map(r1), ...(f.smooth || []).map(r1), ...(f.extra || []).map((v) => (v === undefined ? "" : r3(v)))]);
  },
};
const SHOT_COLS = ["session", "profile", "distance_m", "shot_no", "mode", "time", "duration_s", "outcome", "tolerance",
  "release_found", "path_deg", "ring10",
  ...JOINT_NAMES.flatMap((n) => [n + "_out_pct", n + "_alerts", n + "_max_dev"]),
  "draw_s", "hold_s", "follow_s", "total_s",
  ...EXTRA_NAMES.flatMap((n) => [n + "_out_pct", n + "_alerts", n + "_max_dev"])];
const FRAME_COLS = ["session", "profile", "t_s", "state", "stage", "v_fast", "v_slow",
  ...JOINT_NAMES.map((n) => "raw_" + n), ...JOINT_NAMES.map((n) => "sm_" + n),
  "lw_x", "lw_y", "rw_x", "rw_y", ...EXTRA_NAMES.map((n) => "x_" + n)];

function toCSV(cols, rows) {
  const esc = (v) => { const s = v === undefined || v === null ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return cols.join(",") + "\n" + rows.map((r) => (Array.isArray(r) ? r : cols.map((c) => r[c])).map(esc).join(",")).join("\n") + "\n";
}

async function saveFile(name, text, mime = "text/csv") {
  const blob = new Blob([text], { type: mime });
  const file = new File([blob], name, { type: mime });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e && e.name === "AbortError") return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ------------------------------------------------------------------ skaņa
let actx = null;
function unlockAudio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { actx = null; } }
  if (actx && actx.state === "suspended") actx.resume();
}
function beep(name) {
  const t = TONES[name];
  if (!t || !actx) return;
  const [freq, dur, count = 1] = t;
  for (let i = 0; i < count; i++) {
    const o = actx.createOscillator(), g = actx.createGain();
    const st = actx.currentTime + i * (dur + 0.05);
    o.frequency.value = freq; o.type = "sine";
    g.gain.setValueAtTime(0.0001, st);
    g.gain.exponentialRampToValueAtTime(0.4, st + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
    o.connect(g).connect(actx.destination);
    o.start(st); o.stop(st + dur + 0.02);
  }
}

// ------------------------------------------------------------------ kamera un modelis
const video = $("video"), canvas = $("overlay"), ctx2 = canvas.getContext("2d");
let landmarker = null, stream = null, wakeLock = null;

async function setStatus(t) { $("status").textContent = t; }

async function loadLandmarker() {
  const { PoseLandmarker, FilesetResolver } = await import("./lib/mediapipe_vision.js");
  const fileset = await FilesetResolver.forVisionTasks("./lib/wasm");
  const name = `pose_landmarker_${settings.model}.task`;
  const urls = [`./models/${name}`,
    `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${settings.model}/float16/latest/${name}`];
  let lastErr = null;
  for (const url of urls) {
    for (const delegate of ["GPU", "CPU"]) {
      try {
        const lm = await PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: url, delegate }, runningMode: "VIDEO", numPoses: CFG_NUM_POSES,
        });
        $("modelinfo").textContent = `model: ${settings.model}, ${delegate}`;
        return lm;
      } catch (e) { lastErr = e; }
    }
  }
  throw lastErr || new Error("model not loaded");
}
const CFG_NUM_POSES = 3;

async function startCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: settings.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false,
  });
  video.srcObject = stream;
  await video.play();
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch { /* nav. obligāts */ }
}

// ------------------------------------------------------------------ trenera loģika
const trainer = new Trainer(store, settings);
const selector = new PersonSelector();
let lastTs = -1, lastLms = null, lastPts = null, lastExtras = null;
trainer.onShotLogged = () => { renderData(); };

function press(name) { unlockAudio(); trainer.press(name, nowS()); }

// ------------------------------------------------------------------ zīmēšana
const GREEN = "#2ecc40", CYAN = "#39cccc", RED = "#ff4136", YELLOW = "#ffdc00", GREY = "#888";

function drawSkeleton(pts, color, lw = 3) {
  ctx2.strokeStyle = color; ctx2.fillStyle = color; ctx2.lineWidth = lw; ctx2.lineCap = "round";
  for (const [a, b] of BONES) {
    ctx2.beginPath(); ctx2.moveTo(pts[P[a]][0], pts[P[a]][1]); ctx2.lineTo(pts[P[b]][0], pts[P[b]][1]); ctx2.stroke();
  }
  for (const p of pts) { ctx2.beginPath(); ctx2.arc(p[0], p[1], lw + 1.5, 0, 6.2832); ctx2.fill(); }
}
const toPx = (pts, w, h) => pts.map((p) => [p[0] * w, p[1] * h]);

function text(s, x, y, color = "#fff", size = 18, align = "left") {
  ctx2.font = `bold ${size}px system-ui, sans-serif`; ctx2.textAlign = align;
  ctx2.lineWidth = 4; ctx2.strokeStyle = "rgba(0,0,0,.7)"; ctx2.strokeText(s, x, y);
  ctx2.fillStyle = color; ctx2.fillText(s, x, y);
}

function drawFrame(now) {
  const w = canvas.width, h = canvas.height;
  ctx2.clearRect(0, 0, w, h);
  const sc = Math.max(0.7, w / 720);
  if (trainer.state === Trainer.REPLAY && trainer.canReplay()) {
    ctx2.fillStyle = "#1e1e1e"; ctx2.fillRect(0, 0, w, h);
    const [fr, prog] = trainer.replayFrame(now);
    const [, pts, refIdx, dev, devx] = fr;
    const ri = Math.max(0, Math.min(refIdx, trainer.refPts.length - 1));
    drawSkeleton(ghostPoints(trainer.refPts[ri], pts, w, h), CYAN, 5 * sc);
    drawSkeleton(toPx(pts, w, h), GREEN, 3 * sc);
    const tol = trainer.lastShot.tol;
    JOINT_NAMES.forEach((n, k) => {
      if (dev[k] > tol[k]) {
        const p = toPx(pts, w, h)[P[JOINT_POINT[n]]];
        ctx2.strokeStyle = RED; ctx2.lineWidth = 3 * sc; ctx2.beginPath(); ctx2.arc(p[0], p[1], 16 * sc, 0, 6.2832); ctx2.stroke();
        text(dev[k].toFixed(0), p[0] + 20 * sc, p[1] - 8 * sc, RED, 16 * sc);
      }
    });
    text("green = you   blue = reference   red ring = out of tolerance", 10, 60 * sc, "#fff", 14 * sc);
    trainer.lastShot.timingLines.forEach((l, i) => text(l, 10, (86 + 22 * i) * sc, YELLOW, 15 * sc));
    if (devx && trainer.lastShot.tolX) {
      let yy = 86 * sc;
      EXTRA_NAMES.forEach((n, k) => {
        if (devx[k] > trainer.lastShot.tolX[k]) { text(`${n} off by ${devx[k].toFixed(0)}${EXTRA_UNITS[n]}`, w - 10, yy, RED, 14 * sc, "right"); yy += 22 * sc; }
      });
    }
    ctx2.strokeStyle = GREY; ctx2.lineWidth = 1; ctx2.strokeRect(14, h - 40, w - 28, 12);
    ctx2.fillStyle = GREEN; ctx2.fillRect(14, h - 40, (w - 28) * prog, 12);
    return;
  }
  const live = trainer.state === Trainer.LIVE_WAIT || trainer.state === Trainer.LIVE_RUN;
  if (settings.ghost && live && trainer.refPts && lastPts) {
    const idx = trainer.state === Trainer.LIVE_RUN && trainer.tracker ? trainer.tracker.idx : 0;
    const i = Math.max(0, Math.min(idx, trainer.refPts.length - 1));
    drawSkeleton(ghostPoints(trainer.refPts[i], lastPts, w, h), CYAN, 5 * sc);
  }
  if (lastPts) {
    const px = toPx(lastPts, w, h);
    drawSkeleton(px, GREEN, 3 * sc);
    if (live && trainer.dev && trainer.state === Trainer.LIVE_RUN) {
      const tol = trainer._tolVec;
      JOINT_NAMES.forEach((n, k) => {
        if (trainer.dev[k] > tol[k]) {
          const p = px[P[JOINT_POINT[n]]];
          ctx2.strokeStyle = RED; ctx2.lineWidth = 3 * sc; ctx2.beginPath(); ctx2.arc(p[0], p[1], 16 * sc, 0, 6.2832); ctx2.stroke();
          text(trainer.dev[k].toFixed(0), p[0] + 20 * sc, p[1] - 8 * sc, RED, 16 * sc);
        }
      });
    }
  } else if (trainer.state !== Trainer.IDLE) {
    text("no person detected", w / 2, h / 2, YELLOW, 22 * sc, "center");
  }
  if (trainer.state === Trainer.SET_CD) text(String(trainer.countDisplay), w / 2, h / 2, YELLOW, 120 * sc, "center");
  const tl = trainer.liveTimerText(now);
  if (tl) text(tl, 10, 30 * sc, YELLOW, 20 * sc);
  if (trainer.state === Trainer.LIVE_RUN && trainer._tolX) {
    let yy = 56 * sc;
    EXTRA_NAMES.forEach((n, k) => {
      if (trainer.devX && trainer.devX[k] > trainer._tolX[k]) { text(`${n} off ${trainer.devX[k].toFixed(0)}${EXTRA_UNITS[n]}`, w - 10, yy, RED, 14 * sc, "right"); yy += 20 * sc; }
    });
  }
  // kopsavilkums pēc šāviena
  if (trainer.summary.length && (trainer.state === Trainer.LIVE_WAIT || trainer.state === Trainer.IDLE)) {
    trainer.summary.forEach((l, i) => text(l, 10, h - 14 - (trainer.summary.length - 1 - i) * 20 * sc, i === 0 ? YELLOW : "#fff", 15 * sc));
  }
}

// ------------------------------------------------------------------ galvenais cikls
let running = false;
function loop() {
  if (!running) return;
  requestAnimationFrame(loop);
  if (video.readyState < 2 || !landmarker) return;
  if (canvas.width !== video.videoWidth) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
  const w = canvas.width, h = canvas.height;
  const now = nowS();
  let ts = Math.floor(now * 1000);
  if (ts <= lastTs) ts = lastTs + 1;
  lastTs = ts;
  let poses = [];
  try { poses = landmarker.detectForVideo(video, ts).landmarks || []; } catch (e) { poses = []; }
  const lms = selector.pick(poses, now);
  let angles = null, extra = null, extras = null, pts = null;
  if (lms) {
    angles = computeJointAngles(lms, w, h);
    extras = computeExtras(lms, w, h, settings.drawSide);
    extra = [...wristFeatures(lms), ...extras];
    pts = landmarkPoints(lms);
  }
  lastPts = pts; lastLms = lms; lastExtras = extras;
  const tol = settings.tolVector(settings.tolerance);
  const valid = trainer.extraValid();
  const evec = settings.extraTolVector();
  const tolX = evec.map((v, k) => (valid[k] ? v : Infinity));
  trainer.showGhost = settings.ghost;
  trainer.autoReplay = settings.autoReplay;
  const beeps = trainer.step(now, angles, tol, extra, pts, extras, tolX);
  for (const b of beeps) if (settings.sound || b === "go" || b === "tick") beep(b);
  drawFrame(now);
  $("status").textContent = trainer.statusText(now);
  updateButtons();
}

function updateButtons() {
  const s = trainer.state;
  $("btnSet").classList.toggle("on", s === Trainer.SET_CD || s === Trainer.SET_WAIT || s === Trainer.SET_REC);
  $("btnLive").classList.toggle("on", s === Trainer.LIVE_WAIT || s === Trainer.LIVE_RUN);
}

// ------------------------------------------------------------------ datu skats
function renderData() {
  const body = $("shotsBody");
  body.innerHTML = "";
  const rows = shots.map((r, i) => [r, i]).filter(([r]) => r.mode === "LIVE").slice(-60).reverse();
  for (const [r, i] of rows) {
    const tr = document.createElement("tr");
    const val = r.ring10 === 1 ? "10" : r.ring10 === 0 ? "<10" : "?";
    const cells = [r.profile, r.shot_no, r.hold_s === "" ? "-" : r.hold_s, r.follow_s === "" ? "-" : r.follow_s];
    cells.forEach((c) => { const td = document.createElement("td"); td.textContent = c; tr.appendChild(td); });
    const td = document.createElement("td");
    const b = document.createElement("button");
    b.textContent = val; b.className = "ringbtn r" + String(r.ring10);
    b.onclick = () => {
      shots[i].ring10 = shots[i].ring10 === "" ? 1 : shots[i].ring10 === 1 ? 0 : "";
      saveShots(); renderData();
    };
    td.appendChild(b); tr.appendChild(td);
    body.appendChild(tr);
  }
  const live = shots.filter((r) => r.mode === "LIVE");
  const marked = live.filter((r) => r.ring10 !== "");
  $("dataInfo").textContent = `${live.length} LIVE shots logged, ${marked.length} marked with ring (10 / <10)`;
  idb.count().then((n) => { $("frameInfo").textContent = `${n} frame rows stored`; });
}

// ------------------------------------------------------------------ iestatījumu skats
function buildSettings() {
  const f = $("settingsForm");
  f.innerHTML = "";
  const add = (label, el) => { const l = document.createElement("label"); l.append(label + " "); l.appendChild(el); f.appendChild(l); f.appendChild(document.createElement("br")); return el; };
  const input = (type, value, on, attrs = {}) => { const e = document.createElement("input"); e.type = type; Object.assign(e, attrs); if (type === "checkbox") e.checked = value; else e.value = value; e.onchange = () => { on(type === "checkbox" ? e.checked : e.value); saveSettings(); }; return e; };
  const select = (opts, value, on) => { const e = document.createElement("select"); opts.forEach(([v, t]) => { const o = document.createElement("option"); o.value = v; o.textContent = t; e.appendChild(o); }); e.value = value; e.onchange = () => { on(e.value); saveSettings(); }; return e; };
  add("Respondent / profile", input("text", settings.profile, (v) => { settings.profile = v.trim() || "Respondent 1"; trainer.reloadReference(); renderData(); }));
  add("Distance (m)", input("number", settings.distance, (v) => { settings.distance = Number(v) || 0; }, { min: 5, max: 90 }));
  add("Draw side", select([["R", "Right hand draws"], ["L", "Left hand draws"]], settings.drawSide, (v) => { settings.drawSide = v; }));
  add("Tolerance (deg)", input("range", settings.tolerance, (v) => { settings.tolerance = Number(v); $("tolVal").textContent = v; }, { min: 3, max: 40 }));
  const tv = document.createElement("span"); tv.id = "tolVal"; tv.textContent = settings.tolerance; f.appendChild(tv); f.appendChild(document.createElement("br"));
  add("Camera", select([["environment", "Back camera"], ["user", "Front camera"]], settings.facing, async (v) => { settings.facing = v; try { await startCamera(); } catch (e) { alert(e.message); } }));
  add("Model", select([["lite", "lite (fastest)"], ["full", "full"], ["heavy", "heavy"]], settings.model, (v) => { settings.model = v; alert("Reload the app to apply the model."); }));
  add("Sound", input("checkbox", settings.sound, (v) => { settings.sound = v; }));
  add("Ghost (reference skeleton)", input("checkbox", settings.ghost, (v) => { settings.ghost = v; }));
  add("Auto replay after shot", input("checkbox", settings.autoReplay, (v) => { settings.autoReplay = v; }));
  add("Log every frame (large CSV)", input("checkbox", settings.logFrames, (v) => { settings.logFrames = v; }));
  const h = document.createElement("h4"); h.textContent = "Joints"; f.appendChild(h);
  JOINT_NAMES.forEach((n) => {
    add(n, input("checkbox", settings.jointOn[n], (v) => { settings.jointOn[n] = v; }));
  });
  const h2 = document.createElement("h4"); h2.textContent = "Extra measures (off by default)"; f.appendChild(h2);
  EXTRA_NAMES.forEach((n) => {
    add(`${n} (tol ${EXTRA_DEFAULT_TOL[n]} ${EXTRA_UNITS[n]})`, input("checkbox", settings.extraOn[n], (v) => { settings.extraOn[n] = v; }));
  });
}

// ------------------------------------------------------------------ pogas
function tab(name) {
  for (const t of ["cam", "data", "set"]) { $("tab-" + t).hidden = t !== name; $("nav-" + t).classList.toggle("on", t === name); }
  if (name === "data") renderData();
}
$("btnSet").onclick = () => press("SET");
$("btnLive").onclick = () => press("LIVE");
$("btnStop").onclick = () => press("STOP");
$("btnReplay").onclick = () => press("REPLAY");
["cam", "data", "set"].forEach((t) => ($("nav-" + t).onclick = () => tab(t)));

$("expShots").onclick = () => saveFile(`shots_log_${SESSION}.csv`, toCSV(SHOT_COLS, shots));
$("expFrames").onclick = async () => saveFile(`frames_${SESSION}.csv`, toCSV(FRAME_COLS, await idb.all()));
$("expRef").onclick = () => { const r = store.loadRef(); if (!r) return alert("No reference for this profile"); saveFile(`reference_${settings.profile}.json`, JSON.stringify(r), "application/json"); };
$("impRef").onclick = () => $("impFile").click();
$("impFile").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const r = JSON.parse(await f.text());
    if (!r.frames || !r.frames.length) throw new Error("not a reference file");
    store.saveRef(r); trainer.reloadReference(); alert("Reference loaded for profile: " + settings.profile);
  } catch (err) { alert("Cannot read file: " + err.message); }
  e.target.value = "";
};
$("copyShots").onclick = async () => { try { await navigator.clipboard.writeText(toCSV(SHOT_COLS, shots)); alert("Copied. Paste into Sheets/Excel."); } catch { alert("Copy not allowed; use Export."); } };
$("clearData").onclick = () => {
  if (!confirm("Delete ALL logged shots and frame rows on this device? (references and settings stay)")) return;
  shots = []; saveShots(); idb.clear(); renderData();
};
$("fullscreen").onclick = () => { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el); };

// ------------------------------------------------------------------ starts
async function boot() {
  buildSettings();
  await idb.open();
  renderData();
  try { await navigator.storage.persist(); } catch { /* nav obligāts */ }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  $("startBtn").onclick = async () => {
    unlockAudio();
    $("startBtn").disabled = true;
    $("startMsg").textContent = "Starting camera...";
    try {
      await startCamera();
      $("startMsg").textContent = "Loading pose model (needs internet the first time)...";
      landmarker = await loadLandmarker();
      $("start").hidden = true;
      running = true;
      loop();
    } catch (e) {
      $("startBtn").disabled = false;
      $("startMsg").textContent = "Error: " + (e && e.message ? e.message : e);
    }
  };
}
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && stream) { try { wakeLock = await navigator.wakeLock.request("screen"); } catch { /* */ } }
});
boot();
