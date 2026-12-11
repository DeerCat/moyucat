/** The decoration registry plus the one loop the engine calls. P1 ships a single entry; the point
 *  of the table is that adding the second piece touches no engine code. */

import { duck } from "./duck";
import {
  applyMount,
  BEHIND_CAT,
  type AnchorFrame,
  type AnchorName,
  type Decoration,
  type Layer,
  type Mount
} from "./types";

export const REGISTRY: Decoration[] = [duck];

/** What the pet wears before the user says otherwise. An anchor whose entry is absent keeps this
 *  value; the panel writes the reserved id `"none"` to empty a slot, so "not configured" and
 *  "deliberately unequipped" stay distinguishable inside one flat map. */
export const DEFAULT_EQUIPPED: Partial<Record<AnchorName, string>> = { crown: "duck" };
export const UNEQUIPPED = "none";

/** `equipped`/`mounts`/`occlude` come from the caller because they are merged state: the shipped
 *  defaults above plus whatever the user saved. `mounts` is merged field-wise onto `d.mount`, so a
 *  stored entry that carries only some of the four numbers still renders. `occlude` is sparse the
 *  same way: an absent id keeps the layer the piece ships with, and only an explicit `false` pushes
 *  it behind the cat. */
export function drawLayer(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  anchorFrame: (name: AnchorName) => AnchorFrame,
  equipped: Partial<Record<AnchorName, string>>,
  mounts: Record<string, Mount>,
  occlude: Record<string, boolean>
) {
  for (const d of REGISTRY) {
    if (layerFor(d, occlude) !== layer || equipped[d.anchor] !== d.id) continue;
    ctx.save();
    applyMount(ctx, anchorFrame(d.anchor), { ...d.mount, ...mounts[d.id] }, d.ink);
    d.draw(ctx);
    ctx.restore();
  }
}

/** A piece can only ever be hidden by the cat, never by another piece, so switching occlusion off
 *  moves it to the single seam under the whole body rather than to a neighbouring layer. */
export function layerFor(d: Decoration, occlude: Record<string, boolean>): Layer {
  return occlude[d.id] === false ? BEHIND_CAT : d.layer;
}

/** Whether the switch means anything here: a desk piece already has nothing under it. */
export function canOcclude(d: Decoration): boolean {
  return d.layer !== BEHIND_CAT;
}

export * from "./types";
