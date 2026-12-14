// Archery Trainer -- loģikas kodols (bez kameras un lietotāja saskarnes).
// Pārnests no archery_trainer.py v4.1: leņķi, papildu mērījumi, šāviena posmu noteikšana,
// salīdzināšana ar etalona šāvienu un stāvokļu automāts SET / LIVE.

export const CFG = {
  COUNTDOWN_S: 5,
  SMOOTH_ALPHA: 0.5,
  SUSTAIN_FRAMES: 4,
  ALERT_COOLDOWN_S: 0.8,
  NEIGHBOR: 5,
  MATCH_DEADBAND: 8.0,
  MATCH_CAP: 30.0,
  JUMP_PENALTY: 0.3,
  MIN_REF_FRAMES: 15,
  TRIM_LAG: 5,
  TRIM_THRESHOLD: 7.0,
  FAST_WIN_S: 0.12,
  SLOW_WIN_S: 0.25,
  STILL_THR: 25.0,
  MOVE_THR: 40.0,
  RELEASE_THR: 150.0,
  ARM_STILL_S: 0.8,
  START_DISP: 20.0,
  START_NEAR: 8.0,
  START_HOLD_S: 0.2,
  START_PAD_S: 0.4,
  MIN_DRAW_PATH: 60.0,
  ANCHOR_MIN_S: 0.3,
  FOLLOW_S: 0.8,
  ABORT_STILL_S: 1.0,
  STUCK_S: 4.0,
  HISTORY_S: 2.5,
  SET_WAIT_TIMEOUT_S: 30.0,
  SET_MAX_S: 20.0,
  LIVE_MAX_S: 30.0,
  RELEASE_QUIET_S: 0.6,
  REPLAY_SPEED: 0.5,
  REPLAY_END_HOLD_S: 1.0,
  SELECT_MAX_JUMP: 0.20,
  SELECT_LOST_S: 1.5,
  SELECT_MIN_SIZE: 0.05,
  READY_BEEP_GAP_S: 3.0,
  DEFAULT_TOLERANCE: 15,
};
CFG.END_FLAT_DEG = 2 * CFG.MATCH_DEADBAND;

// MediaPipe Pose punktu indeksi
export const PL = {
  NOSE: 0, LEFT_EAR: 7, RIGHT_EAR: 8, MOUTH_LEFT: 9, MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12, LEFT_ELBOW: 13, RIGHT_ELBOW: 14,
  LEFT_WRIST: 15, RIGHT_WRIST: 16, LEFT_HIP: 23, RIGHT_HIP: 24,
  LEFT_KNEE: 25, RIGHT_KNEE: 26, LEFT_ANKLE: 27, RIGHT_ANKLE: 28,
};

export const JOINTS = {
  right_elbow: [PL.RIGHT_SHOULDER, PL.RIGHT_ELBOW, PL.RIGHT_WRIST],
  left_elbow: [PL.LEFT_SHOULDER, PL.LEFT_ELBOW, PL.LEFT_WRIST],
  right_shoulder: [PL.RIGHT_HIP, PL.RIGHT_SHOULDER, PL.RIGHT_ELBOW],
  left_shoulder: [PL.LEFT_HIP, PL.LEFT_SHOULDER, PL.LEFT_ELBOW],
  right_knee: [PL.RIGHT_HIP, PL.RIGHT_KNEE, PL.RIGHT_ANKLE],
  left_knee: [PL.LEFT_HIP, PL.LEFT_KNEE, PL.LEFT_ANKLE],
};
export const JOINT_NAMES = Object.keys(JOINTS);

export const EXTRAS = [
  ["torso_lean", "deg", 6.0], ["shoulder_tilt", "deg", 5.0], ["head_tilt", "deg", 6.0],
  ["head_shift", "%", 10.0], ["draw_hand_face", "%", 12.0], ["draw_elbow_height", "%", 12.0],
];
export const EXTRA_NAMES = EXTRAS.map((e) => e[0]);
export const EXTRA_UNITS = Object.fromEntries(EXTRAS.map((e) => [e[0], e[1]]));
export const EXTRA_DEFAULT_TOL = Object.fromEntries(EXTRAS.map((e) => [e[0], e[2]]));
export const EXTRA_SIDE_DEPENDENT = new Set(["draw_hand_face", "draw_elbow_height"]);

export const TONES = {
  right_elbow: [440, 0.18], left_elbow: [494, 0.18], right_shoulder: [587, 0.18],
  left_shoulder: [659, 0.18], right_knee: [330, 0.18], left_knee: [294, 0.18],
  torso_lean: [370, 0.08, 2], shoulder_tilt: [523, 0.08, 2], head_tilt: [740, 0.08, 2],
  head_shift: [831, 0.08, 2], draw_hand_face: [392, 0.08, 2], draw_elbow_height: [466, 0.08, 2],
  tick: [880, 0.07], go: [1320, 0.30], ready: [1000, 0.10], done: [1500, 0.22],
};

export const DRAW_POINTS = ["nose", "l_shoulder", "r_shoulder", "l_elbow", "r_elbow", "l_wrist", "r_wrist",
  "l_hip", "r_hip", "l_knee", "r_knee", "l_ankle", "r_ankle"];
const DRAW_IDX = [PL.NOSE, PL.LEFT_SHOULDER, PL.RIGHT_SHOULDER, PL.LEFT_ELBOW, PL.RIGHT_ELBOW,
  PL.LEFT_WRIST, PL.RIGHT_WRIST, PL.LEFT_HIP, PL.RIGHT_HIP, PL.LEFT_KNEE, PL.RIGHT_KNEE,
  PL.LEFT_ANKLE, PL.RIGHT_ANKLE];
export const P = Object.fromEntries(DRAW_POINTS.map((n, i) => [n, i]));
export const BONES = [["l_shoulder", "r_shoulder"], ["l_shoulder", "l_elbow"], ["l_elbow", "l_wrist"],
  ["r_shoulder", "r_elbow"], ["r_elbow", "r_wrist"], ["l_shoulder", "l_hip"],
  ["r_shoulder", "r_hip"], ["l_hip", "r_hip"], ["l_hip", "l_knee"], ["l_knee", "l_ankle"],
  ["r_hip", "r_knee"], ["r_knee", "r_ankle"]];
export const JOINT_POINT = { right_elbow: "r_elbow", left_elbow: "l_elbow", right_shoulder: "r_shoulder",
  left_shoulder: "l_shoulder", right_knee: "r_knee", left_knee: "l_knee" };

export const TIMING_KEYS = [["draw_s", "draw"], ["hold_s", "hold"], ["follow_s", "follow"], ["total_s", "total"]];

// ---------------------------------------------------------------- palīgfunkcijas
const deg = (r) => (r * 180) / Math.PI;
const norm = (v) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
const clip = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const argmin = (arr) => {
  let bi = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] < arr[bi]) bi = i;
  return bi;
};
const vdist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
  return Math.sqrt(s);
};

export function angle3pt(a, b, c) {
  const a1 = Math.atan2(a[1] - b[1], a[0] - b[0]);
  const a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  const ang = Math.abs(deg(a1 - a2));
  return ang > 180 ? 360 - ang : ang;
}

export function computeJointAngles(lms, w, h) {
  return JOINT_NAMES.map((n) => {
    const pts = JOINTS[n].map((i) => [lms[i].x * w, lms[i].y * h]);
    return angle3pt(pts[0], pts[1], pts[2]);
  });
}

function wrap90(a) {
  if (a > 90) a -= 180;
  if (a < -90) a += 180;
  return a;
}

export function computeExtras(lms, w, h, drawSide = "R") {
  const pt = (i) => [lms[i].x * w, lms[i].y * h];
  const ls = pt(PL.LEFT_SHOULDER), rs = pt(PL.RIGHT_SHOULDER), lh = pt(PL.LEFT_HIP), rh = pt(PL.RIGHT_HIP);
  const sho = [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2];
  const hip = [(lh[0] + rh[0]) / 2, (lh[1] + rh[1]) / 2];
  const sw = Math.max(vdist(ls, rs), 1e-6);
  const torso = deg(Math.atan2(sho[0] - hip[0], hip[1] - sho[1]));
  const shTilt = wrap90(deg(Math.atan2(rs[1] - ls[1], rs[0] - ls[0])));
  const le = pt(PL.LEFT_EAR), re = pt(PL.RIGHT_EAR);
  const headTilt = wrap90(deg(Math.atan2(re[1] - le[1], re[0] - le[0])));
  const headShift = ((pt(PL.NOSE)[0] - sho[0]) / sw) * 100;
  const ml = pt(PL.MOUTH_LEFT), mr = pt(PL.MOUTH_RIGHT);
  const mouth = [(ml[0] + mr[0]) / 2, (ml[1] + mr[1]) / 2];
  const right = String(drawSide).toUpperCase() !== "L";
  const wr = pt(right ? PL.RIGHT_WRIST : PL.LEFT_WRIST);
  const el = pt(right ? PL.RIGHT_ELBOW : PL.LEFT_ELBOW);
  const sh = pt(right ? PL.RIGHT_SHOULDER : PL.LEFT_SHOULDER);
  const handFace = (vdist(wr, mouth) / sw) * 100;
  const elbowH = ((sh[1] - el[1]) / sw) * 100;
  return [torso, shTilt, headTilt, headShift, handFace, elbowH];
}

export const landmarkPoints = (lms) => DRAW_IDX.map((i) => [lms[i].x, lms[i].y]);
export const wristFeatures = (lms) => [lms[PL.LEFT_WRIST].x, lms[PL.LEFT_WRIST].y, lms[PL.RIGHT_WRIST].x, lms[PL.RIGHT_WRIST].y];

// Etalona skelets, pielāgots dzīvā cilvēka augumam un vietai (pikseļos)
export function ghostPoints(refNorm, liveNorm, w, h) {
  const scale = (p) => p.map((q) => [q[0] * w, q[1] * h]);
  const ref = scale(refNorm), live = scale(liveNorm);
  const anchor = (p) => {
    const hip = [(p[P.l_hip][0] + p[P.r_hip][0]) / 2, (p[P.l_hip][1] + p[P.r_hip][1]) / 2];
    const sho = [(p[P.l_shoulder][0] + p[P.r_shoulder][0]) / 2, (p[P.l_shoulder][1] + p[P.r_shoulder][1]) / 2];
    return [hip, vdist(sho, hip)];
  };
  const [rh, rt] = anchor(ref);
  const [lh, lt] = anchor(live);
  const k = rt > 1e-6 ? lt / rt : 1.0;
  return ref.map((q) => [lh[0] + (q[0] - rh[0]) * k, lh[1] + (q[1] - rh[1]) * k]);
}

// ---------------------------------------------------------------- šāvēja izvēle
export class PersonSelector {
  constructor() { this.center = null; this.lastT = -1e9; }
  reset() { this.center = null; }
  static geom(lms) {
    const lh = lms[PL.LEFT_HIP], rh = lms[PL.RIGHT_HIP], ls = lms[PL.LEFT_SHOULDER], rs = lms[PL.RIGHT_SHOULDER];
    const hip = [(lh.x + rh.x) / 2, (lh.y + rh.y) / 2];
    const sho = [(ls.x + rs.x) / 2, (ls.y + rs.y) / 2];
    return [[(hip[0] + sho[0]) / 2, (hip[1] + sho[1]) / 2], vdist(sho, hip)];
  }
  pick(people, now) {
    if (!people || !people.length) return null;
    let cands = people.map((p) => { const [c, s] = PersonSelector.geom(p); return { p, c, s }; });
    const big = cands.filter((x) => x.s >= CFG.SELECT_MIN_SIZE);
    if (big.length) cands = big;
    if (this.center !== null && now - this.lastT > CFG.SELECT_LOST_S) this.center = null;
    let best;
    if (this.center === null) {
      best = cands.reduce((a, b) => (b.s > a.s ? b : a));
    } else {
      best = cands.reduce((a, b) => (vdist(b.c, this.center) < vdist(a.c, this.center) ? b : a));
      if (vdist(best.c, this.center) > CFG.SELECT_MAX_JUMP) return null;
    }
    this.center = best.c;
    this.lastT = now;
    return best.p;
  }
}

// ---------------------------------------------------------------- izlīdzināšana, apgriešana
export class Smoother {
  constructor(alpha = CFG.SMOOTH_ALPHA) { this.alpha = alpha; this.state = null; }
  reset() { this.state = null; }
  update(x) {
    if (this.state === null) this.state = x.slice();
    else this.state = x.map((v, i) => this.alpha * v + (1 - this.alpha) * this.state[i]);
    return this.state.slice();
  }
}

export function trimRange(series, lag = CFG.TRIM_LAG, thr = CFG.TRIM_THRESHOLD, padBefore = 5, padAfter = 10) {
  const n = series.length;
  if (n <= lag + 1) return null;
  const motion = [];
  for (let i = lag; i < n; i++) {
    let s = 0;
    for (let k = 0; k < series[i].length; k++) s += Math.abs(series[i][k] - series[i - lag][k]);
    motion.push(s);
  }
  // np.convolve(motion, ones(5)/5, mode="same")
  const m = motion.length;
  const sm = motion.map((_, i) => {
    let s = 0;
    for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < m) s += motion[j]; }
    return s / 5;
  });
  const active = [];
  sm.forEach((v, i) => { if (v > thr) active.push(i); });
  if (!active.length) return null;
  return [Math.max(0, active[0] - padBefore), Math.min(n - 1, active[active.length - 1] + lag + padAfter)];
}

export function timingLines(t, ref) {
  const lines = [];
  for (const [key, label] of TIMING_KEYS) {
    const v = t ? t[key] : null;
    if (v === null || v === undefined) continue;
    const r = ref ? ref[key] : null;
    if (r === null || r === undefined) lines.push(`${label} ${v.toFixed(2)}s`);
    else lines.push(`${label} ${v.toFixed(2)}s (ref ${r.toFixed(2)}, ${(v - r >= 0 ? "+" : "") + (v - r).toFixed(2)})`);
  }
  return lines;
}

// ---------------------------------------------------------------- kustība un šāviena posmi
export class MotionMeter {
  constructor() { this.hist = []; }
  reset() { this.hist = []; }
  update(t, a) {
    this.hist.push([t, a]);
    while (this.hist.length && t - this.hist[0][0] > CFG.HISTORY_S) this.hist.shift();
    return [this._speed(t, a, CFG.FAST_WIN_S), this._speed(t, a, CFG.SLOW_WIN_S)];
  }
  _speed(t, a, win) {
    for (let i = this.hist.length - 1; i >= 0; i--) {
      const [ts, old] = this.hist[i];
      if (t - ts >= win) return vdist(a, old) / (t - ts);
    }
    return 0.0;
  }
}

export class ShotSegmenter {
  constructor(home = null) {
    this.meter = new MotionMeter();
    this.home = home ? home.slice() : null;
    this.homeDev = null;
    this.phase = "WAIT";
    this.armed = false;
    this.vFast = 0; this.vSlow = 0;
    this.stillSince = null; this.stillFor = 0;
    this.prePose = null;
    this.startCand = null; this.startCandArmed = false;
    this.lastArmedT = -1e9; this.lastNearT = -1e9;
    this.softRelease = false;
    this.moveAfter = null;
    this.startTime = null;
    this.path = 0;
    this.anchorSeen = false;
    this.releaseT = null; this.anchorT = null; this.endT = null;
  }
  feedMeter(t, a) { [this.vFast, this.vSlow] = this.meter.update(t, a); }
  get stage() {
    if (this.phase === "WAIT") return this.armed ? "armed" : "wait";
    if (this.releaseT !== null) return "release";
    if (this.anchorSeen) return "anchor";
    return "active";
  }
  timings() {
    const diff = (a, b) => (a === null || b === null ? null : Math.round((b - a) * 1000) / 1000);
    return {
      draw_s: diff(this.startTime, this.anchorT), hold_s: diff(this.anchorT, this.releaseT),
      follow_s: diff(this.releaseT, this.endT), total_s: diff(this.startTime, this.endT),
    };
  }
  update(t, a, tol) {
    const events = [];
    this.feedMeter(t, a);
    if (this.vSlow < CFG.STILL_THR) {
      if (this.stillSince === null) this.stillSince = t;
    } else if (this.vSlow > CFG.MOVE_THR) {
      this.stillSince = null;
    }
    this.stillFor = this.stillSince === null ? 0 : t - this.stillSince;

    let matched = true;
    if (this.home) {
      this.homeDev = a.map((v, i) => Math.abs(v - this.home[i]));
      matched = this.homeDev.every((d, i) => d <= tol[i]);
    }

    if (this.phase === "WAIT") {
      this.armed = this.stillFor >= CFG.ARM_STILL_S && matched;
      if (this.armed) { this.prePose = a.slice(); this.lastArmedT = t; }
      const disp = this.prePose === null ? 0.0 : vdist(a, this.prePose);
      if (this.prePose !== null && disp < CFG.START_NEAR) this.lastNearT = t;
      const moving = this.vSlow > CFG.MOVE_THR || (this.prePose !== null && disp > CFG.START_DISP);
      if (moving && this.startCand === null) {
        this.startCand = t;
        this.startCandArmed = (t - this.lastArmedT) <= 1.0;
      } else if (this.startCand !== null) {
        if (!moving && this.vSlow < CFG.STILL_THR && disp < CFG.START_DISP) {
          this.startCand = null;
        } else if (this.startCandArmed && moving && t - this.startCand >= CFG.START_HOLD_S) {
          this.phase = "ACTIVE";
          this.startTime = Math.min(this.startCand, Math.max(this.lastNearT, t - CFG.HISTORY_S + 0.2));
          this.path = 0.0;
          events.push("start");
        }
      }
    } else if (this.phase === "ACTIVE") {
      if (this.prePose !== null) this.path = Math.max(this.path, vdist(a, this.prePose));
      if (!this.anchorSeen && this.path >= CFG.MIN_DRAW_PATH && this.stillFor >= CFG.ANCHOR_MIN_S) {
        this.anchorSeen = true;
        this.anchorT = this.stillSince;
        events.push("anchor");
      }
      if (this.anchorSeen && this.releaseT === null) {
        if (this.vFast > CFG.RELEASE_THR) {
          this.releaseT = t;
          events.push("release");
        } else if (this.vSlow > CFG.MOVE_THR && this.stillSince === null) {
          if (this.moveAfter === null) this.moveAfter = t;
          else if (t - this.moveAfter >= 0.15) {
            this.releaseT = this.moveAfter;
            this.softRelease = true;
            events.push("release");
          }
        } else {
          this.moveAfter = null;
        }
      }
      const refPose = this.home !== null ? this.home : this.prePose;
      const nearHome = refPose !== null && a.every((v, i) => Math.abs(v - refPose[i]) <= tol[i]);
      if (this.releaseT !== null) {
        const fresh = this.stillSince !== null && this.stillSince >= this.releaseT;
        if (this.softRelease && nearHome && this.stillFor >= CFG.ABORT_STILL_S) {
          this.phase = "ABORTED"; events.push("abort");
        } else if (this.stillFor >= CFG.FOLLOW_S && (fresh || t - this.releaseT >= CFG.FOLLOW_S + 0.5)) {
          this.phase = "ENDED"; this.endT = this.stillSince; events.push("end");
        }
      } else if (!this.anchorSeen && ((nearHome && this.stillFor >= CFG.ABORT_STILL_S) || this.stillFor >= CFG.STUCK_S)) {
        this.phase = "ABORTED"; events.push("abort");
      }
    }
    return events;
  }
}

// ---------------------------------------------------------------- salīdzināšana ar etalonu
export class ShotTracker {
  constructor(reference, refExtra = null) {
    this.refExtra = refExtra;
    const m = EXTRA_NAMES.length;
    this.xConsec = new Array(m).fill(0);
    this.xLast = new Array(m).fill(-1e9);
    this.xOut = new Array(m).fill(0);
    this.xAlerts = new Array(m).fill(0);
    this.xMax = new Array(m).fill(0);
    this.bestIdx = 0;
    this.ref = reference;
    this.n = reference.length;
    this.j = reference[0].length;
    this.idx = 0;
    let last = -1;
    const endRow = reference[this.n - 1];
    for (let i = 0; i < this.n; i++) {
      let mx = 0;
      for (let k = 0; k < this.j; k++) mx = Math.max(mx, Math.abs(reference[i][k] - endRow[k]));
      if (mx > CFG.END_FLAT_DEG) last = i;
    }
    this.endIdx = last >= 0 ? last + 1 : this.n - 1;
    this.consec = new Array(this.j).fill(0);
    this.lastAlert = new Array(this.j).fill(-1e9);
    this.frames = 0;
    this.outFrames = new Array(this.j).fill(0);
    this.alertCounts = new Array(this.j).fill(0);
    this.maxDev = new Array(this.j).fill(0);
  }
  get progress() { return this.idx / Math.max(1, this.n - 1); }
  get finished() { return this.idx >= this.endIdx; }
  syncTo(idx) { this.idx = Math.max(this.idx, Math.min(Math.trunc(idx), this.n - 1)); }
  _cost(row, a) {
    let s = 0;
    for (let k = 0; k < this.j; k++) s += clip(Math.abs(row[k] - a[k]) - CFG.MATCH_DEADBAND, 0, CFG.MATCH_CAP);
    return s;
  }
  update(a, tol, now, alert = true) {
    const lo = this.idx;
    let bestI = 0, bestC = Infinity;
    for (let i = lo; i < this.n; i++) {
      const c = this._cost(this.ref[i], a) + CFG.JUMP_PENALTY * (i - lo);
      if (c < bestC) { bestC = c; bestI = i - lo; }
    }
    this.idx = lo + bestI;
    const nlo = Math.max(0, this.idx - CFG.NEIGHBOR), nhi = Math.min(this.n - 1, this.idx + CFG.NEIGHBOR);
    let best = nlo, bc = Infinity;
    for (let i = nlo; i <= nhi; i++) {
      let s = 0;
      for (let k = 0; k < this.j; k++) s += Math.min(Math.abs(this.ref[i][k] - a[k]), CFG.MATCH_CAP);
      if (s < bc) { bc = s; best = i; }
    }
    this.bestIdx = best;
    const dev = this.ref[best].map((v, k) => Math.abs(v - a[k]));
    if (!alert) return [dev, []];
    this.frames += 1;
    const alerts = [];
    for (let k = 0; k < this.j; k++) {
      const out = dev[k] > tol[k];
      this.consec[k] = out ? this.consec[k] + 1 : 0;
      if (out) this.outFrames[k] += 1;
      this.maxDev[k] = Math.max(this.maxDev[k], dev[k]);
      if (this.consec[k] >= CFG.SUSTAIN_FRAMES && now - this.lastAlert[k] >= CFG.ALERT_COOLDOWN_S) {
        this.lastAlert[k] = now;
        this.alertCounts[k] += 1;
        alerts.push(JOINT_NAMES[k]);
      }
    }
    return [dev, alerts];
  }
  updateExtra(x, tolX, now, alert = true) {
    const m = EXTRA_NAMES.length;
    if (!this.refExtra || !x) return [new Array(m).fill(0), []];
    const ref = this.refExtra[Math.min(this.bestIdx, this.refExtra.length - 1)];
    const dev = x.map((v, k) => { const d = Math.abs(v - ref[k]); return Number.isNaN(d) ? 0 : d; });
    if (!alert) return [dev, []];
    const alerts = [];
    for (let k = 0; k < m; k++) {
      const out = dev[k] > tolX[k];
      this.xConsec[k] = out ? this.xConsec[k] + 1 : 0;
      if (out) this.xOut[k] += 1;
      this.xMax[k] = Math.max(this.xMax[k], dev[k]);
      if (this.xConsec[k] >= CFG.SUSTAIN_FRAMES && now - this.xLast[k] >= CFG.ALERT_COOLDOWN_S) {
        this.xLast[k] = now;
        this.xAlerts[k] += 1;
        alerts.push(EXTRA_NAMES[k]);
      }
    }
    return [dev, alerts];
  }
  xOutPct(k) { return (100 * this.xOut[k]) / Math.max(1, this.frames); }
  outPct(k) { return (100 * this.outFrames[k]) / Math.max(1, this.frames); }
  summaryCompact(shotNo, minPct = 10) {
    const lines = [];
    JOINT_NAMES.forEach((n, k) => {
      if (this.alertCounts[k] > 0 || this.outPct(k) >= minPct)
        lines.push(`${n}: ${this.outPct(k).toFixed(0)}% off, ${this.alertCounts[k]} alerts`);
    });
    if (this.refExtra) {
      EXTRA_NAMES.forEach((n, k) => {
        if (this.xAlerts[k] > 0 || this.xOutPct(k) >= minPct)
          lines.push(`${n}: ${this.xOutPct(k).toFixed(0)}% off, ${this.xAlerts[k]} alerts`);
      });
    }
    return [`Shot ${shotNo}:`].concat(lines.length ? lines : ["no deviations"]);
  }
}

// ---------------------------------------------------------------- iestatījumi
export class Settings {
  constructor() {
    this.ghost = true;
    this.autoReplay = true;
    this.replaySpeed = 0.5;
    this.sound = true;
    this.drawSide = "R";
    this.followS = CFG.FOLLOW_S;
    this.tolerance = CFG.DEFAULT_TOLERANCE;
    this.jointOn = Object.fromEntries(JOINT_NAMES.map((n) => [n, true]));
    this.jointOff = Object.fromEntries(JOINT_NAMES.map((n) => [n, 0]));
    this.extraOn = Object.fromEntries(EXTRA_NAMES.map((n) => [n, false]));
    this.extraTol = { ...EXTRA_DEFAULT_TOL };
    this.profile = "Respondent 1";
    this.distance = 70;
    this.facing = "environment";
    this.mirror = true;
    this.logFrames = false;
    this.model = "lite";
  }
  toJSON() { return { ...this }; }
  load(d) {
    if (!d || typeof d !== "object") return;
    for (const k of ["ghost", "autoReplay", "replaySpeed", "sound", "drawSide", "followS", "tolerance",
      "profile", "distance", "facing", "mirror", "logFrames", "model"]) {
      if (k in d && typeof d[k] === typeof this[k]) this[k] = d[k];
    }
    for (const k of ["jointOn", "jointOff", "extraOn", "extraTol"]) {
      if (d[k] && typeof d[k] === "object") for (const name of Object.keys(this[k])) {
        if (name in d[k] && typeof d[k][name] === typeof this[k][name]) this[k][name] = d[k][name];
      }
    }
  }
  tolVector(globalTol = this.tolerance) {
    return JOINT_NAMES.map((n) => (this.jointOn[n] ? Math.max(3, globalTol + this.jointOff[n]) : Infinity));
  }
  extraTolVector() { return EXTRA_NAMES.map((n) => (this.extraOn[n] ? this.extraTol[n] : Infinity)); }
}

// ---------------------------------------------------------------- stāvokļu automāts
export class Trainer {
  static IDLE = "IDLE"; static SET_CD = "SET_CD"; static SET_WAIT = "SET_WAIT"; static SET_REC = "SET_REC";
  static LIVE_WAIT = "LIVE_WAIT"; static LIVE_RUN = "LIVE_RUN"; static REPLAY = "REPLAY";

  // store: { loadRef(): obj|null, saveRef(obj), logShot(obj) -> index, logFrame(row) }
  constructor(store, settings) {
    this.store = store;
    this.settings = settings;
    this.autoReplay = true;
    this.showGhost = true;
    this.state = Trainer.IDLE;
    this.message = "";
    this.smoother = new Smoother();
    this.seg = null;
    this.buf = []; this.pbuf = []; this.ebuf = [];
    this.rec = []; this.prec = []; this.erec = [];
    this.tracker = null; this.dev = null; this.devX = null;
    this.summary = [];
    this.shotNo = 0;
    this.tState = 0; this.tShot = 0;
    this.countDisplay = 0; this._lastCount = null; this._lastReady = -1e9;
    this._beeps = [];
    this.shotFrames = [];
    this.lastShot = null;
    this.replayT0 = 0; this.replayRet = null;
    this.livePts = null;
    this._tolVec = null; this._tolX = EXTRA_NAMES.map(() => Infinity);
    this.onShotLogged = null;
    this.reloadReference();
  }

  reloadReference() {
    const r = this.store.loadRef();
    this.ref = r;
    this.reference = r ? r.frames : null;
    this.refPts = r && r.landmarks ? r.landmarks : null;
    this.refTiming = r ? r.timing : null;
    this.refRelease = r ? r.release_frame : null;
    this.refExtra = r && r.extras ? r.extras.frames : null;
    this.refExtraSide = r && r.extras ? r.extras.draw_side : null;
    this.lastShot = null;
    this.shotNo = 0;
  }

  canReplay() {
    return this.lastShot !== null && this.lastShot.frames.length >= 10 && this.refPts !== null;
  }
  _startReplay(now, ret) { this.state = Trainer.REPLAY; this.replayT0 = now; this.replayRet = ret; this.message = ""; }
  _endReplay(now) {
    if (this.replayRet === Trainer.LIVE_WAIT && this.reference) this._enterLiveWait(now);
    else this._toIdle("");
  }
  _afterLive(now) {
    if (this.autoReplay && this.canReplay()) this._startReplay(now, Trainer.LIVE_WAIT);
    else this._enterLiveWait(now);
  }
  replayFrame(now) {
    const fr = this.lastShot.frames;
    const dur = fr[fr.length - 1][0] - fr[0][0];
    const pos = Math.min(Math.max(0, (now - this.replayT0) * CFG.REPLAY_SPEED), dur);
    const target = fr[0][0] + pos;
    let i = 0;
    while (i + 1 < fr.length && fr[i + 1][0] <= target) i++;
    return [fr[i], dur > 0 ? pos / dur : 1.0];
  }

  press(name, now) {
    const s = this.state;
    if (s === Trainer.REPLAY) { this._endReplay(now); return; }
    if (name === "REPLAY") {
      if (s === Trainer.IDLE || s === Trainer.LIVE_WAIT) {
        if (this.canReplay()) this._startReplay(now, s); else this.message = "No shot to replay yet";
      }
      return;
    }
    if (name === "SET") {
      if (s === Trainer.IDLE || s === Trainer.LIVE_WAIT) this._startSet(now);
      else if (s === Trainer.SET_CD || s === Trainer.SET_WAIT) this._toIdle("Cancelled");
      else if (s === Trainer.SET_REC) this._finishSet(now, "manual");
      else this.message = "Press STOP first";
    } else if (name === "LIVE") {
      if (s === Trainer.IDLE) {
        if (!this.reference) this.message = "No reference yet - press SET first";
        else this._enterLiveWait(now);
      } else if ([Trainer.SET_CD, Trainer.SET_WAIT, Trainer.SET_REC].includes(s)) this.message = "Press STOP first";
    } else if (name === "STOP") {
      if (s === Trainer.SET_REC) this._finishSet(now, "manual");
      else if (s === Trainer.LIVE_RUN) { this._finishLive(now, "manual"); this._toIdle("Stopped"); }
      else if (s !== Trainer.IDLE) this._toIdle("Stopped");
    }
  }

  _toIdle(msg) { this.state = Trainer.IDLE; this.seg = null; this.tracker = null; this.dev = null; this.message = msg; }
  _startSet(now) {
    this.state = Trainer.SET_CD; this.tState = now; this._lastCount = null; this.message = ""; this.summary = [];
    this.smoother.reset(); this.buf = []; this.pbuf = []; this.ebuf = []; this.seg = new ShotSegmenter(null);
  }
  _enterSetWait(now) {
    this.state = Trainer.SET_WAIT; this.tState = now; this.buf = []; this.pbuf = []; this.ebuf = [];
    this.seg = new ShotSegmenter(null);
  }
  _enterLiveWait(now) {
    this.state = Trainer.LIVE_WAIT; this.tState = now; this.buf = []; this.pbuf = []; this.ebuf = [];
    this.tracker = null; this.dev = null; this.smoother.reset();
    const first = this.reference.slice(0, 3);
    const home = first[0].map((_, k) => first.reduce((s, r) => s + r[k], 0) / first.length);
    this.seg = new ShotSegmenter(home);
    this.message = "";
  }

  step(now, angles, tol, extra = null, pts = null, extras = null, tolX = null) {
    this._beeps = [];
    this._tolVec = Array.isArray(tol) ? tol : JOINT_NAMES.map(() => tol);
    this._tolX = tolX || EXTRA_NAMES.map(() => Infinity);
    const s = this.state;
    this.livePts = pts;
    let a = null;
    if (angles && s !== Trainer.IDLE) a = this.smoother.update(angles);

    if (s === Trainer.SET_CD) {
      if (a) this.seg.feedMeter(now, a);
      const remaining = CFG.COUNTDOWN_S - (now - this.tState);
      if (remaining <= 0) { this._beeps.push("go"); this._enterSetWait(now); }
      else {
        const n = Math.ceil(remaining);
        this.countDisplay = n;
        if (n !== this._lastCount) { this._lastCount = n; this._beeps.push("tick"); }
      }
    } else if (s === Trainer.SET_WAIT || s === Trainer.LIVE_WAIT) {
      if (a) {
        this.buf.push([now, a]); this.pbuf.push([now, pts]); this.ebuf.push([now, extras]);
        while (this.buf.length && now - this.buf[0][0] > CFG.HISTORY_S) { this.buf.shift(); this.pbuf.shift(); this.ebuf.shift(); }
        const wasArmed = this.seg.armed;
        const events = this.seg.update(now, a, this._tolVec);
        if (this.seg.armed && !wasArmed && now - this._lastReady >= CFG.READY_BEEP_GAP_S) {
          this._lastReady = now; this._beeps.push("ready");
        }
        if (events.includes("start")) this._onStart(now, this._tolVec);
      }
      if (s === Trainer.SET_WAIT && this.state === Trainer.SET_WAIT && now - this.tState >= CFG.SET_WAIT_TIMEOUT_S)
        this._toIdle("No shot detected - press SET to try again");
    } else if (s === Trainer.SET_REC || s === Trainer.LIVE_RUN) {
      let events = [];
      if (a) {
        events = this.seg.update(now, a, this._tolVec);
        if (s === Trainer.SET_REC) {
          this.rec.push([now, a]); this.prec.push(pts); this.erec.push(extras);
        } else {
          const quiet = this.seg.releaseT !== null && now - this.seg.releaseT < CFG.RELEASE_QUIET_S;
          const [dev, alerts] = this.tracker.update(a, this._tolVec, now, !quiet);
          this.dev = dev;
          this._beeps.push(...alerts);
          if (events.includes("release") && this.refRelease !== null && this.refRelease !== undefined) this.tracker.syncTo(this.refRelease);
          let devx = null;
          if (this.tracker.refExtra && extras) {
            const [dx, ax] = this.tracker.updateExtra(extras, this._tolX, now, !quiet);
            devx = dx; this._beeps.push(...ax);
          }
          this.devX = devx;
          if (pts) this.shotFrames.push([now, pts, this.tracker.idx, dev.slice(), devx]);
        }
      }
      if (events.includes("end")) {
        if (s === Trainer.SET_REC) this._finishSet(now, "auto");
        else { this._finishLive(now, "auto"); this._afterLive(now); }
      } else if (events.includes("abort")) {
        if (s === Trainer.SET_REC) {
          this.rec = []; this.prec = []; this.erec = [];
          this._enterSetWait(now); this.message = "Let-down - start your shot again";
        } else { this._enterLiveWait(now); this.message = "Shot cancelled (let-down)"; }
      } else if (s === Trainer.SET_REC && now - this.tShot >= CFG.SET_MAX_S) {
        this._finishSet(now, "timeout");
      } else if (s === Trainer.LIVE_RUN) {
        if (this.tracker.finished && this.seg.stillFor >= 1.0) { this._finishLive(now, "tracker_end"); this._afterLive(now); }
        else if (now - this.tShot >= CFG.LIVE_MAX_S) { this._finishLive(now, "timeout"); this._afterLive(now); }
      }
    } else if (s === Trainer.REPLAY) {
      const fr = this.lastShot.frames;
      const dur = fr[fr.length - 1][0] - fr[0][0];
      if (now - this.replayT0 >= dur / CFG.REPLAY_SPEED + CFG.REPLAY_END_HOLD_S) this._endReplay(now);
    }

    if (angles && s !== Trainer.IDLE && this.store.logFrame) {
      const seg = this.seg;
      this.store.logFrame({ t: now, state: s, stage: seg ? seg.stage : "", vFast: seg ? seg.vFast : 0, vSlow: seg ? seg.vSlow : 0,
        raw: angles, smooth: a, extra });
    }
    return this._beeps;
  }

  _onStart(now, tol) {
    const tFrom = this.seg.startTime - CFG.START_PAD_S;
    const idxs = this.buf.map((b, i) => (b[0] >= tFrom ? i : -1)).filter((i) => i >= 0);
    const pre = idxs.map((i) => this.buf[i]);
    const ppre = idxs.map((i) => this.pbuf[i][1]);
    const epre = idxs.map((i) => this.ebuf[i][1]);
    this.tShot = this.seg.startTime;
    this.summary = []; this.message = "";
    if (this.state === Trainer.SET_WAIT) {
      this.state = Trainer.SET_REC;
      this.rec = pre.slice(); this.prec = ppre.slice(); this.erec = epre.slice();
    } else {
      this.state = Trainer.LIVE_RUN;
      this.tracker = new ShotTracker(this.reference, this._extraRefEff());
      this.dev = null; this.devX = null; this.shotFrames = [];
      pre.forEach(([t, x], i) => {
        const [dev] = this.tracker.update(x, tol, t, false);
        this.dev = dev;
        let devx = null;
        if (this.tracker.refExtra && epre[i]) [devx] = this.tracker.updateExtra(epre[i], this._tolX, t, false);
        if (ppre[i]) this.shotFrames.push([t, ppre[i], this.tracker.idx, dev.slice(), devx]);
      });
    }
  }

  extraValid() {
    return EXTRA_NAMES.map((n) => !this.refExtra ? false : (!EXTRA_SIDE_DEPENDENT.has(n) || this.refExtraSide === this.settings.drawSide));
  }
  _extraRefEff() {
    if (!this.refExtra) return null;
    const valid = this.extraValid();
    return this.refExtra.map((row) => row.map((v, k) => (valid[k] ? v : NaN)));
  }

  _finishSet(now, outcome) {
    let rec = this.rec, prec = this.prec, erec = this.erec;
    this.rec = []; this.prec = []; this.erec = [];
    const times = rec.map((r) => r[0]);
    let series = rec.length ? rec.map((r) => r[1]) : null;
    const seg = this.seg;
    let releaseFrame = null;
    if (series && seg && seg.releaseT !== null) {
      let bi = 0, bd = Infinity;
      times.forEach((t, i) => { const d = Math.abs(t - seg.releaseT); if (d < bd) { bd = d; bi = i; } });
      releaseFrame = bi;
    }
    if (series && (outcome === "manual" || outcome === "timeout")) {
      const r = trimRange(series);
      if (!r) series = null;
      else { series = series.slice(r[0], r[1] + 1); prec = prec.slice(r[0], r[1] + 1); erec = erec.slice(r[0], r[1] + 1); }
      releaseFrame = null;
    }
    if (!series || series.length < CFG.MIN_REF_FRAMES) { this._toIdle("Recording too short or no motion - try again"); return; }
    const duration = times.length > 1 ? times[times.length - 1] - times[0] : 0;
    const pts = prec.length === series.length && prec.every((p) => p) ? prec : null;
    const extrasArr = erec.length === series.length && erec.every((e) => e) ? erec : null;
    const side = this.settings.drawSide;
    const timing = seg && outcome === "auto" ? seg.timings() : null;
    const r2 = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
    const ref = {
      joints: JOINT_NAMES, created: new Date().toISOString(), duration_s: r2(duration, 2),
      release_frame: releaseFrame, timing,
      frames: series.map((row) => row.map((v) => r2(v, 2))),
    };
    if (extrasArr) ref.extras = { names: EXTRA_NAMES, draw_side: side, frames: extrasArr.map((row) => row.map((v) => r2(v, 3))) };
    if (pts) { ref.points = DRAW_POINTS; ref.landmarks = pts.map((p) => p.map((q) => [r2(q[0], 4), r2(q[1], 4)])); }
    this.store.saveRef(ref);
    this.ref = ref; this.reference = ref.frames; this.refPts = ref.landmarks || null;
    this.refTiming = timing; this.refRelease = releaseFrame;
    this.refExtra = ref.extras ? ref.extras.frames : null; this.refExtraSide = ref.extras ? side : null;
    this.shotNo = 0;
    this.store.logShot({ shot_no: 0, mode: "SET", duration_s: r2(duration, 2), outcome, tolerance: "",
      release_found: seg && seg.releaseT !== null ? 1 : 0, path_deg: seg ? r2(seg.path, 1) : 0, timing, tracker: null });
    this._beeps.push("done");
    if (outcome === "auto") {
      this._enterLiveWait(now);
      this.message = `Reference saved (${series.length} frames, ${duration.toFixed(1)}s). LIVE is on - set up and shoot`;
    } else {
      this._toIdle(`Reference saved (${series.length} frames, ${duration.toFixed(1)}s) - ended by ${outcome}`);
    }
  }

  _finishLive(now, outcome) {
    const tr = this.tracker, seg = this.seg;
    if (!tr) return;
    this.shotNo += 1;
    const timing = seg ? seg.timings() : null;
    const tlines = timingLines(timing, this.refTiming);
    this.summary = tr.summaryCompact(this.shotNo).concat(tlines.length ? ["Timing:"].concat(tlines) : []);
    const idx = this.store.logShot({ shot_no: this.shotNo, mode: "LIVE", duration_s: Math.round((now - this.tShot) * 100) / 100,
      outcome, tolerance: this.settings.tolerance, release_found: seg && seg.releaseT !== null ? 1 : 0,
      path_deg: seg ? Math.round(seg.path * 10) / 10 : 0, timing, tracker: tr });
    this._beeps.push("done");
    this.lastShot = { frames: this.shotFrames, no: this.shotNo, timingLines: tlines,
      tol: this._tolVec, tolX: this._tolX, logIndex: idx };
    this.shotFrames = [];
    this.tracker = null;
    if (this.onShotLogged) this.onShotLogged(idx, this.shotNo);
  }

  liveTimerText(now) {
    const seg = this.seg;
    if (!seg || seg.phase !== "ACTIVE" || seg.startTime === null) return "";
    const ref = this.refTiming || {};
    let name, el;
    if (seg.releaseT !== null) { name = "follow"; el = now - seg.releaseT; }
    else if (seg.anchorSeen && seg.anchorT !== null) { name = "hold"; el = now - seg.anchorT; }
    else { name = "draw"; el = now - seg.startTime; }
    const r = ref[name + "_s"];
    return `${name} ${el.toFixed(1)}s` + (r !== null && r !== undefined ? ` (ref ${r.toFixed(1)}s)` : "");
  }

  statusText(now) {
    const s = this.state;
    if (s === Trainer.IDLE) {
      const ref = this.reference ? `reference: ${this.reference.length} frames` : "no reference";
      return `Ready (${ref}). ${this.message}`.trim();
    }
    if (s === Trainer.SET_CD) return "SET: get into your set-up pose";
    if (s === Trainer.SET_WAIT) return `${this.seg && this.seg.armed ? "READY - shoot now" : "SET: hold still in set-up pose"} ${this.message}`.trim();
    if (s === Trainer.SET_REC) return `RECORDING ${(now - this.tShot).toFixed(1)}s - ends after follow-through (or press STOP)`;
    if (s === Trainer.LIVE_WAIT) {
      const t = this.seg && this.seg.armed ? `READY - shoot (shot ${this.shotNo + 1})` : `LIVE: stand in set-up pose (shot ${this.shotNo + 1})`;
      return `${t} ${this.message}`.trim();
    }
    if (s === Trainer.REPLAY) return `REPLAY shot ${this.lastShot.no} at ${CFG.REPLAY_SPEED}x - any button skips`;
    if (s === Trainer.LIVE_RUN) return `LIVE - shot ${this.shotNo + 1}, progress ${(100 * this.tracker.progress).toFixed(0)}%`;
    return this.message;
  }
}
