import * as THREE from "three";
import { products } from "./products";
import { clamp01, easeInOut, lerp, smoothstep } from "./store";

/**
 * The scroll timeline. Everything is measured in scroll units (1 unit = one
 * screen height). Tweak these numbers to change the pacing of the story.
 */

// ── scene layout ─────────────────────────────────────────────────────────────
export const DOME_R = 8;
export const DESK_Y = 0.76; // desk top height
export const SCREEN = { x: 0, y: 1.13, z: -0.22, w: 0.64, h: 0.4 };
export const COIN_R = 0.12;
export const COIN_T = 0.026;
export const MAT_Y = DESK_Y + 0.004;
export const COIN_ON_MAT = new THREE.Vector3(-0.5, MAT_Y + COIN_T / 2, 0.12);
const COIN_DESK_EDGE = new THREE.Vector3(-0.55, DESK_Y + COIN_R, 0.4);

export const COIN_RING = 3.9;
export const PANEL_RING = 6.2;
export const PANEL_Y = 1.45;

const N = products.length;
/** Angle between product stations on the ring. */
export const STEP = Math.min(0.873, 4.9 / Math.max(1, N));
/** Where the coin joins the ring (radians; +z / the door is at PI/2). */
export const THETA0 = (125 * Math.PI) / 180;
/** Panels sit slightly ahead of the coin's stop so the coin is framed beside them. */
export const PANEL_LEAD = 0.14;
export const panelAngle = (i: number) => THETA0 + i * STEP + PANEL_LEAD;
export const PANEL_W = Math.min(2.4, 2 * PANEL_RING * Math.tan(STEP * 0.42));
export const PANEL_H = PANEL_W * 0.625;

// ── timeline beats ───────────────────────────────────────────────────────────
export const T = {
  heroEnd: 0.8,
  approach: 1.6,
  door: 2.15,
  inside: 2.7,
  bootStart: 2.9,
  bootEnd: 3.5,
  aboutStart: 3.5,
  aboutPage: 0.9,
  aboutPages: 3,
  aboutEnd: 6.2,
  coinUp: 6.25,
  coinEdge: 6.8,
  projects: 7.5,
  projectStep: 1.1,
} as const;

export const PROJECTS_END = T.projects + (N - 1) * T.projectStep + 0.6;
export const OUTRO_END = PROJECTS_END + 1.2;
/** Total scroll length in units (plus one screen for the last viewport). */
export const TOTAL_UNITS = OUTRO_END + 1;

export function aboutPage(t: number) {
  return Math.min(T.aboutPages - 1, Math.max(0, Math.floor((t - T.aboutStart) / T.aboutPage)));
}
export function bootProgress(t: number) {
  return smoothstep(T.bootStart, T.bootEnd, t);
}

/** Ring progress in "stations": holds on each product, then eases to the next. */
function stationProgress(t: number) {
  const u = Math.min(N - 1, Math.max(0, (t - T.projects) / T.projectStep));
  const i = Math.floor(u);
  if (i >= N - 1) return N - 1;
  const f = u - i;
  return i + easeInOut(clamp01((f - 0.55) / 0.45));
}
export function coinTheta(t: number) {
  return THETA0 + stationProgress(t) * STEP;
}
/** Index of the product currently framed, or -1 outside the projects section. */
export function activeProduct(t: number) {
  if (t < T.projects - 0.3 || t > PROJECTS_END + 0.4) return -1;
  return Math.round(stationProgress(t));
}

// ── blur ─────────────────────────────────────────────────────────────────────
const bump = (t: number, c: number, w: number) => Math.exp(-((t - c) ** 2) / (2 * w * w));
export function blurAt(t: number) {
  return bump(t, 2.0, 0.22) * 18 + bump(t, 6.5, 0.18) * 9 + bump(t, PROJECTS_END + 0.55, 0.22) * 8;
}

// ── camera ───────────────────────────────────────────────────────────────────
type Pose = { pos: THREE.Vector3; look: THREE.Vector3 };
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Distance from the monitor that fits the whole screen for a given aspect. */
function readingDistance(aspect: number) {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(40 / 2));
  const fitH = (SCREEN.h * 0.62) / tanHalf;
  const fitW = (SCREEN.w * 0.56) / (tanHalf * aspect);
  return Math.max(fitH, fitW);
}

function projectsPose(t: number, out: Pose) {
  const th = coinTheta(t);
  const camTh = th - 0.42;
  // Low and behind the coin: the coin sits in the lower third, the product screen above it.
  out.pos.set(Math.cos(camTh) * 2.1, 0.5, Math.sin(camTh) * 2.1);
  const lookTh = th + PANEL_LEAD * 0.9;
  out.look.set(Math.cos(lookTh) * PANEL_RING, PANEL_Y - 0.55, Math.sin(lookTh) * PANEL_RING);
  return out;
}

const tmpA: Pose = { pos: v(0, 0, 0), look: v(0, 0, 0) };
const tmpB: Pose = { pos: v(0, 0, 0), look: v(0, 0, 0) };

function keyframes(aspect: number): { t: number; pose: (o: Pose) => Pose }[] {
  const heroZ = aspect < 0.8 ? 44 : 30;
  const read = readingDistance(aspect);
  const set = (p: THREE.Vector3, l: THREE.Vector3) => (o: Pose) => {
    o.pos.copy(p);
    o.look.copy(l);
    return o;
  };
  return [
    { t: 0, pose: set(v(0, 3.6, heroZ), v(0, 9, 0)) },
    { t: T.heroEnd, pose: set(v(0, 3.6, heroZ), v(0, 9, 0)) },
    { t: T.approach, pose: set(v(0, 1.9, 13), v(0, 1.5, 0)) },
    { t: T.door, pose: set(v(0, 1.6, 7.0), v(0, 1.3, 0)) },
    { t: T.inside, pose: set(v(0, 1.55, 2.6), v(0, 1.05, 0)) },
    { t: T.bootEnd - 0.3, pose: set(v(0, SCREEN.y + 0.01, SCREEN.z + read), v(0, SCREEN.y, SCREEN.z)) },
    { t: T.aboutEnd, pose: set(v(0, SCREEN.y + 0.01, SCREEN.z + read), v(0, SCREEN.y, SCREEN.z)) },
    { t: T.coinEdge - 0.05, pose: set(v(-1.25, 1.3, 1.55), v(-0.45, 0.82, 0.2)) },
    { t: 7.15, pose: set(v(-2.0, 0.95, 2.5), v(-0.9, 0.3, 1.5)) },
    { t: T.projects, pose: (o) => projectsPose(T.projects, o) },
    { t: PROJECTS_END, pose: (o) => projectsPose(PROJECTS_END, o) },
    { t: OUTRO_END, pose: set(v(0, 2.6, 2.4), v(0, 9, -1.5)) },
  ];
}

let cachedAspect = -1;
let frames: ReturnType<typeof keyframes> = [];

export function cameraPose(t: number, aspect: number, out: Pose) {
  if (aspect !== cachedAspect) {
    frames = keyframes(aspect);
    cachedAspect = aspect;
  }
  if (t >= T.projects && t <= PROJECTS_END) return projectsPose(t, out);
  if (t <= frames[0].t) return frames[0].pose(out);
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (t <= b.t) {
      const u = easeInOut(clamp01((t - a.t) / (b.t - a.t)));
      a.pose(tmpA);
      b.pose(tmpB);
      out.pos.lerpVectors(tmpA.pos, tmpB.pos, u);
      out.look.lerpVectors(tmpA.look, tmpB.look, u);
      return out;
    }
  }
  return frames[frames.length - 1].pose(out);
}

// ── coin ─────────────────────────────────────────────────────────────────────
const UP = v(0, 1, 0);
const Y_AXIS = v(0, 1, 0);
const qAlign = new THREE.Quaternion();
const qSpin = new THREE.Quaternion();
const qLean = new THREE.Quaternion();
const side = v(0, 0, 0);
const dir = v(0, 0, 0);

/** Coin standing on its edge, rolling along `d`, spun by `roll` radians. */
function edgeQuat(d: THREE.Vector3, roll: number, lean: number, out: THREE.Quaternion) {
  side.crossVectors(UP, d).normalize();
  qAlign.setFromUnitVectors(Y_AXIS, side);
  qSpin.setFromAxisAngle(Y_AXIS, roll);
  out.copy(qAlign).multiply(qSpin);
  if (lean) out.premultiply(qLean.setFromAxisAngle(d, lean));
  return out;
}

// Path from the desk edge, off the desk, and onto the ring (cubic bezier).
const RING_START = v(Math.cos(THETA0) * COIN_RING, COIN_R, Math.sin(THETA0) * COIN_RING);
const RING_DIR = v(-Math.sin(THETA0), 0, Math.cos(THETA0));
const dropCurve = new THREE.CubicBezierCurve3(
  v(COIN_DESK_EDGE.x, 0, COIN_DESK_EDGE.z),
  v(-0.75, 0, 1.5),
  v(RING_START.x - RING_DIR.x * 1.2, 0, RING_START.z - RING_DIR.z * 1.2),
  v(RING_START.x, 0, RING_START.z),
);
const DROP_LEN = dropCurve.getLength();
const STANDUP_ROLL_LEN = COIN_ON_MAT.distanceTo(COIN_DESK_EDGE);
const flat = new THREE.Quaternion();
const edgeStart = new THREE.Quaternion();
const p = v(0, 0, 0);

function dropHeight(u: number) {
  const top = DESK_Y + COIN_R;
  if (u < 0.06) return top;
  if (u < 0.3) {
    const k = (u - 0.06) / 0.24;
    return lerp(top, COIN_R, k * k);
  }
  if (u < 0.44) {
    const k = (u - 0.3) / 0.14;
    return COIN_R + Math.sin(k * Math.PI) * 0.14;
  }
  if (u < 0.52) {
    const k = (u - 0.44) / 0.08;
    return COIN_R + Math.sin(k * Math.PI) * 0.03;
  }
  return COIN_R;
}

export function coinPose(t: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
  // Lying flat on the engineering mat.
  if (t < T.coinUp) {
    pos.copy(COIN_ON_MAT);
    quat.copy(flat);
    return;
  }
  // Stand up on its edge, then roll to the front edge of the desk.
  if (t < T.coinEdge) {
    const u = clamp01((t - T.coinUp) / (T.coinEdge - T.coinUp));
    dir.subVectors(COIN_DESK_EDGE, COIN_ON_MAT).setY(0).normalize();
    const standU = easeInOut(clamp01(u / 0.4));
    const rollU = easeInOut(clamp01((u - 0.4) / 0.6));
    edgeQuat(dir, rollU * (STANDUP_ROLL_LEN / COIN_R), 0, edgeStart);
    quat.slerpQuaternions(flat, edgeStart, standU);
    pos.lerpVectors(COIN_ON_MAT, COIN_DESK_EDGE, rollU);
    pos.y = lerp(COIN_ON_MAT.y, DESK_Y + COIN_R, standU);
    return;
  }
  const rollBase = STANDUP_ROLL_LEN / COIN_R;
  // Off the desk, bounce on the floor, curve onto the ring.
  if (t < T.projects) {
    const u = clamp01((t - T.coinEdge) / (T.projects - T.coinEdge));
    dropCurve.getPointAt(u, p);
    dropCurve.getTangentAt(u, dir).setY(0).normalize();
    pos.set(p.x, dropHeight(u), p.z);
    edgeQuat(dir, rollBase + (u * DROP_LEN) / COIN_R, 0, quat);
    return;
  }
  // Rolling around the ring of products, leaning into the turn.
  const th = coinTheta(t);
  pos.set(Math.cos(th) * COIN_RING, COIN_R, Math.sin(th) * COIN_RING);
  dir.set(-Math.sin(th), 0, Math.cos(th));
  // Lean scales with angular speed so it eases in and out with the roll.
  const speed = (coinTheta(t + 0.01) - th) / 0.01;
  const maxSpeed = (STEP * 1.5) / (0.45 * T.projectStep);
  edgeQuat(
    dir,
    rollBase + (DROP_LEN + (th - THETA0) * COIN_RING) / COIN_R,
    0.14 * clamp01(speed / maxSpeed),
    quat,
  );
}
