import { BOARD_ROWS, BOARD_UNITS, KEYS, KEY_BY_VK, type KeySpec } from "./keyboard";
import { PET_PARAMS, resolveEar, type ShapeParams } from "./petParams";
import type { AnchorFrame, AnchorName, Layer } from "./decorations/types";

/** Everything below the Skin block is measured off KuroCat's own 2D renderer:
 *  its 420x440 stage numbers, its spine slices, its peripheral colour table. */
export interface Skin {
  furColor: string;
  eyeColor: string;
  pupilColor: string;
  whiskerColor: string;
  accentColor: string;
}

export const BLACK_CAT: Skin = {
  furColor: "#141314",
  eyeColor: "#d4f044",
  pupilColor: "#0e0e10",
  whiskerColor: "rgba(205, 208, 214, 0.54)",
  accentColor: "#d2f244"
};

const KB_SHELL = "#24262c";
const KB_SHELL_EDGE = "#363840";
const KB_PLATE = "#d4d6d1";
const KB_SHADOW = "#191a1e";
const CAP_TOP = "#f8f8f5";
const CAP_SIDE = "#d0d2cc";
const CAP_TOP_MOD = "#efefeb";
const CAP_SIDE_MOD = "#c7c9c3";
const CAP_TOP_ORANGE = "#f4a524";
const CAP_SIDE_ORANGE = "#c27a10";
const CAP_INK = "#2c2f36";
const CAP_INK_DOWN = "#111214";
const ACCENT_SIDE = "#8cb014";
const BUBBLE_SIDE = "#c8cac6";
const BUBBLE_FACE = "#ffffff";
const BUBBLE_EDGE = "rgba(38,40,46,0.42)";
const BUBBLE_INK = "#1e2025";
const BUBBLE_SPACE = "#222429";
const BADGE_SIDE = "#22242a";
const BADGE_EDGE = "rgba(20,22,28,0.45)";
const MOUSE_BASE = "#c8cac4";
const MOUSE_PLATE = "#fafaf7";
const MOUSE_SEAM = "rgba(42,45,52,0.56)";
const MOUSE_OUTLINE = "#2b2d34";
const WHEEL_HOUSING = "#2d2f36";
const WHEEL_FACE = "#6b6f78";
const BTN_LEFT = "#d4f044";
const BTN_RIGHT = "#ff7b3b";
const BTN_MIDDLE = "#92ba12";
/** The only thing that separates a #141314 leg from a #141314 chest. */
const LEG_INK = "rgba(210,212,216,0.64)";
const LEG_OUT = "rgba(210,212,216,0.25)";

const DESIGN_W = 420;
const DESIGN_H = 440;

/** KuroCat's seated cat is one spline, not a head balanced on a torso: a spine
 *  from ear tips (t=0) to desk (t=1) with a half-width measured at each slice. */
const CAT = { cx: 196, topY: 82, height: 226 };
/** 颅顶墨面相对 head 原点的偏移，实测值：静息时头盖墨面落在 design y 106（headY 138.4），
 *  即 -32。比 head 命中椭圆的上缘 (-52) 低 20px —— 那个椭圆是宽松的点击区，不是轮廓。耳尖在 y 89。 */
const CROWN_Y = -32;
/** 脸部视差的两档：耳朵落在颅骨上、跟在转头后面只走 0.18，脸群走 0.72（catEngine.ts:7554）。
 *  锚点帧与 drawHeadEars/drawFace 共用这两个常量，装饰的落点才不会和它挂的部件各自漂移。 */
const PARALLAX_EAR = 0.18;
const PARALLAX_FACE = 0.72;
/** 脊柱上的锚点带位：0.40 是 KUROCAT_SLICE_HW 里颅交接给躯干的颈带边界；0.55 取肩背段
 *  （BODY_SLICES 0.47→54、0.57→62 之间）。等真正有 neck/back 的装饰时再按墨迹复核。 */
const NECK_T = 0.4;
const BACK_T = 0.55;
/** KuroCat's own contour bands, spine parameter first: the head ends at 0.33, 0.40 is the neck
 *  where the skull hands over to the torso, and everything past 0.45 gets the belly swell. Our
 *  slices (below) were measured on the same spine, so each one looks up the band it falls in. */
const KUROCAT_SLICE_HW: number[] = [0.12, 0.14, 0.24, 0.33, 0.4, 0.45, 1.01];
const BODY_SLICES: { t: number; hw: number }[] = [
  { t: 0.12, hw: 49 },
  { t: 0.21, hw: 56 },
  { t: 0.3, hw: 60 },
  { t: 0.38, hw: 52 },
  { t: 0.47, hw: 54 },
  { t: 0.57, hw: 62 },
  { t: 0.68, hw: 70 },
  { t: 0.79, hw: 73 },
  { t: 0.9, hw: 69 },
  { t: 0.97, hw: 58 },
  { t: 1.0, hw: 46 }
];

/** KuroCat's contour ladder (catEngine.ts:10817): the head, the neck and the belly are three
 *  separate widths, so widening the skull cannot fatten the torso. `t <= 0.40` is the neck and
 *  blends the two knobs instead of switching, which is what keeps a wide head from reading as a
 *  shelf sitting on a narrow body. `belly` is the drowsy swell, applied below the midriff only. */
function contourMult(t: number, s: ShapeParams, belly: number): number {
  const head = t <= KUROCAT_SLICE_HW[3];
  if (head) return s.headWidth * (1 + s.jawSquareness * (t <= KUROCAT_SLICE_HW[1] ? 0.08 : t <= KUROCAT_SLICE_HW[2] ? 0.1 : 0.11));
  if (t <= KUROCAT_SLICE_HW[4]) return (s.headWidth * 0.48 + s.bodyChubbiness * 0.52) * (1 + s.jawSquareness * 0.08) * s.neckWidth;
  return s.bodyChubbiness * (t > KUROCAT_SLICE_HW[5] ? belly : 1);
}

/** One arc over a whole ear edge: two controls `k` and `k+0.375` of the way from the root to the
 *  apex, both pushed `ratio` edge-lengths off the chord on the side away from the ear's own centroid
 *  -- so the peak deviation is `ratio * bow` wherever `k` puts it, and the two ears mirror without
 *  anyone carrying the sign. KuroCat's own default ear (catEngine.ts:11241) measures 0.164 of the
 *  edge off the outer edge and 0.116 off the inner, but with its controls at 0.59/0.97, which throws
 *  the bulge against the apex; `k` is left to the eye. bow = 0 degenerates to the straight triangle. */
function earArc(a: Point, b: Point, k: number, ratio: number, bow: number, centroid: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy, ny = dx;
  if (((a.x + b.x) / 2 - centroid.x) * nx + ((a.y + b.y) / 2 - centroid.y) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const s = ((ratio * len * bow) / 0.75) / Math.hypot(nx, ny);
  const at = (f: number) => ({ x: a.x + dx * f + nx * s, y: a.y + dy * f + ny * s });
  return { c1: at(k), c2: at(k + 0.375) };
}

/** de Casteljau: the part of a cubic from `a` up to parameter `t`, and the direction it leaves the
 *  cut. The apex rounding is built on that direction, which is what keeps it one sweep. */
function cutCubic(a: Point, c1: Point, c2: Point, b: Point, t: number) {
  const lp = (p: Point, q: Point): Point => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const q0 = lp(a, c1), q1 = lp(c1, c2), q2 = lp(c2, b);
  const r0 = lp(q0, q1), r1 = lp(q1, q2);
  const end = lp(r0, r1);
  return { end, c1: q0, c2: r0, tan: { x: end.x - r0.x, y: end.y - r0.y } };
}

function lineIsect(p: Point, d: Point, q: Point, e: Point): Point {
  const cr = d.x * e.y - d.y * e.x;
  if (Math.abs(cr) < 1e-6) return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / cr;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}

const KB = { cx: 200, cy: 352, w: 248, h: 74 };
/** The board facing the cat: the mouse sits screen-left of the board and that side's
 *  paw rests on it, so the other paw keeps typing. `viewer` rotates the whole set
 *  180° about the board centre, which mirrors the seat, the plates and the paw.
 *  The seat sits near the board's mid-height; the further it moves off KB.cy, the
 *  more the two facings land on different rows because the mirror is about that line. */
const MOUSE = { x: 44, y: 345, rx: 18.5, ry: 23 };
/** The near row is the board's widest (the trapezoid in `drawKeyboard`), so this is the most the
 *  board reaches either way from its own centre. */
const KB_HALF = (KB.w * (0.995 + 0.04)) / 2;
/** The seat's authored distance off the board centre, and how far the mouse's outer edge therefore
 *  overhangs the board. Both are facing-independent: `viewer` mirrors the set about the board. */
const SEAT_OFF = KB.cx - MOUSE.x;
const MOUSE_OVERHANG = SEAT_OFF + MOUSE.rx;
export type Facing = "cat" | "viewer";
/** KuroCat's own two bases (catEngine.ts:5042): `screen` rides the screen centre so a pet parked
 *  in a corner does not stare at the opposite corner forever, `window` is the plain straight line
 *  from the eyes to the cursor. */
export type GazeMode = "screen" | "window";

const SLEEP_AFTER_MS = 28_000;
const FREEZE_AFTER_MS = 600_000;
const KEY_DECAY_PER_S = 5;
const MOUSE_HOLD_MS = 2_200;
/** KuroCat treats the hand as busy with the pointer for a third of a second after it stops. */
const MOUSE_BUSY_MS = 320;
/** KuroCat's paw branch windows (catEngine.ts:5693-5703): the released paw lingers on the cap
 *  until its poke clock passes 0.13s, then follows the pointer if it moved within 450ms (left
 *  paw only), or returns to the curled typing rest if a key was struck within 650ms; the curled
 *  rest expires to idle 680ms after the last keystroke. */
const MOUSE_RECENT_MS = 450;
const KEY_RECENT_MS = 650;
const CURL_IDLE_MS = 680;

type PawMode = "idle" | "curled" | "poke" | "mouse";

interface Paw {
  side: "L" | "R";
  x: number;
  y: number;
  tx: number;
  ty: number;
  mode: PawMode;
  dip: number;
  key: KeySpec | null;
  /** KuroCat's poke clock (catEngine.ts:5687-5693): capped at 0.10s while the key is held,
   *  free-running after the lift; the post-poke branch fires once it passes 0.13. */
  pokeTime: number;
  /** KuroCat's idle blend weight (catEngine.ts:5830-5847): a resting paw is drawn as the
   *  seated leg silhouette lines, not as an arm, so this cross-fades the two renderers. */
  idleWeight: number;
}

/** kurocat's CatHitZone: the body regions the pointer can grab, pet or poke. */
export type CatZone = "nose" | "chin" | "head" | "body" | "tail";

/** Keycap-shaped bubble that floats up from the board showing what was typed. */
interface Bubble {
  label: string;
  isSpace: boolean;
  x: number;
  tx: number;
  y: number;
  ty: number;
  rot: number;
  at: number;
  life: number;
}

interface Badge {
  label: string;
  color: string;
  x: number;
  y: number;
  at: number;
  life: number;
}

class Spring {
  x = 0;
  v = 0;
  constructor(private stiffness = 180, private damping = 20) {}
  tune(stiffness: number, damping: number) {
    this.stiffness = stiffness;
    this.damping = damping;
  }
  kick(v: number) {
    this.v += v;
  }
  step(dt: number, target = 0) {
    let rest = dt;
    const maxStep = 1 / 240;
    while (rest > 0) {
      const h = Math.min(maxStep, rest);
      this.v += (-this.stiffness * (this.x - target) - this.damping * this.v) * h;
      this.x += this.v * h;
      rest -= h;
    }
    return this.x;
  }
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** KuroCat's local helper at catEngine.ts:4867, used only by the gaze halo blend. */
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / Math.max(1e-3, b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

interface Point {
  x: number;
  y: number;
}

export interface FrameInfo {
  tier: "action" | "ambient" | "idle" | "sleep";
  frozen: boolean;
}

export class PetEngine {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private renderScale = 1;

  private skin: Skin = BLACK_CAT;
  private paused = false;
  private lastInputAt = 0;
  private now = 0;

  private keyAnims = new Map<string, { pressed: boolean; amount: number }>();
  private heldByKey = new Map<number, string>();
  private keyTimes: number[] = [];
  private energy = 0;
  private annoyance = 0;
  private spacePaws = 0;

  private paws: Record<"L" | "R", Paw>;
  private bodyBob = new Spring(140, 16);
  private squash = new Spring(220, 19);
  private headTilt = new Spring(90, 13);
  /** KuroCat's spine-shear lean (catEngine.ts:2251: 1.9 Hz, damping ratio 0.72), converted to
   *  rad/s units for our integrator, which already substeps at 240 Hz. The slight underdamping
   *  is the weighty follow-through his comment calls out. */
  private leanSpring = new Spring(142.5, 17.2);
  /** KuroCat's gaze pair (catEngine.ts:2246-2247): 9.5 Hz near-critically damped -- his "liquid
   *  follow". Output is clamped to ±1.05 like his eyeLookX/Y (catEngine.ts:5360). */
  private eyeXSpring = new Spring(3563, 114.6);
  private eyeYSpring = new Spring(3563, 114.6);
  /** KuroCat's 2.5D face turn (catEngine.ts:2250: 2.9 Hz, ratio 0.74) -- "follows a beat behind"
   *  the eyes; consumed as a face-group x-shift in design pixels (catEngine.ts:1392). */
  private faceTurnSpring = new Spring(332, 27);
  /** KuroCat's ear spring: 5.2Hz at damping 0.36, so the ears bounce past level
   *  when the mood flips instead of sliding to it. */
  private earPerk = new Spring(1067, 23.5);
  private earFlick: Record<"L" | "R", number> = { L: 0, R: 0 };
  private groove = 0;

  private sleepAmount = 0;
  private wakeStartle = 0;
  private blinkPhase = 0;
  private nextBlinkAt = 2_000;
  private nextFidgetAt = 12_000;

  private mouseOffset = { x: 0, y: 0, tx: 0, ty: 0 };
  private mousePress: Record<string, number> = { left: 0, right: 0, middle: 0, x1: 0 };
  private lastMouseMoveAt = -1e9;
  private pointerSamples: { x: number; y: number; t: number }[] = [];
  private curiosity = 0;
  private cursorNX = 0.5;
  private cursorNY = 0.5;
  /** Cursor over the pet window, starting exactly on the eye reference so a pet that has never
   *  seen a pointer is not permanently cross-eyed at its own frame edge. */
  private cursorRelX = CAT.cx / DESIGN_W;
  private cursorRelY = (CAT.topY + 0.24 * CAT.height) / DESIGN_H;
  private eyeGazeMode: GazeMode = "screen";
  private eyeLookX = 0;
  private eyeLookY = 0;
  private faceTurnX = 0;
  private spineLean = 0;
  private breath = 0;
  private tailPhase = 0;
  private tailFlick = 0;
  private wheelAngle = 0;
  private scrollFlash = 0;
  private kbBounce = 0;
  private kbTilt = 0;
  private kbFacing: Facing = "cat";
  private mouseHeld: Record<string, boolean> = { left: false, right: false, middle: false };
  private bubbles: Bubble[] = [];
  private badges: Badge[] = [];
  private bubbleSeq = 1;

  private headX = CAT.cx;
  private headY = CAT.topY + PET_PARAMS.shape.headT * CAT.height;
  private headAngle = 0;

  /** Dev-only layer switches so a preview page can show one part of the scene. */
  show = { cat: true, desk: true };
  /** Dev-only: alpha of the body fill, which is also the skull; the preview page's
   *  透视头部 toggle lowers it to expose the ear roots. Ships at 1 — a no-op —
   *  because real window opacity lives in the canvas CSS, not in scene alpha. */
  bodyAlpha = 1;

  /** Panel switches. Both effects are spawn-time, so turning one off only stops
   *  new ones; what is already on screen ages out on its own. */
  keyBubbles = true;
  clickBubbles = true;

  /** Layer hook the shell fills in. It is called at the five seams of the cat's own draw order with
   *  the ctx still in design coordinates, which is what `anchorFrame` resolves against -- so a
   *  decoration paints exactly where its `Layer` says without the engine knowing what a duck is. */
  onLayer?: (layer: Layer, ctx: CanvasRenderingContext2D) => void;

  constructor(canvas: HTMLCanvasElement, skin: Skin = BLACK_CAT) {
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) throw new Error("2d context unavailable");
    this.ctx = ctx;
    this.skin = skin;
    this.paws = { L: this.makePaw("L"), R: this.makePaw("R") };
  }

  private makePaw(side: "L" | "R"): Paw {
    // Paws spawn folded in front of the belly (KuroCat's idle rest), not on the keycaps.
    const b = this.spinePoint(1);
    const x = b.x + (side === "L" ? -19 : 19);
    return {
      side,
      x,
      y: b.y,
      tx: x,
      ty: b.y,
      mode: "idle",
      dip: 0,
      key: null,
      pokeTime: 0,
      idleWeight: 1
    };
  }

  setSkin(skin: Skin) {
    this.skin = skin;
  }

  /** The board's rest angle is a setting (0 = flat on the desk), not a constant. */
  setKbTilt(deg: number) {
    this.kbTilt = (deg * Math.PI) / 180;
  }

  /** Rotates the whole desk set about the board centre. The seat, the plates and the
   *  mousing paw follow; the gaze and lean deliberately never do (the 2026-12-09 model). */
  setKbFacing(facing: Facing) {
    if (facing === this.kbFacing) return;
    this.kbFacing = facing;
    // Drop any paw parked on the old seat so the frame loop re-assigns it to the new side.
    if (this.paws.L.mode === "mouse") this.paws.L.mode = "idle";
    if (this.paws.R.mode === "mouse") this.paws.R.mode = "idle";
  }

  /** KuroCat normalises anything unexpected to `screen` (catEngine.ts:2520). */
  setGazeMode(mode: GazeMode) {
    this.eyeGazeMode = mode === "window" ? "window" : "screen";
  }

  /** Board centre, placed by rule rather than by hand: the cat sits at the middle of the *whole* desk
   *  set (board span union mouse span), not the middle of the board. Centring it on the board leaves
   *  the union lopsided toward the seat, which is what stretches the reaching arm. The mouse overhangs
   *  the board by `MOUSE_OVERHANG - KB_HALF`, so the union centre sits half of that off the board
   *  centre -- and the board has to give way by the same amount on the seat's far side.
   *  The cat never moves, so the shell's static `CAT_E` silhouette stays exact, in both facings. */
  private get kbCx(): number {
    const give = (MOUSE_OVERHANG - KB_HALF) / 2;
    return CAT.cx + (this.kbFacing === "cat" ? give : -give);
  }

  /** Mouse plate centre: `viewer` is the `cat` seat rotated 180° about the board centre. */
  private mouseSeat(): { x: number; y: number } {
    const kb = this.kbCx;
    return this.kbFacing === "cat"
      ? { x: kb - SEAT_OFF, y: MOUSE.y }
      : { x: kb + SEAT_OFF, y: 2 * KB.cy - MOUSE.y };
  }

  /** The paw that rests on the pointer, always the side the seat sits on. */
  private get mousePaw(): "L" | "R" {
    return this.kbFacing === "cat" ? "L" : "R";
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      this.heldByKey.clear();
      this.keyAnims.clear();
      this.bubbles.length = 0;
      this.badges.length = 0;
      for (const b of Object.keys(this.mouseHeld)) this.mouseHeld[b] = false;
    }
  }

  resize(cssW: number, cssH: number, dprRaw: number, renderScale = 1) {
    this.renderScale = renderScale;
    // KuroCat caps the backing-store dpr (catEngine.ts:2519: macOS 1.5, else 2) so a hi-dpi
    // monitor cannot inflate the canvas; we only ship Windows, so the cap is 2.
    this.dpr = Math.min(2, Math.max(dprRaw || 1, 1));
    const canvas = this.ctx.canvas;
    canvas.width = Math.max(1, Math.round(cssW * this.dpr));
    canvas.height = Math.max(1, Math.round(cssH * this.dpr));
  }

  /** KuroCat's desktop viewport (cat2dMath.ts:23): one uniform scale, never a stretch -- the
   *  stage fits the backing store and pins to the bottom-right, so an off-ratio window
   *  letterboxes on the top/left instead of deforming the cat. The `renderScale * dpr` cap is
   *  inert while the window keeps the 420:440 stage ratio, exactly as in kurocat. */
  getViewportTransform(): { scale: number; offsetX: number; offsetY: number } {
    const cw = this.ctx.canvas.width;
    const ch = this.ctx.canvas.height;
    const fit = Math.min(cw / DESIGN_W, ch / DESIGN_H);
    const scale = Math.min(fit, this.renderScale * this.dpr);
    return { scale, offsetX: cw - DESIGN_W * scale, offsetY: ch - DESIGN_H * scale };
  }

  /** Client px -> design space the kurocat way (catEngine.ts:1236), minus the peek inverse. */
  clientToLogical(clientX: number, clientY: number): Point {
    const rect = this.ctx.canvas.getBoundingClientRect();
    const cw = this.ctx.canvas.width;
    const ch = this.ctx.canvas.height;
    const x = (clientX - rect.left) * (cw / Math.max(1, rect.width));
    const y = (clientY - rect.top) * (ch / Math.max(1, rect.height));
    const vt = this.getViewportTransform();
    return { x: (x - vt.offsetX) / vt.scale, y: (y - vt.offsetY) / vt.scale };
  }

  /** Client px -> the window-normalised basis the gaze's local half reads directly
   *  (catEngine.ts:5034 works in this space). */
  clientToWindow(clientX: number, clientY: number): Point {
    const p = this.clientToLogical(clientX, clientY);
    return { x: p.x / DESIGN_W, y: p.y / DESIGN_H };
  }

  /** KuroCat's keycaps and tap hotspots never start a window drag (main.ts:5655-5695), so
   *  presses on the desk props must not grab the pet either. Returns the prop under a
   *  client point, or null where dragging the window is allowed. */
  hitPropAt(clientX: number, clientY: number): "keyboard" | "mouse" | null {
    const p = this.clientToLogical(clientX, clientY);
    const kdx = p.x - this.kbCx;
    const kdy = p.y - KB.cy;
    const c = Math.cos(this.kbTilt);
    const s = Math.sin(this.kbTilt);
    if (Math.abs(c * kdx + s * kdy) <= KB.w / 2 && Math.abs(-s * kdx + c * kdy) <= KB.h / 2) {
      return "keyboard";
    }
    const seat = this.mouseSeat();
    const mdx = p.x - (seat.x + this.mouseOffset.x);
    const mdy = p.y - (seat.y + this.mouseOffset.y);
    if ((mdx / MOUSE.rx) ** 2 + (mdy / MOUSE.ry) ** 2 <= 1) return "mouse";
    return null;
  }

  /** The keycap under a client point, or null on the shell border / between caps
   *  (kurocat main.ts:4769 hitTestClickableKey; caps in the gaps fall through to
   *  window drag exactly like his null hits do). Exact inverse of the drawKeyboard
   *  mapping: tilt and bounce out first, then mirrored row/units and the per-row
   *  depthScale, which only scales x so the row drops straight out of y. */
  hitKeyAt(clientX: number, clientY: number): KeySpec | null {
    const p = this.clientToLogical(clientX, clientY);
    const c = Math.cos(this.kbTilt);
    const s = Math.sin(this.kbTilt);
    const dx = p.x - this.kbCx;
    const dy = p.y - (KB.cy + this.kbBounce * 1.1);
    const lx = c * dx + s * dy;
    const ly = -s * dx + c * dy;
    const innerW = KB.w - 7 * 2;
    const innerH = KB.h - 6 * 2;
    const gap = 0.9;
    const rowTop = Math.floor((ly + innerH / 2) / (innerH / BOARD_ROWS));
    if (rowTop < 0 || rowTop >= BOARD_ROWS) return null;
    const depthScale = 0.94 + ((rowTop + 0.5) / BOARD_ROWS) * 0.09;
    const boardU = (lx / depthScale + innerW / 2 - gap * 0.5) / (innerW / BOARD_UNITS);
    const catFacing = this.kbFacing === "cat";
    for (const key of KEYS) {
      if ((catFacing ? BOARD_ROWS - key.row - 1 : key.row) !== rowTop) continue;
      const u0 = catFacing ? BOARD_UNITS - key.u - key.w : key.u;
      if (boardU >= u0 && boardU < u0 + key.w - gap / (innerW / BOARD_UNITS)) return key;
    }
    return null;
  }

  /** kurocat catEngine.ts:1412 hitTestCatZoneLogical with our live spine: the
   *  ellipses ride breath/lean through spinePoint and the head through
   *  headAngle/faceTurn, and the tail is the very bezier drawTail strokes.
   *  Order matters: nose before tail, chin after tail, then head, then body. */
  hitCatZoneAt(clientX: number, clientY: number): CatZone | null {
    const p = this.clientToLogical(clientX, clientY);
    const wShift = this.faceTurnX * 0.72;
    const cos = Math.cos(this.headAngle);
    const sin = Math.sin(this.headAngle);
    const rotHead = (lx: number, ly: number): Point => ({
      x: this.headX + lx * cos - ly * sin,
      y: this.headY + lx * sin + ly * cos
    });
    const inEllipse = (c: Point, rx: number, ry: number) => {
      const dx = (p.x - c.x) / rx;
      const dy = (p.y - c.y) / ry;
      return dx * dx + dy * dy <= 1;
    };
    if (inEllipse(rotHead(wShift, 11), 34, 28)) return "nose";
    const tail = this.tailCurve();
    const rad = 8;
    let prev = tail.start;
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const u = 1 - t;
      const pt = {
        x: u * u * u * tail.start.x + 3 * u * u * t * tail.c1.x + 3 * u * t * t * tail.c2.x + t * t * t * tail.end.x,
        y: u * u * u * tail.start.y + 3 * u * u * t * tail.c1.y + 3 * u * t * t * tail.c2.y + t * t * t * tail.end.y
      };
      const dx = pt.x - prev.x, dy = pt.y - prev.y;
      const lenSq = dx * dx + dy * dy;
      const proj = lenSq > 1e-4 ? Math.max(0, Math.min(1, ((p.x - prev.x) * dx + (p.y - prev.y) * dy) / lenSq)) : 0;
      if (Math.hypot(p.x - (prev.x + dx * proj), p.y - (prev.y + dy * proj)) <= rad) return "tail";
      prev = pt;
    }
    if (inEllipse(rotHead(wShift * 0.75, 41), 35, 19)) return "chin";
    if (inEllipse(rotHead(0, -14), 58, 38)) return "head";
    if (inEllipse(this.spinePoint(0.72), 68, 56)) return "body";
    return null;
  }

  /** The live frame a decoration mounts on, in design coordinates. The origin already carries that
   *  frame's own offset and its own face-parallax term, and the angle already carries the part's own
   *  rotation, so a `Mount` never re-derives head rotation or ear lean. */
  anchorFrame(name: AnchorName): AnchorFrame {
    switch (name) {
      case "crown":
        return this.headFrame(this.faceTurnX * PARALLAX_EAR, 0, CROWN_Y);
      case "face":
        return this.headFrame(this.faceTurnX * PARALLAX_FACE, 0, 0);
      case "ear.L":
      case "ear.R":
        return this.earFrame(name === "ear.L" ? -1 : 1);
      case "neck":
        return this.spineFrame(NECK_T);
      case "back":
        return this.spineFrame(BACK_T);
      case "desk":
        return { x: this.kbCx, y: KB.cy + this.kbBounce * 1.1, angle: this.kbTilt };
    }
  }

  /** A point in the head group -- `parallaxX` is the turn term already scaled to that group's tier --
   *  landed in design coordinates, with the group's rotation as the frame angle. */
  private headFrame(parallaxX: number, lx: number, ly: number, extra = 0): AnchorFrame {
    const c = Math.cos(this.headAngle);
    const s = Math.sin(this.headAngle);
    const x = parallaxX + lx;
    return {
      x: this.headX + x * c - ly * s,
      y: this.headY + x * s + ly * c,
      angle: this.headAngle + extra
    };
  }

  /** The ear's own hinge: the same mount and lean `drawEars` places its root with, so a piece hung
   *  here rides perk, flick and the airplane fold instead of re-deriving them. */
  private earFrame(side: -1 | 1): AnchorFrame {
    const p = resolveEar({
      annoyance: this.annoyance,
      energy: this.energy,
      sleep: this.sleepAmount,
      curiosity: this.curiosity
    });
    const flatten = Math.max(0, -this.earPerk.x);
    const flick = side === -1 ? this.earFlick.L : this.earFlick.R;
    const lean =
      p.lean - this.earPerk.x * p.perkLean + Math.sin(flick * Math.PI) * PET_PARAMS.motion.flickLean;
    return this.headFrame(
      this.faceTurnX * PARALLAX_EAR,
      side * (p.rootCx + flatten * p.spread),
      p.pivotY + flatten * p.drop,
      lean
    );
  }

  /** A point on the spine, standing upright against the body's own lean: local -y leaves the
   *  surface, so a piece authored standing up stays standing up while the cat hunches. */
  private spineFrame(t: number): AnchorFrame {
    const e = 0.02;
    const a = this.spinePoint(Math.max(0, t - e));
    const b = this.spinePoint(Math.min(1, t + e));
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      angle: Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2
    };
  }

  /** Keyboard unit/row -> board-local point, then into canvas space through the
   *  board's own tilt. `depthScale` is KuroCat's fake perspective: far rows are
   *  narrower, so the board reads as lying flat on the desk. `frac` picks a point
   *  across the cap, which is how the spacebar gets pressed near either end. */
  private keyLocal(key: KeySpec, frac = 0.5): Point {
    const padX = 7;
    const padY = 6;
    const innerW = KB.w - padX * 2;
    const innerH = KB.h - padY * 2;
    const uCol = key.u + key.w * frac;
    const rowPos = key.row + 0.5;
    const screenU = this.kbFacing === "cat" ? BOARD_UNITS - uCol : uCol;
    const screenRow = this.kbFacing === "cat" ? BOARD_ROWS - rowPos : rowPos;
    const depthScale = 0.94 + (screenRow / BOARD_ROWS) * 0.09;
    const x = (-innerW / 2 + (screenU / BOARD_UNITS) * innerW) * depthScale;
    const y = -innerH / 2 + (screenRow / BOARD_ROWS) * innerH;
    return { x, y };
  }

  private toCanvas(p: Point): Point {
    const c = Math.cos(this.kbTilt);
    const s = Math.sin(this.kbTilt);
    return {
      x: this.kbCx + p.x * c - p.y * s,
      y: KB.cy + this.kbBounce * 1.1 + p.x * s + p.y * c,
    };
  }

  private keyCenter(key: KeySpec, frac = 0.5): Point {
    return this.toCanvas(this.keyLocal(key, frac));
  }

  private markInput(t: number) {
    this.lastInputAt = t;
    if (this.sleepAmount > 0.45) this.wakeStartle = 1;
    this.sleepAmount = Math.max(0, this.sleepAmount - 0.2);
  }

  keyDown(vk: number, repeat: boolean, t: number, fromDirectClick = false) {
    if (this.paused) return;
    this.now = t;
    this.markInput(t);
    const key = KEY_BY_VK.get(vk);
    if (!key) return;
    this.keyTimes.push(t);
    if (!repeat) this.bodyBob.kick(2.2);
    this.squash.kick(1.4);
    this.tailFlick = Math.min(1, this.tailFlick + 0.5);

    this.heldByKey.set(vk, key.id);
    const anim = this.keyAnims.get(key.id) ?? { pressed: false, amount: 0 };
    anim.pressed = true;
    anim.amount = 1;
    this.keyAnims.set(key.id, anim);
    if (repeat) return;

    this.kbBounce = Math.min(1, this.kbBounce + 0.45);

    // KuroCat catEngine.ts:3640: a click ON a keycap is keyboard input, not mouse
    // use, so the pointer paw frees up and strikes the key instead.
    if (fromDirectClick) {
      this.mouseHeld.left = false;
      this.lastMouseMoveAt = -10000;
    }

    // Whichever paw is on the pointer stays there, so the other one takes the key.
    const mousing =
      this.mouseHeld.left || this.mouseHeld.right || t - this.lastMouseMoveAt < MOUSE_BUSY_MS;
    const isSpace = key.kind === "space";
    const freePaw: "L" | "R" = this.mousePaw === "L" ? "R" : "L";
    let side: "L" | "R";
    let frac = 0.5;
    if (isSpace) {
      side = mousing ? freePaw : this.spacePaws++ % 2 ? "R" : "L";
      frac = side === "L" ? 0.68 : 0.32;
    } else if (mousing) {
      side = freePaw;
    } else {
      side = this.keyCenter(key, frac).x < this.kbCx ? "L" : "R";
    }
    const center = this.keyCenter(key, frac);
    const paw = this.paws[side];
    paw.mode = "poke";
    paw.key = key;
    paw.tx = center.x;
    paw.ty = center.y;
    paw.dip = 1;

    if (key.bubble) this.spawnBubble(key.bubble, isSpace, center.x, t);
    if (Math.random() < 0.16) {
      if (Math.random() < 0.5) this.earFlick.L = 1;
      else this.earFlick.R = 1;
    }

    const burst = this.keyTimes.filter((k) => t - k < 180).length;
    if (burst >= 4) this.annoyance = Math.min(1, this.annoyance + 0.34);
  }

  keyUp(vk: number) {
    const id = this.heldByKey.get(vk);
    if (!id) return;
    this.heldByKey.delete(vk);
    const anim = this.keyAnims.get(id);
    if (anim && ![...this.heldByKey.values()].includes(id)) {
      anim.pressed = false;
    }
  }

  private isKeyHeld(id: string): boolean {
    for (const heldId of this.heldByKey.values()) if (heldId === id) return true;
    return false;
  }

  /** `nx/ny` is the cursor normalised over the whole virtual screen, `rx/ry` over the pet
   *  window only; kurocat keeps both because the two bases mean different things
   *  (catEngine.ts:5034-5059). */
  mouseMove(nx: number, ny: number, rx: number, ry: number, t: number) {
    if (this.paused) return;
    this.now = t;
    this.markInput(t);
    this.cursorNX = nx;
    this.cursorNY = ny;
    this.cursorRelX = rx;
    this.cursorRelY = ry;
    // KuroCat multiplies both axes by dir = -1 when the keyboard faces the cat
    // (catEngine.ts:3953): the desk is the user's desktop seen from behind, so the
    // plate drifts opposite the cursor on both axes.
    const dir = this.kbFacing === "cat" ? -1 : 1;
    this.mouseOffset.tx = (nx - 0.5) * 22 * dir;
    this.mouseOffset.ty = (ny - 0.5) * 9 * dir;
    this.lastMouseMoveAt = t;
    // KuroCat re-parks the pointer paw in its input handler (catEngine.ts:4045), not in the
    // frame loop: a paw resting in "curled" only leaves that mode when *every* key goes quiet,
    // so the other paw typing would otherwise pin it there while the pointer is in use.
    this.paws[this.mousePaw].mode = "mouse";
    this.pointerSamples.push({ x: nx, y: ny, t });
    while (this.pointerSamples.length > 6) this.pointerSamples.shift();
    const a = this.pointerSamples[0];
    const b = this.pointerSamples[this.pointerSamples.length - 1];
    const dt = Math.max(1, b.t - a.t);
    const speed = Math.hypot(b.x - a.x, b.y - a.y) / (dt / 1000);
    if (speed > 0.92) this.curiosity = Math.min(1, this.curiosity + PET_PARAMS.motion.curiosityGain);
  }

  mouseDown(button: string, t: number) {
    if (this.paused) return;
    this.now = t;
    this.markInput(t);
    this.mousePress[button] = 1;
    if (button in this.mouseHeld) this.mouseHeld[button] = true;
    this.tailFlick = Math.min(1, this.tailFlick + 0.4);
    this.spawnBadge(button, t);
    this.paws[this.mousePaw].mode = "mouse";
    this.lastMouseMoveAt = t;
  }

  mouseUp(button: string, t: number) {
    this.now = t;
    this.mousePress[button] = 0;
    if (button in this.mouseHeld) this.mouseHeld[button] = false;
  }

  mouseWheel(delta: number, t: number) {
    if (this.paused || delta === 0) return;
    this.now = t;
    this.markInput(t);
    this.wheelAngle += Math.sign(delta) * 0.48;
    this.scrollFlash = 1;
    this.lastMouseMoveAt = t;
    this.paws[this.mousePaw].mode = "mouse";
  }

  private spawnBadge(button: string, t: number) {
    if (!this.clickBubbles) return;
    const label = button === "left" ? "LMB" : button === "right" ? "RMB" : button === "middle" ? "MMB" : "";
    if (!label) return;
    const color =
      button === "left" ? this.skin.accentColor : button === "right" ? BTN_RIGHT : BTN_MIDDLE;
    // The plate that faces the board is the left button, so which screen side that
    // is depends on where the seat sits.
    const inner = this.kbFacing === "cat" ? 1 : -1;
    const sideShift = (button === "left" ? 10 : button === "right" ? -10 : 0) * inner;
    const seat = this.mouseSeat();
    if (this.badges.length >= 2) this.badges.shift();
    this.badges.push({
      label,
      color,
      x: clamp(seat.x + this.mouseOffset.x + sideShift, 24, DESIGN_W - 24),
      y: seat.y + this.mouseOffset.y - 30,
      at: t,
      life: 560,
    });
  }

  private spawnBubble(label: string, isSpace: boolean, keyX: number, t: number) {
    if (!this.keyBubbles) return;
    if (this.bubbles.length >= 6) this.bubbles.shift();
    const baseX = clamp(keyX * 0.45 + this.kbCx * 0.55, 125, DESIGN_W - 105);
    const staggerY = 258 + ((this.bubbleSeq % 3) - 1) * 10 + (Math.random() - 0.5) * 6;
    this.bubbles.push({
      label,
      isSpace,
      x: baseX,
      tx: baseX,
      y: 292,
      ty: staggerY,
      rot: ((Math.random() - 0.5) * 4.5 * Math.PI) / 180,
      at: t,
      life: 940,
    });
    this.bubbleSeq++;
    this.layoutBubbles();
  }

  /** Bubbles queue up along the desk instead of stacking on each other. */
  private layoutBubbles() {
    if (this.bubbles.length === 0) return;
    const gap = 3.5;
    const widths = this.bubbles.map((b) => (b.isSpace ? 40 : Math.max(25, b.label.length * 7.5 + 14)));
    const totalW = widths.reduce((a, b) => a + b, 0) + gap * (this.bubbles.length - 1);
    const anchor = this.kbCx + 12;
    let cursor = clamp(anchor - totalW * 0.5, 126, DESIGN_W - 82 - totalW);
    this.bubbles.forEach((b, i) => {
      b.tx = cursor + widths[i] * 0.5;
      cursor += widths[i] + gap;
    });
  }

  /** Live conditions decide how much frame budget the next tick deserves. */
  private tier(): FrameInfo["tier"] {
    if (this.sleepAmount > 0.98 && this.annoyance < 0.02) return "sleep";
    if (
      this.energy > 0.05 ||
      this.annoyance > 0.05 ||
      this.wakeStartle > 0.01 ||
      this.blinkPhase > 0 ||
      this.scrollFlash > 0.02 ||
      this.bubbles.length > 0 ||
      this.badges.length > 0 ||
      this.kbBounce > 0.01 ||
      Math.abs(this.bodyBob.v) + Math.abs(this.squash.v) > 4 ||
      this.keyAnims.size > 0 ||
      /* KuroCat promotes on motion itself (catEngine.ts:2849): a settling lean or head spring,
         or a paw still chasing its target, all earn full-rate frames until they stop moving. */
      Math.abs(this.leanSpring.v) > 0.04 ||
      Math.abs(this.headTilt.v) > 0.04 ||
      Math.hypot(this.paws.L.x - this.paws.L.tx, this.paws.L.y - this.paws.L.ty) > 1.5 ||
      Math.hypot(this.paws.R.x - this.paws.R.tx, this.paws.R.y - this.paws.R.ty) > 1.5
    ) {
      return "action";
    }
    if (this.now - this.lastMouseMoveAt < MOUSE_HOLD_MS || this.sleepAmount > 0.02) return "ambient";
    return "idle";
  }

  frame(now: number): FrameInfo {
    const idleFor = now - this.lastInputAt;
    if (idleFor > FREEZE_AFTER_MS && this.sleepAmount > 0.99) {
      return { tier: "sleep", frozen: true };
    }
    this.now = now;
    const dt = clamp((now - this.lastFrameAt) / 1000, 0, 0.05);
    this.lastFrameAt = now;
    this.update(dt, now);
    this.draw();
    return { tier: this.tier(), frozen: false };
  }

  private lastFrameAt = 0;

  private update(dt: number, now: number) {
    const m = PET_PARAMS.motion;
    this.keyTimes = this.keyTimes.filter((t) => now - t < 950);
    const targetEnergy = this.paused ? 0 : Math.min(1, this.keyTimes.length / 7);
    this.energy += (targetEnergy - this.energy) * follow(9, dt);
    this.annoyance = Math.max(0, this.annoyance - dt * 0.55);
    this.curiosity = Math.max(0, this.curiosity - dt * m.curiosityDecay);
    this.wakeStartle = Math.max(0, this.wakeStartle - dt * 2.4);
    this.scrollFlash = Math.max(0, this.scrollFlash - dt * 2.6);
    this.kbBounce = Math.max(0, this.kbBounce - dt * 15);
    this.tailFlick = Math.max(0, this.tailFlick - dt * 1.6);

    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      if (now - this.bubbles[i].at > this.bubbles[i].life) this.bubbles.splice(i, 1);
    }
    this.layoutBubbles();
    for (const b of this.bubbles) {
      const age = (now - b.at) / b.life;
      b.x += (b.tx - b.x) * follow(18, dt);
      b.y += (b.ty - age * 10 - b.y) * follow(16, dt);
    }
    for (let i = this.badges.length - 1; i >= 0; i--) {
      if (now - this.badges[i].at > this.badges[i].life) this.badges.splice(i, 1);
    }

    for (const [id, anim] of this.keyAnims) {
      if (!anim.pressed) {
        anim.amount -= dt * KEY_DECAY_PER_S;
        if (anim.amount <= 0) this.keyAnims.delete(id);
      }
    }

    const wantSleep = now - this.lastInputAt > SLEEP_AFTER_MS && !this.paused ? 1 : 0;
    this.sleepAmount += (wantSleep - this.sleepAmount) * follow(wantSleep > this.sleepAmount ? 1.5 : 6.5, dt);
    this.sleepAmount = clamp(this.sleepAmount, 0, 1);

    if (now > this.nextBlinkAt) {
      this.blinkPhase = 1;
      this.nextBlinkAt = now + 2_600 + Math.random() * 3_800 + this.sleepAmount * 6_000;
    }
    this.blinkPhase = Math.max(0, this.blinkPhase - dt / 0.13);

    if (!this.paused && now > this.nextFidgetAt && this.sleepAmount < 0.2) {
      this.headTilt.kick((Math.random() - 0.5) * m.fidget);
      this.nextFidgetAt = now + 9_000 + Math.random() * 8_000;
    }

    this.bodyBob.step(dt);
    this.squash.step(dt);
    this.headTilt.step(dt);

    this.earPerk.tune(m.perkStiffness, m.perkDamping);
    this.headTilt.tune(m.tiltStiffness, m.tiltDamping);
    const perkTarget =
      m.energy * this.energy * (1 - this.annoyance) +
      m.curiosity * this.curiosity -
      m.annoyance * this.annoyance -
      m.sleep * this.sleepAmount;
    this.earPerk.step(dt, perkTarget);
    this.earFlick.L = Math.max(0, this.earFlick.L - dt * m.flickDecay);
    this.earFlick.R = Math.max(0, this.earFlick.R - dt * m.flickDecay);

    this.groove += dt * (1.2 + this.energy * 7);
    this.tailPhase += dt * 0.9;
    this.breath = Math.sin(this.now / 900) * 1.6 * (1 - this.sleepAmount * 0.6);
    const mouseActive = now - this.lastMouseMoveAt < MOUSE_HOLD_MS && !this.paused;
    const mouseSeat = this.mouseSeat();
    // The reach is gated by the paw actually sitting on the plate, not by MOUSE_HOLD_MS:
    // that flag stays true for 2.2s after the last pointer move, which held the body leaned
    // while both paws were already back on the keys.
    const onPlate = mouseActive && this.paws[this.mousePaw].mode === "mouse";
    // The direction follows whichever screen side the mirrored plate sits on; kurocat can
    // hardcode one because only its keyboard flips (animeChibi2dRenderer.ts:524).
    const seatSign = mouseSeat.x < CAT.cx ? -1 : 1;
    const leanTarget =
      (this.cursorNX - 0.5) * m.leanCursor * (onPlate ? m.leanMouseCursorDamp : 1) +
      (onPlate ? seatSign * m.leanMouse : 0);
    this.spineLean = this.leanSpring.step(dt, leanTarget);

    this.mouseOffset.x += (this.mouseOffset.tx - this.mouseOffset.x) * follow(28, dt);
    this.mouseOffset.y += (this.mouseOffset.ty - this.mouseOffset.y) * follow(28, dt);

    // KuroCat runs two gaze bases and blends them by how close the cursor is to the pet
    // (catEngine.ts:5034-5059): the window basis is a straight line from the eye to the pointer,
    // the screen basis keeps a pet parked in a screen corner from rolling its eyes at the opposite
    // corner forever. Both read the raw cursor, not the mirrored plate. `cursorOverCat` is not
    // ported: our window is the 420x440 stage, so a pointer anywhere on the cat already lands
    // inside the near edge of the halo.
    const localDx = this.cursorRelX - CAT.cx / DESIGN_W;
    const localDy = this.cursorRelY - (CAT.topY + 0.24 * CAT.height) / DESIGN_H;
    const localGx = Math.tanh(localDx * m.gazeLocalGainX);
    const localGy = Math.tanh(localDy * m.gazeLocalGainY);
    let gx = localGx;
    let gy = localGy;
    if (this.eyeGazeMode === "screen") {
      const gazeDx = clamp((this.cursorNX - 0.5) * 2, -1, 1);
      const gazeDy = clamp((this.cursorNY - 0.5) * 2, -1, 1);
      const screenGx = Math.tanh(gazeDx * 1.15);
      const screenGy = Math.tanh(gazeDy * (gazeDy < 0 ? 0.85 : 1.05));
      const localBlend = 1 - smoothstep(m.gazeHaloNear, m.gazeHaloFar, Math.hypot(localDx, localDy));
      gx = screenGx * (1 - localBlend) + localGx * localBlend;
      gy = screenGy * (1 - localBlend) + localGy * localBlend;
    }
    this.eyeLookX = clamp(this.eyeXSpring.step(dt, gx), -1.05, 1.05);
    this.eyeLookY = clamp(this.eyeYSpring.step(dt, gy), -1.05, 1.05);
    this.faceTurnX = this.faceTurnSpring.step(dt, gx * 5.2 + this.spineLean * 8.0);
    for (const b of Object.keys(this.mousePress)) {
      this.mousePress[b] = Math.max(0, this.mousePress[b] - dt * 6);
    }

    const lastKeyAt = this.keyTimes.length ? this.keyTimes[this.keyTimes.length - 1] : -1e9;
    for (const paw of [this.paws.L, this.paws.R]) {
      // KuroCat's paw machine (catEngine.ts:5687-5724): a held key pins the paw to its cap;
      // after the lift the paw lingers on the key, then branches by which hand moved last;
      // the curled typing rest expires to idle; the pointer paw stays while the pointer does.
      const held = paw.key !== null && this.isKeyHeld(paw.key.id);
      if (held) {
        paw.mode = "poke";
        paw.pokeTime = Math.min(paw.pokeTime + dt, 0.1);
      } else if (paw.mode === "poke") {
        paw.pokeTime += dt;
        if (paw.pokeTime > 0.13) {
          // Only the mouse-side paw may follow the pointer after a release
          // (catEngine.ts:5694, where the pointer paw is hardcoded to L).
          if (
            paw.side === this.mousePaw &&
            (this.mouseHeld.left || this.mouseHeld.right || now - this.lastMouseMoveAt < MOUSE_RECENT_MS)
          ) {
            paw.mode = "mouse";
          } else if (now - lastKeyAt < KEY_RECENT_MS || this.heldByKey.size > 0) {
            paw.mode = "curled";
          } else {
            paw.mode = "idle";
          }
        }
      }
      if (paw.mode === "mouse" && !(this.mouseHeld.left || this.mouseHeld.right || mouseActive)) {
        paw.mode = "idle";
      }
      if (paw.mode === "curled" && now - lastKeyAt > CURL_IDLE_MS && this.heldByKey.size === 0) {
        paw.mode = "idle";
      }
      if (paw.mode === "idle" && paw.side === this.mousePaw && mouseActive) {
        paw.mode = "mouse";
      }

      if (paw.mode === "idle") {
        // KuroCat's idle rest: spine base, paws folded in front of the belly (catEngine.ts:3608).
        const b = this.spinePoint(1);
        paw.tx = b.x + (paw.side === "L" ? -19 : 19);
        paw.ty = b.y;
      } else if (paw.mode === "curled") {
        // KuroCat's curled typing rest (catEngine.ts:3611-3617): a touch higher on the spine,
        // hovering with a per-side alternating bob driven by typing energy.
        const b = this.spinePoint(0.84);
        paw.tx = b.x + (paw.side === "L" ? -24 : 24);
        paw.ty =
          b.y + Math.sin((now / 1000) * 12 + (paw.side === "L" ? 0 : Math.PI)) * (1.5 + this.energy * 2);
      } else if (paw.mode === "mouse") {
        // The paw sits just inside the plate on the board-facing side; the rigid
        // rotation turns that nudge with the seat.
        const toward = this.kbFacing === "cat" ? 1 : -1;
        paw.tx = mouseSeat.x + 3 * toward + this.mouseOffset.x * 0.75;
        paw.ty = mouseSeat.y - 2 * toward + this.mouseOffset.y * 0.5;
      }
      const rate = paw.mode === "poke" ? 42 : paw.mode === "mouse" ? 32 : paw.mode === "curled" ? 30 : 26;
      const k = follow(rate, dt);
      paw.x += (paw.tx - paw.x) * k;
      paw.y += (paw.ty - paw.y) * k;
      // KuroCat's rest blend (catEngine.ts:5826-5847): leaving rest zeroes the weight in one
      // frame so an extending arm is fully opaque instead of double-exposing with the seated
      // leg lines, and returning only starts once the paw is back within 14px of its rest spot.
      if (paw.mode !== "idle") {
        paw.idleWeight = 0;
      } else {
        const dist = Math.hypot(paw.tx - paw.x, paw.ty - paw.y);
        const wantIdle = paw.idleWeight > 0.25 || dist < 14 ? 1 : 0;
        paw.idleWeight += (wantIdle - paw.idleWeight) * follow(32, dt);
        if (paw.idleWeight > 0.992) paw.idleWeight = 1;
        else if (paw.idleWeight < 0.008) paw.idleWeight = 0;
      }
      paw.dip = Math.max(0, paw.dip - dt * 4.5);
    }

    const head = this.spinePoint(PET_PARAMS.shape.headT);
    this.headX = head.x;
    this.headY = head.y;
    this.headAngle = this.headTilt.x * m.tiltGain + this.spineLean * 0.085 - this.wakeStartle * 0.05;
  }

  /** t=0 ear tips, t=1 the desk. Everything above the neck shears sideways with
   *  the lean and sinks with sleep, which is what makes the loaf breathe. */
  private spinePoint(t: number): Point {
    const u = 1 - t;
    const shear = u * u * (3 - 2 * u);
    const lean = this.spineLean * 46 * shear + Math.sin(this.groove) * this.energy * 3.4 * shear;
    const hunch =
      (this.bodyBob.x * 3.2 + this.breath + this.squash.x * 6.5 + this.sleepAmount * 16.5) * shear;
    return { x: CAT.cx + lean, y: CAT.topY + t * CAT.height + hunch };
  }

  private draw() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
    const vt = this.getViewportTransform();
    ctx.setTransform(vt.scale, 0, 0, vt.scale, vt.offsetX, vt.offsetY);
    // Everything draws fully opaque; window-level transparency is a single CSS
    // opacity on the canvas (kurocat applyPetOpacity), so overlapping fills can
    // never stack seams and the ear layer flip cannot change brightness.
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (this.show.desk) {
      this.drawMouse(ctx);
      this.drawKeyboard(ctx);
    }
    this.emit("behind-cat");
    if (this.show.cat) {
      this.drawTail(ctx);
      this.drawCat(ctx);
      // KuroCat paints the seated leg lines inside drawPaw, i.e. after the body fill
      // (catEngine.ts:6270 → 6310); drawing them before it buried them under the torso.
      this.drawIdleLegs(ctx);
      this.drawArms(ctx);
    }
    this.emit("over-desk");
    if (this.show.desk) {
      this.drawKeyBubbles(ctx);
      this.drawMouseBadges(ctx);
    }
    if (this.show.cat && this.sleepAmount > 0.55) this.drawZzz(ctx);
    ctx.globalAlpha = 1;
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number) {
    const ctx = this.ctx;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  /** Far edge narrower than the near edge: the board lying flat on the desk. */
  private trapezoid(topHalfW: number, botHalfW: number, topY: number, botY: number, r: number) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(-topHalfW + r, topY);
    ctx.lineTo(topHalfW - r, topY);
    ctx.quadraticCurveTo(topHalfW, topY, topHalfW + 1, topY + r);
    ctx.lineTo(botHalfW, botY - r);
    ctx.quadraticCurveTo(botHalfW, botY, botHalfW - r, botY);
    ctx.lineTo(-botHalfW + r, botY);
    ctx.quadraticCurveTo(-botHalfW, botY, -botHalfW, botY - r);
    ctx.lineTo(-topHalfW - 1, topY + r);
    ctx.quadraticCurveTo(-topHalfW, topY, -topHalfW + r, topY);
    ctx.closePath();
  }

  private drawKeyboard(ctx: CanvasRenderingContext2D) {
    const padX = 7;
    const padY = 6;
    const innerW = KB.w - padX * 2;
    const innerH = KB.h - padY * 2;
    const halfH = KB.h / 2;
    const rowH = innerH / BOARD_ROWS;
    const unitW = innerW / BOARD_UNITS;
    const gap = 0.9;
    const widthScale = (y: number) => 0.995 + (0.08 * y) / KB.h;
    const topHalfW = (KB.w * widthScale(-halfH)) / 2;
    const botHalfW = KB_HALF;

    ctx.save();
    ctx.translate(this.kbCx, KB.cy + this.kbBounce * 1.1);
    ctx.rotate(this.kbTilt);

    ctx.fillStyle = KB_SHADOW;
    this.trapezoid(topHalfW, botHalfW, -halfH + 3.5, halfH + 5.5, 6.5);
    ctx.fill();

    ctx.fillStyle = KB_SHELL;
    this.trapezoid(topHalfW, botHalfW, -halfH, halfH, 6.5);
    ctx.fill();
    ctx.strokeStyle = KB_SHELL_EDGE;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.fillStyle = KB_PLATE;
    this.trapezoid(topHalfW - 5, botHalfW - 5, -halfH + 4, halfH - 4, 3.5);
    ctx.fill();

    for (const key of KEYS) {
      const anim = this.keyAnims.get(key.id);
      const press = anim ? anim.amount : 0;
      const rowTop = this.kbFacing === "cat" ? BOARD_ROWS - key.row - 1 : key.row;
      const uStart = this.kbFacing === "cat" ? BOARD_UNITS - key.u - key.w : key.u;
      const depthScale = 0.94 + ((rowTop + 0.5) / BOARD_ROWS) * 0.09;
      const x = (-innerW / 2 + uStart * unitW + gap * 0.5) * depthScale;
      const w = key.w * unitW - gap;
      const rowY = -innerH / 2 + rowTop * rowH + gap * 0.5;
      const y = rowY + press * 2.0;
      const h = rowH - gap - 0.8;

      const mod = key.kind !== "char";
      let top = mod ? CAP_TOP_MOD : CAP_TOP;
      let side = mod ? CAP_SIDE_MOD : CAP_SIDE;
      let ink = CAP_INK;
      if (press > 0.14) {
        top = this.skin.accentColor;
        side = ACCENT_SIDE;
        ink = CAP_INK_DOWN;
      } else if (key.orange) {
        top = CAP_TOP_ORANGE;
        side = CAP_SIDE_ORANGE;
        ink = "#ffffff";
      }

      // A sinking cap has to reveal the bare plate it left, or it reads as a slide.
      if (press > 0.01) {
        ctx.fillStyle = KB_PLATE;
        ctx.fillRect(x - 0.4, rowY - 0.4, w + 0.8, h + 3.8);
      }

      ctx.fillStyle = side;
      this.roundRect(x, y + 1.4, w, h, 1.8);
      ctx.fill();
      ctx.fillStyle = top;
      this.roundRect(x, y, w, h - 0.9, 1.8);
      ctx.fill();

      const legend = key.label;
      if (!legend) continue;
      const isWideWord = legend.length >= 3;
      // KuroCat's legend sizes, scaled down for our 15.6px unit vs its 16.8px one.
      const fontSize = isWideWord ? 5.2 : legend.length === 2 ? 5.9 : 7.2;
      ctx.save();
      ctx.translate(x + w * 0.5, y + (h - 0.9) * 0.5);
      if (this.kbFacing === "cat") ctx.rotate(Math.PI);
      ctx.font = `700 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(legend, 0, 0, w * 0.86);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawKeyBubbles(ctx: CanvasRenderingContext2D) {
    for (const b of this.bubbles) {
      const t = Math.min(1, (this.now - b.at) / b.life);
      let scale = 1;
      if (t < 0.11) {
        scale = 0.62 + Math.sin((t / 0.11) * Math.PI * 0.65) * 0.44;
      } else if (t > 0.76) {
        scale = 1 - ((t - 0.76) / 0.24) * 0.1;
      }
      const alpha = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.scale(scale, scale);

      ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
      const boxW = b.isSpace ? 40 : Math.max(24, ctx.measureText(b.label).width + 13);
      const boxH = 24;
      const bx = -boxW / 2;
      const by = -boxH / 2;

      ctx.fillStyle = BUBBLE_SIDE;
      this.roundRect(bx, by + 2.2, boxW, boxH, 5.5);
      ctx.fill();

      ctx.fillStyle = BUBBLE_FACE;
      ctx.strokeStyle = BUBBLE_EDGE;
      ctx.lineWidth = 1.05;
      this.roundRect(bx, by, boxW, boxH - 1.3, 5.5);
      ctx.fill();
      ctx.stroke();

      if (b.isSpace) {
        ctx.strokeStyle = BUBBLE_SPACE;
        ctx.lineWidth = 1.55;
        ctx.beginPath();
        ctx.moveTo(-9, -1);
        ctx.lineTo(-9, 2);
        ctx.lineTo(9, 2);
        ctx.lineTo(9, -1);
        ctx.stroke();
      } else {
        ctx.fillStyle = BUBBLE_INK;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(b.label, 0, -0.5);
      }
      ctx.restore();
    }
  }

  private drawMouseBadges(ctx: CanvasRenderingContext2D) {
    for (let i = 0; i < this.badges.length; i++) {
      const b = this.badges[i];
      const t = Math.min(1, (this.now - b.at) / b.life);
      let scale = 1;
      if (t < 0.14) {
        scale = 0.65 + Math.sin((t / 0.14) * Math.PI * 0.65) * 0.42;
      } else if (t > 0.72) {
        scale = 1 - ((t - 0.72) / 0.28) * 0.12;
      }
      const alpha = t < 0.68 ? 1 : Math.max(0, 1 - (t - 0.68) / 0.32);
      const liftY = t * 14 + (this.badges.length - 1 - i) * 18;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(b.x, b.y - liftY);
      ctx.scale(scale, scale);

      ctx.fillStyle = BADGE_SIDE;
      this.roundRect(-17, -7.9, 34, 19, 5);
      ctx.fill();
      ctx.fillStyle = b.color;
      ctx.strokeStyle = BADGE_EDGE;
      ctx.lineWidth = 1;
      this.roundRect(-17, -9.5, 34, 18, 5);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = b.label === "RMB" ? "#ffffff" : "#14161a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(b.label, 0, -0.3);
      ctx.restore();
    }
  }

  /** KuroCat's mouse: light shell, split front plates, recessed wheel. Drawn in the
   *  plate's own frame (palm up, buttons down, L on the board side) and spun together
   *  with the seat; kurocat never turns it (catEngine.ts:4087 #92). */
  private drawMouse(ctx: CanvasRenderingContext2D) {
    const seat = this.mouseSeat();
    const mx = seat.x + this.mouseOffset.x;
    const my = seat.y + this.mouseOffset.y;
    const rx = MOUSE.rx;
    const ry = MOUSE.ry;
    const dir = 1;
    const spin = this.kbFacing === "cat" ? 0 : Math.PI;
    const lPress = this.mousePress.left;
    const rPress = this.mousePress.right;
    const mPress = Math.max(this.mousePress.middle, this.scrollFlash);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(spin - 0.06);

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    // The shadow is a screen-space effect, so it stays below the plate when spun.
    ctx.shadowOffsetY = spin ? -3.5 : 3.5;
    ctx.fillStyle = MOUSE_BASE;
    ctx.beginPath();
    ctx.ellipse(0, 1.8, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const palm = ctx.createLinearGradient(0, -ry, 0, 2);
    palm.addColorStop(0, "#ecece7");
    palm.addColorStop(1, "#f4f4f0");
    ctx.fillStyle = palm;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, rx - 0.5, ry - 0.5, 0, 0, Math.PI * 2);
    ctx.clip();

    ctx.beginPath();
    ctx.moveTo(dir * 0, 0.5);
    ctx.quadraticCurveTo(dir * rx * 0.52, 0.4, dir * (rx + 2), -0.8);
    ctx.lineTo(dir * (rx + 2), ry + 2);
    ctx.lineTo(0, ry + 2);
    ctx.closePath();
    ctx.fillStyle = lPress > 0.08 ? BTN_LEFT : MOUSE_PLATE;
    ctx.fill();
    if (lPress > 0.08) {
      ctx.fillStyle = `rgba(18,22,28,${(0.18 * lPress).toFixed(3)})`;
      ctx.fillRect(0, -1, rx + 2, 3.8);
      ctx.fillRect(0, -1, 2.2, ry + 2);
    }

    ctx.beginPath();
    ctx.moveTo(-dir * (rx + 2), -0.8);
    ctx.quadraticCurveTo(-dir * rx * 0.52, 0.4, 0, 0.5);
    ctx.lineTo(0, ry + 2);
    ctx.lineTo(-dir * (rx + 2), ry + 2);
    ctx.closePath();
    ctx.fillStyle = rPress > 0.08 ? BTN_RIGHT : MOUSE_PLATE;
    ctx.fill();
    if (rPress > 0.08) {
      ctx.fillStyle = `rgba(18,22,28,${(0.18 * rPress).toFixed(3)})`;
      ctx.fillRect(-rx - 2, -1, rx + 2, 3.8);
      ctx.fillRect(-2.2, -1, 2.2, ry + 2);
    }

    ctx.strokeStyle = MOUSE_SEAM;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-rx - 2, -0.8);
    ctx.quadraticCurveTo(0, 1.8, rx + 2, -0.8);
    ctx.stroke();

    ctx.strokeStyle = "rgba(42,45,52,0.66)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, 0.6);
    ctx.lineTo(0, ry + 1);
    ctx.stroke();

    ctx.fillStyle = WHEEL_HOUSING;
    this.roundRect(-2.5, 4.2, 5.0, 9.4, 2.5);
    ctx.fill();
    ctx.fillStyle = mPress > 0.12 ? BTN_MIDDLE : WHEEL_FACE;
    this.roundRect(-1.7, 5.0 + this.mousePress.middle * 0.8, 3.4, 7.6, 1.7);
    ctx.fill();

    // Notches ride the wheel so a scroll is visible as rotation, not just a glow.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-1.7, 5.0, 3.4, 7.6);
    ctx.clip();
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 3; i++) {
      const ny = 5.0 + ((((this.wheelAngle * 3 + i * 2.5) % 7.6) + 7.6) % 7.6);
      ctx.beginPath();
      ctx.moveTo(-1.0, ny);
      ctx.lineTo(1.0, ny);
      ctx.stroke();
    }
    ctx.restore();

    ctx.font = '800 7.6px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // The plate can be spun; the legends stay upright the way the keycaps' do.
    const legend = (text: string, lx: number, press: number, ink: string) => {
      ctx.save();
      ctx.translate(lx, 14.0 + press * 0.9);
      ctx.rotate(-spin);
      ctx.fillStyle = ink;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    };
    legend("L", dir * 7.4, lPress, lPress > 0.12 ? CAP_INK_DOWN : "rgba(72,76,86,0.56)");
    legend("R", -dir * 7.4, rPress, rPress > 0.12 ? "#ffffff" : "rgba(72,76,86,0.56)");
    ctx.restore();

    ctx.strokeStyle = MOUSE_OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** The tail is drawn before the body, so its root disappears into the haunch
   *  and only the part past the silhouette shows. Resting pose is an S-hook that
   *  curls up and away from the desk; asleep it tucks down beside the hip. */
  /** The tail is one cubic; the drawing and the zone hit test both read it here
   *  so they can never disagree about where the tail actually is. */
  private tailCurve() {
    const hip = this.spinePoint(0.84);
    const sway = (1.4 + this.energy * 2.2) * (1 - this.sleepAmount * 0.85);
    const drift = Math.sin(this.tailPhase) * sway;
    const flick = Math.sin(this.tailFlick * Math.PI * 2) * 7.5 * this.tailFlick;
    const start = { x: hip.x + 56, y: hip.y - 2 + this.sleepAmount * 14 };
    let c1 = { x: start.x + 34, y: start.y + 4 + drift * 0.25 };
    let c2 = { x: start.x + 38, y: start.y - 34 + drift * 0.45 };
    let end = { x: start.x + 70, y: start.y - 35 + drift + flick };
    const s = this.sleepAmount;
    if (s > 0.01) {
      c1 = { x: lerp(c1.x, start.x + 42, s), y: lerp(c1.y, start.y + 14, s) };
      c2 = { x: lerp(c2.x, start.x + 54, s), y: lerp(c2.y, start.y + 28, s) };
      end = { x: lerp(end.x, start.x + 26, s), y: lerp(end.y, start.y + 26, s) };
    }
    return { start, c1, c2, end };
  }

  private drawTail(ctx: CanvasRenderingContext2D) {
    const { start, c1, c2, end } = this.tailCurve();
    ctx.save();
    ctx.strokeStyle = this.skin.furColor;
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, end.x, end.y);
    ctx.stroke();
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(lerp(end.x, c2.x, 0.55), lerp(end.y, c2.y, 0.55));
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.restore();
  }

  /** Head and torso are ONE path. The crown is a single quadratic whose endpoints are the first
     silhouette slice itself, so the dome is tangent to the head by construction; below it every
     measured point is a curve *control* and the outline passes through the midpoints between them,
     which is what lets the shoulders flow into the hips instead of ending in corners. */
  private traceBodyPath() {
    const ctx = this.ctx;
    const sh = PET_PARAMS.shape;
    const head = this.spinePoint(sh.headT);
    const cosA = Math.cos(this.headAngle);
    const sinA = Math.sin(this.headAngle);
    const left: Point[] = [];
    const right: Point[] = [];
    const bellySwell = 1 + this.sleepAmount * 0.085;

    for (const slice of BODY_SLICES) {
      const sp = this.spinePoint(slice.t);
      const hw = slice.hw * contourMult(slice.t, sh, bellySwell);
      if (slice.t <= sh.headT + 0.14) {
        const tiltW = slice.t <= sh.headT + 0.06 ? 1 : (sh.headT + 0.18 - slice.t) / 0.12;
        const ang = this.headAngle * tiltW;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const relY = sp.y - head.y;
        left.push({ x: head.x + (sp.x - hw - head.x) * c - relY * s, y: head.y + (sp.x - hw - head.x) * s + relY * c });
        right.push({ x: head.x + (sp.x + hw - head.x) * c - relY * s, y: head.y + (sp.x + hw - head.x) * s + relY * c });
      } else {
        left.push({ x: sp.x - hw, y: sp.y });
        right.push({ x: sp.x + hw, y: sp.y });
      }
    }

    const base = this.spinePoint(1.0);
    /* kurocat:10902-10916 - the crown's shoulders sit on the forehead slice itself, pulled in by
       `inset` and up by `lift`, so the dome is anchored to the head's own width instead of floating
       above it at a fixed ±hwTop/2. kurocat then closes the arc with an explicit lineTo down to the
       slice; here the shoulders stay ordinary chain points so that step is smoothed like everything
       else, because that step is exactly the hard joint on the crown-to-side transition. */
    const inset = 14 * (1 - sh.jawSquareness * 0.35);
    const lift = 6 * (1 - sh.jawSquareness * 0.3);
    const arch = -2 + sh.jawSquareness * 1.4;
    // catEngine.ts:10842 - a square jaw pushes the crown down as it widens the cheeks.
    const apexY = this.spinePoint(0.11).y - head.y - sh.crownLift - sh.jawSquareness * 1.5;
    const inHead = (lx: number, ly: number): Point => ({
      x: head.x + lx * cosA - ly * sinA,
      y: head.y + lx * sinA + ly * cosA
    });
    const on = (p: Point, lx: number, ly: number): Point => {
      const o = inHead(lx, ly);
      return { x: p.x + o.x - head.x, y: p.y + o.y - head.y };
    };

    const ring: Point[] = [
      on(left[0], inset, -lift),
      inHead(0, apexY + arch),
      on(right[0], -inset, -lift),
      ...right.slice(1),
      { x: base.x, y: base.y + 6 },
      ...left.slice(1).reverse()
    ];
    /* kurocat:10922/10935 - past 0.35 the first side chords trade their midpoint curve for a
       straighter chord, and his endpoint is anchored to the crown end of the chord on BOTH sides:
       the right loop walks the slices downward and takes `i <= 2`, the left loop walks the same
       pairs upward and takes `i <= 3`. Two of those three chord pairs reproduce here. Chord k=0
       (shoulder -> first slice) carries the ring[0] seam, whose joint is pinned to that chord's
       midpoint on both ends, so giving it k would break the mirror -- the one-sided kink this
       slot used to draw. The left half is traversed bottom-up, so its crown-anchored k is 1-k. */
    const boxy = sh.jawSquareness > 0.35 ? 0.5 + sh.jawSquareness * 0.36 : 0.5;
    const boxyAt = (i: number): number => {
      const k = i <= 12 ? i - 2 : 23 - i;
      if (sh.jawSquareness <= 0.35 || k < 1 || k > 2) return 0.5;
      return i <= 12 ? boxy : 1 - boxy;
    };
    ctx.beginPath();
    const tail = ring[ring.length - 1];
    ctx.moveTo((tail.x + ring[0].x) / 2, (tail.y + ring[0].y) / 2);
    for (let i = 0; i < ring.length; i++) {
      const next = ring[(i + 1) % ring.length];
      const f = boxyAt(i);
      ctx.quadraticCurveTo(ring[i].x, ring[i].y, ring[i].x + (next.x - ring[i].x) * f, ring[i].y + (next.y - ring[i].y) * f);
    }
    ctx.closePath();
  }

  private emit(layer: Layer) {
    this.onLayer?.(layer, this.ctx);
  }

  private drawCat(ctx: CanvasRenderingContext2D) {
    const base = this.spinePoint(1.0);

    // Grounded hind paws: they only read as two bumps past the hips.
    ctx.fillStyle = this.skin.furColor;
    for (const [fx, fy] of [
      [base.x - 42, base.y - 3],
      [base.x + 34, base.y - 1]
    ]) {
      ctx.beginPath();
      ctx.ellipse(fx, fy, 15.5, 11.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    this.emit("under-ears");
    // A perked ear has to disappear into the dome, so it goes under the body fill:
    // the skull then owns the silhouette and the ear's flat base chord can neither
    // throw a corner past the crown nor leave a half-transparent fringe. An ear
    // flattened into airplane position is the one case where it must break the
    // outline, so that side stays on top. The switch sits at perk 0, where the ear
    // base is comfortably inside the skull, so nothing pops as it crosses.
    const inFront = this.earPerk.x < 0;
    if (!inFront) this.drawHeadEars(ctx);

    ctx.fillStyle = this.skin.furColor;
    ctx.globalAlpha = this.bodyAlpha;
    this.traceBodyPath();
    ctx.fill();
    ctx.globalAlpha = 1;

    if (inFront) this.drawHeadEars(ctx);
    this.emit("over-ears");

    ctx.save();
    ctx.translate(this.headX, this.headY);
    ctx.rotate(this.headAngle);
    this.drawFace(ctx);
    ctx.restore();
    this.emit("over-face");
  }

  private drawHeadEars(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.translate(this.headX, this.headY);
    ctx.rotate(this.headAngle);
    // Ears sit on the skull, far behind the face plane: they trail the turn at his 0.18 rate
    // while the face group slides 0.72 (catEngine.ts:7554) -- the differential is the depth cue.
    ctx.translate(this.faceTurnX * PARALLAX_EAR, 0);
    this.drawEars(ctx);
    ctx.restore();
  }

  /** KuroCat's seated cat has no arms at rest, just four clean lines: an outer
   *  leg curve and an inner gap line per side, faded in lemon grey. Each side fades
   *  with its own paw's idle weight (catEngine.ts:10502-10504), so a paw that goes off
   *  to a key uncovers the body fill without leaving its silhouette line behind. */
  /** KuroCat's planted supporting arm (catEngine.ts:10502-10510): while the pointer paw sits on
   *  the plate, the other paw is drawn as a diagonal prop arm carrying its crease pair instead
   *  of the seated leg lines. */
  private plantedArm(paw: Paw): boolean {
    return (
      paw.side !== this.mousePaw &&
      paw.idleWeight > 0.05 &&
      this.paws[this.mousePaw].mode === "mouse"
    );
  }

  private drawIdleLegs(ctx: CanvasRenderingContext2D) {
    const top = this.spinePoint(0.66);
    const mid = this.spinePoint(0.84);
    const bot = this.spinePoint(1.0);
    // The outer line is the leg's edge against the body silhouette, so it stays at kurocat's
    // 41/35; the inset closes the pair by sliding the inner gap line out toward it (normalised
    // so the shipped 0.86 leaves 6.5/9.5 untouched).
    const close = PET_PARAMS.shape.armLineInset / 0.86;
    const innerTop = 41 - 34.5 * close;
    const innerBot = 35 - 25.5 * close;
    ctx.lineWidth = 1.4;
    for (const paw of [this.paws.L, this.paws.R]) {
      if (paw.idleWeight < 0.05 || this.plantedArm(paw)) continue;
      const sign = paw.side === "L" ? -1 : 1;
      ctx.save();
      ctx.globalAlpha = paw.idleWeight;
      const grad = ctx.createLinearGradient(top.x, top.y, bot.x, bot.y);
      grad.addColorStop(0, "rgba(210,212,216,0)");
      grad.addColorStop(0.18, LEG_INK);
      grad.addColorStop(0.92, LEG_INK);
      grad.addColorStop(1, LEG_OUT);
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(top.x + sign * 41, top.y);
      ctx.quadraticCurveTo(mid.x + sign * 41, mid.y, bot.x + sign * 35, bot.y - 1);
      ctx.moveTo(top.x + sign * innerTop, top.y + 10);
      ctx.lineTo(top.x + sign * innerBot, bot.y - 1);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** The ear is a rigid triangle hung on a mount inside the skull, which is how KuroCat draws it:
   *  the whole organ turns about its mount, so folding carries the outer root in and down with the
   *  apex out. Nothing here can bulge, fold back or dent: `height` is the triangle's height, its
   *  base chord is buried in the head, and `round` is how far each edge stops short of the apex.
   *  The numbers are not the global ones: they are the base blended with every pose's ear delta at
   *  the mood the cat is actually in, so an airplane ear can be a different shape and not merely a
   *  different angle. */
  private drawEars(ctx: CanvasRenderingContext2D) {
    const p = resolveEar({
      annoyance: this.annoyance,
      energy: this.energy,
      sleep: this.sleepAmount,
      curiosity: this.curiosity
    });
    const perk = this.earPerk.x;
    const flatten = Math.max(0, -perk);
    const drop = flatten * p.drop;
    const half = p.width / 2;
    const len = p.height * (1 - flatten * p.foldShort);
    for (const side of [-1, 1] as const) {
      const flick = side === -1 ? this.earFlick.L : this.earFlick.R;
      const lean = p.lean - perk * p.perkLean + Math.sin(flick * Math.PI) * PET_PARAMS.motion.flickLean;
      const cos = Math.cos(lean);
      const sin = Math.sin(lean);
      const mountX = side * (p.rootCx + flatten * p.spread);
      // Local ear space: +x is outward, the origin is the mount at the top of the skull. KuroCat
      // measures 11 down and 6 out per unit of negative perk, then rotates the ear by the perk.
      const place = (px: number, py: number): Point => ({
        x: mountX + side * (px * cos - py * sin),
        y: p.pivotY + drop + px * sin + py * cos
      });
      const out = place(half, p.rootOutY - p.pivotY);
      // The inner root sits higher and closer to the hinge than the outer one: a root
      // symmetric about the crown centre carves a deep V into the top of the head.
      const inn = place(-half * p.rootInRatio, p.rootInY - p.pivotY);
      const tip = place(0, -len);
      const oLen = Math.hypot(out.x - tip.x, out.y - tip.y) || 1;
      const iLen = Math.hypot(inn.x - tip.x, inn.y - tip.y) || 1;
      const r = Math.max(0, Math.min(p.round, Math.min(oLen, iLen) * 0.5));
      /* kurocat:11241 is two cubics over the full root-to-apex edges, mirrored by sideSign -- one
         arc per side, and `round` is not one of its knobs. Here the arc is cut back by `round` and
         the tip closed by a quadratic tangent to the two cut ends, so the apex inherits the arc's own
         slope. Landing a control back on the chord instead flattens the run-in and the rounding then
         bulges again, which is the second curve. bowUpper/bowLower = 1 give its measured bulge -- 16.4%
         of the edge length off the outer edge, 11.6% off the inner -- and bowPos says where along the
         edge that bulge sits; 0 on both degenerates to the straight triangle with its tip at `r`. */
      const centroid = { x: (out.x + tip.x + inn.x) / 3, y: (out.y + tip.y + inn.y) / 3 };
      const oa = earArc(out, tip, p.bowPos, 0.164, p.bowUpper, centroid);
      const ia = earArc(inn, tip, p.bowPos, 0.116, p.bowLower, centroid);
      const oc = cutCubic(out, oa.c1, oa.c2, tip, 1 - r / oLen);
      const ic = cutCubic(inn, ia.c1, ia.c2, tip, 1 - r / iLen);
      const cap = lineIsect(oc.end, oc.tan, ic.end, ic.tan);
      ctx.fillStyle = this.skin.furColor;
      ctx.beginPath();
      ctx.moveTo(out.x, out.y);
      ctx.bezierCurveTo(oc.c1.x, oc.c1.y, oc.c2.x, oc.c2.y, oc.end.x, oc.end.y);
      ctx.quadraticCurveTo(cap.x, cap.y, ic.end.x, ic.end.y);
      ctx.bezierCurveTo(ic.c2.x, ic.c2.y, ic.c1.x, ic.c1.y, inn.x, inn.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  /** The whole face is two chartreuse eyes and three short whiskers per side.
   *  KuroCat's black cat has no nose and no mouth line while it rests. */
  private drawFace(ctx: CanvasRenderingContext2D) {
    const gazeX = this.eyeLookX;
    const gazeY = this.eyeLookY;
    const closedness = clamp(Math.max(this.sleepAmount, this.blinkPhase), 0, 1);
    const grumpy = clamp(this.annoyance, 0, 1);
    // KuroCat's 2.5D face turn: the whole face group slides toward the gaze (catEngine.ts:1392).
    ctx.save();
    ctx.translate(this.faceTurnX * PARALLAX_FACE, 0);

    for (const side of [-1, 1] as const) {
      const ex = side * 23;
      const ey = -1;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(side * 0.025);

      if (closedness > 0.85) {
        ctx.strokeStyle = this.skin.eyeColor;
        ctx.lineWidth = 2.9;
        ctx.beginPath();
        ctx.moveTo(-13.5, -0.5);
        ctx.quadraticCurveTo(0, 5.2, 13.5, -0.5);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const rx = 14.8 * (1 + this.curiosity * 0.06);
      const ry = 13.4 * (1 + this.curiosity * 0.09);
      const openRy = Math.max(1.2, ry * (1 - closedness));

      ctx.save();
      if (grumpy > 0.04) {
        const inner = -openRy + openRy * 0.9 * grumpy;
        const outer = -openRy + openRy * 0.56 * grumpy;
        ctx.beginPath();
        ctx.moveTo(-rx - 4, side < 0 ? outer : inner);
        ctx.lineTo(rx + 4, side < 0 ? inner : outer);
        ctx.lineTo(rx + 4, openRy + 4);
        ctx.lineTo(-rx - 4, openRy + 4);
        ctx.closePath();
        ctx.clip();
      }

      ctx.fillStyle = this.skin.eyeColor;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, openRy, 0, 0, Math.PI * 2);
      ctx.fill();

      if (openRy > 3.2) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, openRy, 0, 0, Math.PI * 2);
        ctx.clip();
        const prx = Math.min(rx - 2.4, (6.2 + this.curiosity * 4.2) * (1 - grumpy * 0.34));
        const pry = Math.min(openRy - 1.4, 8.8 + this.curiosity * 1.9);
        const travelX = Math.max(2.6, rx - prx - 1);
        const travelY = Math.max(2.2, openRy - pry - 0.6);
        const px = clamp(gazeX * travelX, -travelX, travelX) * (1 - this.sleepAmount);
        const py = clamp(gazeY * travelY, -travelY, travelY) * (1 - this.sleepAmount);
        ctx.fillStyle = this.skin.pupilColor;
        ctx.beginPath();
        ctx.ellipse(px, py, prx, pry, 0, 0, Math.PI * 2);
        ctx.fill();

        const sparkle = this.curiosity;
        if (sparkle > 0.25) {
          const ca = Math.min(0.92, sparkle * 0.95);
          ctx.fillStyle = `rgba(255,255,255,${ca.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(px - 3.6 - sparkle * 0.8, py - 4 - sparkle * 0.5, 2.5 + sparkle * 0.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255,255,255,${(ca * 0.76).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(px + 3.2, py + 3.2, 1.2 + sparkle * 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
      ctx.restore();
    }

    ctx.strokeStyle = this.skin.whiskerColor;
    ctx.lineWidth = 1.05;
    for (const side of [-1, 1] as const) {
      // KuroCat's 2.5D foreshortening (catEngine.ts:7662): the whiskers on the far side of the
      // turn shorten while the near side lengthens, floored at 8.
      const len = Math.max(8, 12 + side * this.faceTurnX * 0.55);
      for (let i = 0; i < 3; i++) {
        const wy = 16 + i * 5;
        ctx.beginPath();
        ctx.moveTo(side * 34, wy);
        ctx.lineTo(side * (34 + len), wy + 2 + i * 1.1);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Chubby plush arm: a filled taper from a 15px shoulder to a 10.6px wrist,
   *  bowed outward so it never reads as a broomstick, ending in a mitten paw. */
  private drawArms(ctx: CanvasRenderingContext2D) {
    const shoulderBase = this.spinePoint(0.65);
    const seat = this.spinePoint(1.0);
    for (const paw of [this.paws.L, this.paws.R]) {
      // KuroCat fades the drawn limb out as the paw settles into rest (activeArmWeight =
      // 1 - idleWeight - curlWeight, alpha = min(1, w * 1.2), catEngine.ts:10580-10591);
      // at rest only the seated leg lines above remain -- except the supporting arm of the
      // paw that is not on the mouse, which fades *in* with the same weight (:10502-10510).
      const planted = this.plantedArm(paw);
      const armAlpha = planted
        ? paw.idleWeight
        : Math.min(1, Math.max(0, 1 - paw.idleWeight) * 1.2);
      if (armAlpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = armAlpha;
      const sign = paw.side === "L" ? -1 : 1;
      const shift = planted ? PET_PARAMS.shape.plantedShift : 0;
      const sx = shoulderBase.x + sign * (43 - shift);
      const sy = shoulderBase.y + (planted ? 4 : 0);
      const dip = paw.dip * 3 + (paw.mode === "mouse" ? Math.max(this.mousePress.left, this.scrollFlash) * 2 : 0);
      const px = planted ? seat.x + sign * (30 - shift) : paw.x;
      const py = (planted ? seat.y - 2 : paw.y) + dip;

      const dx = px - sx;
      const dy = py - sy;
      const len = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const rShoulder = 15;
      const rWrist = 10.6;
      const wristDist = Math.max(6, len - 8);
      const wx = sx + ux * wristDist;
      const wy = sy + uy * wristDist;
      const bowAmp = Math.min(7.5, len * 0.052);
      const midX = (sx + wx) * 0.5 + sign * bowAmp * Math.abs(uy);
      const midY = (sy + wy) * 0.5 + bowAmp * 0.45 * Math.abs(ux);

      ctx.fillStyle = this.skin.furColor;
      ctx.beginPath();
      ctx.moveTo(sx + nx * rShoulder, sy + ny * rShoulder);
      ctx.quadraticCurveTo(midX + nx * rShoulder * 0.86, midY + ny * rShoulder * 0.86, wx + nx * rWrist, wy + ny * rWrist);
      ctx.lineTo(wx - nx * rWrist, wy - ny * rWrist);
      ctx.quadraticCurveTo(midX - nx * rShoulder * 0.86, midY - ny * rShoulder * 0.86, sx - nx * rShoulder, sy - ny * rShoulder);
      ctx.closePath();
      ctx.fill();

      const pawRx = 14.8;
      const pawRy = 12.0;
      ctx.beginPath();
      ctx.ellipse(px, py, pawRx, pawRy, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(210,212,216,0.5)";
      ctx.lineWidth = 1.2;
      const ang = Math.atan2(dy, dx);
      for (const toe of [-0.32, 0.32]) {
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(ang + toe) * 4, py + Math.sin(ang + toe) * 4);
        ctx.lineTo(px + Math.cos(ang + toe) * pawRx * 0.92, py + Math.sin(ang + toe) * pawRy * 0.92);
        ctx.stroke();
      }

      // KuroCat's limb separation lines (catEngine.ts:10388-10417), drawn on every mode except
      // the mouse reach: that arm stays pure velvet black in open air, while an arm crossing the
      // black torso needs the pair to read at all (:10614).
      if (paw.mode !== "mouse" && len > 28) {
        const inset = PET_PARAMS.shape.armLineInset;
        // A planted arm spans more of the body than a typing one, so its pair gets its own width
        // and its own span about the mid-point of the limb; at 1/1 this is kurocat's 0.18..0.72.
        const pairW = planted ? PET_PARAMS.shape.plantedLineWidth : 1;
        const pairS = planted ? PET_PARAMS.shape.plantedLineSpan : 1;
        const startT = 0.45 - 0.27 * pairS;
        const endT = 0.45 + 0.27 * pairS;
        ctx.lineWidth = 1.3;
        for (const sgn of [-1, 1]) {
          const csx = sx + ux * (len * startT) + nx * sgn * (rShoulder * inset * pairW);
          const csy = sy + uy * (len * startT) + ny * sgn * (rShoulder * inset * pairW);
          const cex = sx + ux * (len * endT) + nx * sgn * (rWrist * inset * (1.02 / 0.86) * pairW);
          const cey = sy + uy * (len * endT) + ny * sgn * (rWrist * inset * (1.02 / 0.86) * pairW);
          const grad = ctx.createLinearGradient(csx, csy, cex, cey);
          grad.addColorStop(0, "rgba(216,218,222,0)");
          grad.addColorStop(0.22, "rgba(216,218,222,0.65)");
          grad.addColorStop(0.84, "rgba(216,218,222,0.56)");
          grad.addColorStop(1, "rgba(216,218,222,0)");
          ctx.strokeStyle = grad;
          ctx.beginPath();
          ctx.moveTo(csx, csy);
          ctx.lineTo(cex, cey);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawZzz(ctx: CanvasRenderingContext2D) {
    const t = (this.now / 1000) % 3;
    ctx.fillStyle = this.skin.accentColor;
    for (let i = 0; i < 3; i++) {
      const p = (t / 3 + i / 3) % 1;
      ctx.globalAlpha = (1 - p) * this.sleepAmount * 0.7;
      ctx.font = `${9 + p * 8}px system-ui, sans-serif`;
      ctx.fillText("z", this.headX + 40 + p * 16, this.headY - 30 - p * 34);
    }
  }
}
