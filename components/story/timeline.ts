import * as THREE from "three";
import { paintings, products } from "./content";
import { bump, clamp01, easeInOut, lerp, prog, smoothstep } from "./store";
import { INTRO, introTime, ip } from "./intro";

/**
 * The story timeline in scroll units (1 unit = one screen of scrolling).
 * Each scene lives at its own origin; only the active scene is rendered and
 * a full-screen transition (sand, black or a flash) hides each cut.
 */

export type SceneId = "desert" | "server" | "vault" | "green";

// ── layout constants ─────────────────────────────────────────────────────────
/**
 * The site is one continuous space: forecourt → sliding doors → lobby with the
 * reception desk → turn left past the lounge → the gallery wing.
 */
export const PLAN = {
  doorZ: 2,
  lobby: { x0: -34, x1: 14, z0: -14, z1: 2, h: 12 },
  desk: { x: 0, z: -10.5 },
  gallery: { x0: -112, x1: -38.5, z0: -16, z1: 4, axisZ: -6, wall: 9 },
};
export const PAINT = { w: 2.6, h: 3.3, y: 3.1 };
/**
 * The lift on the lobby's right-hand wall and the corridor upstairs. The lift car
 * sits just behind the wall (x > wallX); upstairs, the corridor runs back along -x
 * to the server-room door at its far end (the same passage the server room starts in).
 */
/** Eye height of the visitor: a tall adult, so rooms read at a natural, slightly commanding height. */
export const EYE = 1.85;

export const LIFT = { wallX: 17.5, z: -7.5, doorW: 1.7, doorH: 2.75, carX0: 18.05, carD: 2.4, carW: 2.3, carH: 2.8, upY: 14 };
export const CORRIDOR = { x0: -22, x1: 17.5, z: -7.5, w: 3.4, h: 3.2, y: LIFT.upY };
/** side 1 = the left (+z) wall as you walk in, -1 = the right wall. */
export const paintingSpot = (i: number) => ({ x: -48 - i * 9.5, side: i % 2 === 0 ? 1 : -1 });
export const paintingWallZ = (side: number) => (side > 0 ? PLAN.gallery.z1 : PLAN.gallery.z0);
export const SERVER = { aisle: 24, presenterZ: -31 };
/**
 * The passage between gallery and server room: identical in both places
 * (dark walls, a light strip, frosted doors 2.5 m ahead), so the hand-over
 * from one to the other is invisible.
 */
export const PASSAGE = { len: 6, width: 3, height: 3, camZ: 6.5, doorZ: 4 };
export const N = products.length;
export const CARD = { radius: 3.3, rise: 1.5, angle: 0.95 };

// ── beats ────────────────────────────────────────────────────────────────────
const PSTART = 3.8; // reach the gallery
const PSTEP = 1.4; // per painting: approach, turn to face, read, turn back
const PAINTINGS_DONE = PSTART + paintings.length * PSTEP;
/** the gallery is a dead end: after the last painting, turn round and head back */
const GALLERY_END = PAINTINGS_DONE + 0.45;
/** back through the lobby to the lift on the right, up to the corridor, into the server room */
const LIFT_START = PAINTINGS_DONE + 3.0; // walking up to the lift doors (they open)
const SERVER_START = LIFT_START + 4.3;
export const GATE = SERVER_START + 2.3; // the conversation
const VAULT_START = GATE + 1.5;
export const B = {
  heroHold: 0.5,
  doors: 1.75,
  lobby: 2.15,
  galleryStart: PSTART,
  galleryEnd: GALLERY_END,
  /** the lift: doors open as you walk up, in, turn round, doors close, ride up, doors open on the corridor */
  liftOpen: LIFT_START,
  liftIn: LIFT_START + 0.55,
  liftClose: LIFT_START + 0.95,
  rideStart: LIFT_START + 1.2,
  rideEnd: LIFT_START + 1.95,
  liftArrive: LIFT_START + 2.05,
  corridor: LIFT_START + 2.5,
  serverStart: SERVER_START,
  gate: GATE,
  vaultStart: VAULT_START,
  coinFace: VAULT_START + 1.8, // coin turns from edge-on to facing
  dust: VAULT_START + 2.0, // warm dust bloom behind the coin
  pass: VAULT_START + 3.0, // coin swings through the camera
  projects: VAULT_START + 4.0,
  projectStep: 1.0,
  /** after the last product the camera sinks down the column into the green room */
  greenStart: VAULT_START + 4.0 + Math.max(0, N - 1) * 1.0 + 0.8,
  /** the green room sits directly below the column, in the same space */
  greenY: -(N * 1.5 + 22),
} as const;
export const PROJECTS_END = B.greenStart;
export const GREEN_START = B.greenStart;
export const STORY_END = GREEN_START + 3.4;
/** One extra screen beyond the story leaves room to scroll into the footer. */
export const TOTAL_UNITS = STORY_END + 1.5;

/** Scroll unit where the visitor is squarely reading painting i. */
export const paintingHold = (i: number) => PSTART + i * PSTEP + 0.88;
/** Index of the painting being read right now, or -1. */
export function readingPainting(t: number) {
  for (let i = 0; i < paintings.length; i++) {
    const a = PSTART + i * PSTEP;
    if (t >= a + 0.58 && t <= a + 1.18) return i;
  }
  return -1;
}

export const RANGES: [SceneId, number, number][] = [
  ["desert", -Infinity, SERVER_START],
  ["server", SERVER_START, VAULT_START],
  ["vault", VAULT_START, GREEN_START],
  ["green", GREEN_START, Infinity],
];
export function activeScene(t: number): SceneId {
  for (const [id, a, b] of RANGES) if (t >= a && t < b) return id;
  return "green";
}

/** Full-screen transition colour and opacity at a cut. */
export function transitionAt(t: number): { color: string; opacity: number } {
  const cuts: [number, string, number][] = [
  ];
  let best = { color: "#000", opacity: 0 };
  for (const [c, color, w] of cuts) {
    const o = clamp01(bump(t, c, w) * 1.35);
    if (o > best.opacity) best = { color, opacity: o };
  }
  return best;
}

// ── projects helix ───────────────────────────────────────────────────────────
/** How many cards are currently in the helix (changes with the category filter). */
export const helix = { count: N };

/** Continuous index of the card at the front (holds on each card, then eases). */
export function cardProgress(t: number, count = helix.count) {
  const u = Math.min(count - 1, Math.max(0, (t - B.projects) / B.projectStep));
  const i = Math.floor(u);
  if (i >= count - 1) return count - 1;
  const f = u - i;
  return i + easeInOut(clamp01((f - 0.45) / 0.55));
}

// ── cameras ──────────────────────────────────────────────────────────────────
/** shift: vertical lens shift (fraction of frame height) so verticals stay straight. */
export type Pose = { pos: THREE.Vector3; look: THREE.Vector3; fov: number; shift: number };
const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

type Key = { t: number; pos: THREE.Vector3; look: THREE.Vector3; fov?: number; shift?: number };
function path(keys: Key[], t: number, out: Pose, defFov: number) {
  if (t <= keys[0].t) {
    out.pos.copy(keys[0].pos);
    out.look.copy(keys[0].look);
    out.fov = keys[0].fov ?? defFov;
    out.shift = keys[0].shift ?? 0;
    return out;
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t <= b.t) {
      const u = easeInOut(prog(t, a.t, b.t));
      out.pos.lerpVectors(a.pos, b.pos, u);
      out.look.lerpVectors(a.look, b.look, u);
      out.fov = lerp(a.fov ?? defFov, b.fov ?? defFov, u);
      out.shift = lerp(a.shift ?? 0, b.shift ?? 0, u);
      return out;
    }
  }
  const k = keys[keys.length - 1];
  out.pos.copy(k.pos);
  out.look.copy(k.look);
  out.fov = k.fov ?? defFov;
  out.shift = k.shift ?? 0;
  return out;
}

const introPose: Pose = { pos: P(0, 0, 0), look: P(0, 0, 0), fov: 32, shift: 0 };
const scrollPose: Pose = { pos: P(0, 0, 0), look: P(0, 0, 0), fov: 50, shift: 0 };

function desertCam(t: number, aspect: number, out: Pose) {
  const portrait = aspect < 0.9;
  // level camera + lens shift: the building stands straight, centred, sky above
  const heroPos = portrait ? P(-3, 6, 165) : P(-9, 6, 112);
  const heroFov = portrait ? 62 : 42;
  const heroShift = portrait ? 0.2 : 0.3;
  path(siteKeys(portrait, heroPos, heroFov, heroShift), t, scrollPose, 50);
  const s = introTime();
  if (s === Infinity || s >= INTRO.done) return copyPose(scrollPose, out);
  // intro: a drone hovering high over the roof while the outlines draw and the building
  // fills, drifting slowly round; then it swings down and out to the full front view
  const drift = ip(0, INTRO.swoop);
  const a = lerp(-0.55, -0.15, drift); // slow orbit
  const r = lerp(46, 40, drift);
  const h = (portrait ? 175 : 140) - 12 * drift;
  const cx = -14;
  const cz = -10;
  introPose.pos.set(cx + Math.sin(a) * r, h, cz + Math.cos(a) * r);
  introPose.look.set(cx, 14, cz - 4);
  introPose.fov = portrait ? 58 : 42;
  introPose.shift = 0;
  const k = easeInOut(ip(INTRO.swoop, INTRO.swoop + 2.8));
  if (k <= 0) return copyPose(introPose, out);
  // arc through a high point in front of the building, so the camera sweeps down and back
  const ctrl = P(lerp(introPose.pos.x, scrollPose.pos.x, 0.5), h * 0.75, scrollPose.pos.z * 0.85);
  const u = 1 - k;
  out.pos
    .copy(introPose.pos)
    .multiplyScalar(u * u)
    .addScaledVector(ctrl, 2 * u * k)
    .addScaledVector(scrollPose.pos, k * k);
  out.look.lerpVectors(introPose.look, scrollPose.look, k);
  out.fov = lerp(introPose.fov, scrollPose.fov, k);
  out.shift = lerp(0, scrollPose.shift, k);
  return out;
}

function copyPose(a: Pose, out: Pose) {
  out.pos.copy(a.pos);
  out.look.copy(a.look);
  out.fov = a.fov;
  out.shift = a.shift;
  return out;
}

function serverCam(t: number, _aspect: number, out: Pose) {
  const passFov = _aspect < 0.9 ? 70 : 60;
  const face = P(0, 1.62, SERVER.presenterZ);
  const hand = P(0.32, 1.15, SERVER.presenterZ + 0.3);
  if (t <= GATE) {
    return path(
      [
        { t: SERVER_START, pos: P(0, EYE, PASSAGE.camZ), look: P(0, EYE - 0.05, PASSAGE.camZ - 15), fov: passFov },
        { t: SERVER_START + 0.5, pos: P(0, EYE, 2), look: P(0, 1.6, -10), fov: 56 },
        { t: GATE - 0.5, pos: P(0, EYE - 0.02, SERVER.presenterZ + 4.2), look: face },
        { t: GATE, pos: P(0, EYE - 0.04, SERVER.presenterZ + 3.4), look: face },
      ],
      t,
      out,
      52,
    );
  }
  // follow the coin: toss, then it floats into the lens and becomes the hero coin
  const f = coinFlip(t, tmpFlip);
  const cam = flipCamera(_aspect, f, tmpCam);
  const follow = smoothstep(GATE, GATE + 0.45, t);
  const settle = smoothstep(GATE + 0.75, VAULT_START, t);
  out.pos.set(0, EYE - 0.04, SERVER.presenterZ + 3.4).lerp(cam.pos, easeInOut(settle));
  out.look.lerpVectors(face, f.pos, follow).lerp(cam.look, settle);
  out.fov = lerp(52, 42, settle);
  out.shift = 0;
  return out;
}
const tmpV = new THREE.Vector3();

export type FlipState = { pos: THREE.Vector3; rotX: number; rotY: number; scale: number; dark: number };
const tmpFlip: FlipState = { pos: new THREE.Vector3(), rotX: 0, rotY: 0, scale: 0.09, dark: 0 };
const tmpCam: Pose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 42, shift: 0 };
/**
 * Where the coin rests: the presenter's left palm. The presenter video moves this
 * every frame from its tracked hand positions (see ServerRoom.tsx), so the coin
 * stays in his hand until the toss carries it away.
 */
export const presenterHand = new THREE.Vector3(0.3, 1.05, SERVER.presenterZ + 0.1);
/** The coin's size while it sits in the hand (it grows to full size as it flies). */
const IN_HAND_SCALE = 0.042;
const HAND = presenterHand;
const APEX = new THREE.Vector3(0.12, 2.65, SERVER.presenterZ + 0.9);
const REST = new THREE.Vector3(0, 2.05, SERVER.presenterZ + 1.4);
/** The hero coin is radius 1 seen from 4.2 away; at the hand-off the small coin matches that framing. */
const HANDOFF_DIST = 1.2;
const HANDOFF_SCALE = HANDOFF_DIST / 4.2;

/**
 * The flipped coin, in server-room space: tossed up spinning, then it drifts
 * toward the camera, slows, turns edge-on and grows until it sits exactly where
 * the hero coin starts, so the next scene picks it up without a cut.
 */
export function coinFlip(t: number, out: FlipState) {
  const toss = prog(t, GATE + 0.12, GATE + 0.8);
  const drift = easeInOut(prog(t, GATE + 0.8, VAULT_START));
  const up = 1 - Math.pow(1 - toss, 2.2);
  out.pos.set(lerp(HAND.x, APEX.x, toss), HAND.y + (APEX.y - HAND.y) * up, lerp(HAND.z, APEX.z, toss)).lerp(REST, drift);
  // six full turns that ease out exactly on a whole turn, so it lands square
  out.rotX = Math.PI * 2 * 6 * (1 - Math.pow(1 - prog(t, GATE + 0.12, VAULT_START), 2.4));
  out.rotY = lerp(0.3, Math.PI / 2, smoothstep(GATE + 0.9, VAULT_START, t));
  // resting in the palm it leans back a little, face up toward the viewer
  out.rotX -= 0.45 * (1 - smoothstep(0, 0.25, toss));
  out.scale = lerp(lerp(IN_HAND_SCALE, 0.09, smoothstep(0, 0.5, toss)), HANDOFF_SCALE, drift);
  out.dark = smoothstep(GATE + 0.55, VAULT_START - 0.05, t);
  return out;
}

/** Camera pose at the hand-off: the hero coin's opening framing, scaled down. */
function flipCamera(aspect: number, f: FlipState, out: Pose) {
  const narrow = aspect < 0.9 ? 1.6 : 1;
  const k = f.scale;
  out.pos.set(f.pos.x, f.pos.y + 0.1 * k, f.pos.z + 4.2 * narrow * k);
  out.look.set(f.pos.x, f.pos.y - 0.1 * k, f.pos.z);
  return out;
}

function vaultCam(t: number, aspect: number, out: Pose) {
  const narrow = aspect < 0.9 ? 1.6 : 1;
  if (t < B.projects) {
    return path(
      [
        { t: VAULT_START, pos: P(0, 0.1, 4.2 * narrow), look: P(0, -0.1, 0) },
        { t: B.coinFace, pos: P(0, 0, 3.4 * narrow), look: P(0, -0.2, 0) },
        { t: B.dust, pos: P(0.6, 0.2, 4.0 * narrow), look: P(0, -0.3, 0) },
        { t: B.pass, pos: P(0, 0.1, 3.6 * narrow), look: P(0, 0, 0) },
        { t: B.projects, pos: P(0, 0.4, 2.0), look: P(0, 0, -10) },
      ],
      t,
      out,
      42,
    );
  }
  // projects: ride down the column; the active card sits in front of us
  const k = cardProgress(t);
  const y = -k * CARD.rise;
  out.pos.set(0.4, y + 0.35, -10 + CARD.radius + 4.6 * narrow);
  out.look.set(0, y - 0.1, -10);
  out.fov = 42;
  out.shift = 0;
  return out;
}

function greenCam(t: number, aspect: number, out: Pose) {
  const narrow = aspect < 0.9 ? 1.6 : 1;
  const yLast = -(N - 1) * CARD.rise;
  const gy = B.greenY;
  return path(
    [
      { t: GREEN_START, pos: P(0.4, yLast + 0.35, -10 + CARD.radius + 4.6 * narrow), look: P(0, yLast - 0.1, -10), fov: 42 },
      { t: GREEN_START + 0.7, pos: P(0, yLast - 7, -3), look: P(0, yLast - 16, -9), fov: 46 },
      { t: GREEN_START + 1.5, pos: P(0, gy + 9.5, 7.5), look: P(0, gy + 4, 0), fov: 50 },
      { t: GREEN_START + 2.4, pos: P(0, gy + EYE, 6.4), look: P(0, gy + 3, 0), fov: 50 },
      { t: STORY_END, pos: P(0, gy + 1.5, 5.2), look: P(0, gy + 1.4, 0), fov: 50 },
    ],
    t,
    out,
    50,
  );
}

export function cameraFor(scene: SceneId, t: number, aspect: number, out: Pose) {
  switch (scene) {
    case "desert":
      return desertCam(t, aspect, out);
    case "server":
      return serverCam(t, aspect, out);
    case "vault":
      return vaultCam(t, aspect, out);
    default:
      return greenCam(t, aspect, out);
  }
}


let siteCache: { key: string; keys: Key[] } | null = null;
/** The stop at reception: where the visitor stands, what they face, and the directory board beside the desk. */
export const RECEPTION = {
  cam: new THREE.Vector3(0.2, EYE, -5.4),
  look: new THREE.Vector3(0.4, 1.45, -10.5),
  board: { x: 3.5, z: -7.7 },
};

/** The turn (yaw) that faces a point from the reception stop, relative to facing the desk. */
export function receptionYawTo(x: number, z: number) {
  const c = RECEPTION.cam;
  const d = RECEPTION.look;
  let a = Math.atan2(x - c.x, z - c.z) - Math.atan2(d.x - c.x, d.z - c.z);
  a = Math.atan2(Math.sin(a), Math.cos(a));
  return a;
}

/** Camera keys for the walk: hero → doors → lobby → lounge → each painting → end door. */
function siteKeys(portrait: boolean, heroPos: THREE.Vector3, heroFov: number, heroShift: number): Key[] {
  const key = `${portrait}`;
  if (siteCache?.key === key) return siteCache.keys;
  const g = PLAN.gallery;
  const fov = portrait ? 70 : 60;
  const keys: Key[] = [
    { t: 0, pos: heroPos, look: P(heroPos.x, 6, 0), fov: heroFov, shift: heroShift },
    { t: B.heroHold, pos: heroPos, look: P(heroPos.x, 6, 0), fov: heroFov, shift: heroShift },
    { t: 1.2, pos: P(0, EYE + 0.05, 40), look: P(0, 2.6, 0), fov: portrait ? 68 : 55, shift: 0.05 },
    { t: B.doors, pos: P(0, EYE, 9), look: P(0, 2.0, -6), fov },
    // through the sliding doors, straight up to reception, where the walk stops
    { t: B.lobby - 0.2, pos: P(0.1, EYE, -2.6), look: P(0, 1.5, PLAN.desk.z), fov },
    { t: B.lobby, pos: RECEPTION.cam, look: RECEPTION.look, fov },
    { t: 2.6, pos: P(-0.9, EYE, -5.3), look: P(-5, 1.6, -8.5), fov },
    // turn left, past the lounge, into the gallery wing
    { t: 3.1, pos: P(-9, EYE, -5), look: P(-30, 1.8, g.axisZ), fov },
    { t: 3.5, pos: P(-28, EYE, g.axisZ), look: P(-60, 2.6, g.axisZ), fov },
    { t: PSTART, pos: P(-38, EYE, g.axisZ), look: P(-70, 2.8, g.axisZ), fov },
  ];
  paintings.forEach((_, i) => {
    const { x, side } = paintingSpot(i);
    const wz = paintingWallZ(side);
    const a = PSTART + i * PSTEP;
    const read = { pos: P(x - 0.9, EYE, wz - side * 4.8), look: P(x - 1.7, PAINT.y - 0.1, wz), fov };
    keys.push({ t: a + 0.35, pos: P(x + 4, EYE, g.axisZ), look: P(x - 10, 2.6, g.axisZ), fov });
    keys.push({ t: a + 0.65, ...read });
    keys.push({ t: a + 1.1, ...read });
    keys.push({ t: a + 1.4, pos: P(x - 3, EYE, g.axisZ), look: P(x - 16, 2.6, g.axisZ), fov });
  });
  // the last painting read: turn round and walk back the length of the gallery
  const last = paintingSpot(paintings.length - 1).x;
  const lz = LIFT.z;
  const carX = LIFT.carX0 + 0.08 + LIFT.carD / 2;
  const upEye = LIFT.upY + EYE;
  const hand = PASSAGE.len - (PASSAGE.camZ - PASSAGE.doorZ); // how far into the passage the hand-off is
  keys.push(
    { t: PAINTINGS_DONE + 0.25, pos: P(last - 2.5, EYE, g.axisZ + 0.4), look: P(last - 3, 2.2, g.axisZ + 10), fov },
    { t: GALLERY_END, pos: P(last - 2, EYE, g.axisZ + 1.2), look: P(last + 8, 1.9, g.axisZ + 4), fov },
    { t: GALLERY_END + 0.35, pos: P(last + 2, EYE, g.axisZ), look: P(last + 20, 2.2, g.axisZ), fov },
    { t: GALLERY_END + 1.2, pos: P(-30, EYE, g.axisZ + 0.6), look: P(-8, 1.8, -5), fov },
    // across the lobby, past the lounge and reception, to the lift on the right
    { t: B.liftOpen - 0.4, pos: P(2, EYE, -4.4), look: P(LIFT.wallX, 1.65, lz), fov },
    { t: B.liftOpen, pos: P(11, EYE, lz + 0.3), look: P(LIFT.wallX + 4, 1.6, lz), fov },
    // in, and turn round to face the doors
    { t: B.liftIn, pos: P(carX, EYE, lz), look: P(carX + 5, 1.6, lz), fov },
    { t: B.liftIn + 0.2, pos: P(carX, EYE, lz), look: P(carX + 0.2, 1.6, lz + 5), fov },
    { t: B.liftClose, pos: P(carX, EYE, lz), look: P(carX - 5, 1.6, lz), fov },
    // the ride (the car follows the camera)
    { t: B.rideStart, pos: P(carX, EYE, lz), look: P(carX - 5, 1.6, lz), fov },
    { t: B.rideEnd, pos: P(carX, upEye, lz), look: P(carX - 5, upEye - 0.1, lz), fov },
    { t: B.liftArrive, pos: P(carX, upEye, lz), look: P(carX - 5, upEye - 0.1, lz), fov },
    // out into the corridor of rooms, down to the server room door at the end
    { t: B.corridor, pos: P(LIFT.wallX - 3, upEye, lz), look: P(CORRIDOR.x0, upEye - 0.1, lz), fov },
    { t: SERVER_START - 0.5, pos: P(CORRIDOR.x0 + 4, upEye, lz), look: P(CORRIDOR.x0 - 11, upEye - 0.05, lz), fov },
    { t: SERVER_START, pos: P(CORRIDOR.x0 - hand, upEye, lz), look: P(CORRIDOR.x0 - hand - 15, upEye - 0.05, lz), fov },
  );
  siteCache = { key, keys };
  return keys;
}
