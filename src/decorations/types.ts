/** The shape of the decoration system. One decoration is one whole model: the adjustable faces are
 *  the four `Mount` numbers and the occlusion switch, every shape inside is authored as a constant in
 *  the decoration's own file. Nothing in this module draws anything -- it is the vocabulary the
 *  engine, the registry and the preview page all share. */

/** The finite set of frames the engine exposes, owned by `PetEngine.anchorFrame`. An anchor doubles
 *  as the exclusive slot: at most one decoration per anchor. */
export type AnchorName = "crown" | "face" | "ear.L" | "ear.R" | "neck" | "back" | "desk";

/** Where the decoration sits in the cat's own draw order. The five values map one-to-one onto the
 *  five boundaries of `PetEngine.onLayer`, which are the existing seams in drawKeyboard/drawCat:
 *
 *  keyboard → `behind-cat` → hind paws → `under-ears` → ears(the pass that sits under) → body fill
 *  → ears(the pass that sits over) → `over-ears` → face → `over-face` → legs/arms → `over-desk`
 *  → bubbles
 *
 *  Glasses must be `over-face`: mounted on `crown` they would slide off the eye line. */
export type Layer = "behind-cat" | "under-ears" | "over-ears" | "over-face" | "over-desk";

/** The only user-facing degrees of freedom a decoration has. `dx`/`dy` are frame-local (applied
 *  after the frame's own rotation, so a mount stays glued to the part it rides on); `tilt` stacks
 *  on top of the frame angle; `scale` is capped by the click-through silhouette, see `ink`. */
export interface Mount {
  dx: number;
  dy: number;
  scale: number;
  /** Radians. */
  tilt: number;
}

/** A live anchor, already resolved into design coordinates: the origin carries the frame's own
 *  offset and its own face-parallax term, so a mount never re-derives head rotation. */
export interface AnchorFrame {
  x: number;
  y: number;
  /** Radians. */
  angle: number;
}

/** Bounding box of the model's own ink, in decoration-local units with the mount origin at
 *  (0,0) and -y up, excluding the outline. P4 uses it to derive the `scale` ceiling. */
export interface Ink {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Decoration {
  id: string;
  /** Shown in the panel and the preview page. */
  label: string;
  anchor: AnchorName;
  /** Where the piece sits when the user leaves occlusion alone. The panel's off switch overrides this
   *  with `BEHIND_CAT`, so a head piece that pokes into the fur gets hidden by it instead. A piece
   *  already at `behind-cat` has no lower seam, so the panel hides the switch for it. */
  layer: Layer;
  ink: Ink;
  /** Authored geometry only: it reads no parameters, the caller has already applied frame+Mount. */
  draw(ctx: CanvasRenderingContext2D): void;
  /** The factory pose. The user can now override these through the panel, so this is the fallback a
   *  stored entry is merged onto, and what a reset returns to. */
  mount: Mount;
}

/** The one seam that sits before every fill of the cat's own body, which is where a piece goes when
 *  occlusion is switched off. */
export const BEHIND_CAT: Layer = "behind-cat";

/** Outline weight is shared by every decoration rather than tuned per piece, so hand-authored and
 *  procedural pieces sit in the same visual register. Matches the desk props' 1.6. */
export const OUTLINE = 1.6;
export const INK_OUTLINE = "#2b2d34";

/** Frame -> Mount, applied in that order: the frame lands the piece on the cat, the Mount nudges
 *  it in the frame's own axes.
 *
 *  `tilt` turns the piece about the middle of its own ink, not about the mount origin: pivoting on
 *  the perch point would swing the whole model sideways off the head. The pivot is scaled first
 *  because the rendered centre of a shrunken piece is `scale * centre`. */
export function applyMount(ctx: CanvasRenderingContext2D, f: AnchorFrame, m: Mount, ink: Ink) {
  const px = ((ink.x0 + ink.x1) / 2) * m.scale;
  const py = ((ink.y0 + ink.y1) / 2) * m.scale;
  ctx.translate(f.x, f.y);
  ctx.rotate(f.angle);
  ctx.translate(m.dx + px, m.dy + py);
  ctx.rotate(m.tilt);
  ctx.translate(-px, -py);
  ctx.scale(m.scale, m.scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
}
