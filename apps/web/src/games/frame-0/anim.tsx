import { useLayoutEffect, useRef } from "preact/hooks";
import { RACK_SIZE } from "@cgo/frame-0-engine";
import { Tile } from "./ui/Card";

export const prefersReducedMotion = (): boolean => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

export interface R { left: number; top: number; width: number; height: number }
export const toR = (r: DOMRect): R => ({ left: r.left, top: r.top, width: r.width, height: r.height });
export const validR = (r: R | null | undefined): r is R => !!r && r.width > 1 && r.height > 1;

/** Where a drawn-but-unplaced card rests on its pile, as a fraction of the pile's size (shared with the CSS of .f0-lift). */
export const LIFT = { x: 0.06, y: -0.07 };
export const liftRect = (pile: R): R => ({ left: pile.left + pile.width * LIFT.x, top: pile.top + pile.height * LIFT.y, width: pile.width, height: pile.height });

/**
 * One segment of a flight. A flight is drawn with the destination's shape and moved with
 * translate + a uniform scale only. If the source has a different shape, `fade` cross-fades a
 * source-shaped layer into the destination-shaped one (never a stretch).
 * `layer` "top" flies above everything; { seat, slot } renders inside that rack's stacking context at the slot's level.
 */
export interface Seg {
  from: R;
  to: R;
  layer: "top" | { seat: number; slot: number };
  dur: number;
  delay?: number;
  arc?: number;
  flip?: boolean;
  fade?: boolean;
  ease?: string;
  /** Resting on its own slot (looks exactly like the real rack tile, no lift shadow). */
  rest?: "me" | "mini";
  /** Landing in a rack slot: the lift shadow fades out and the tile takes the rack tile's look. */
  land?: "me" | "mini";
  /** Leaving a rack slot: the lift shadow fades in. */
  lift?: boolean;
}
/** One card in flight: `value` null = face down all the way; `flip` on a segment turns it face up. */
export interface FlySpec { value: number | null; segs: Seg[]; /** look of the real rack tile: in-order gold and running points */ deco?: { ord: boolean; pts?: number }; /** hid key revealed the moment this flight lands */ reveal?: string }
export interface Flying extends FlySpec { id: number; idx: number }

export const sameShape = (a: R, b: R): boolean => Math.abs(a.width / a.height - b.width / b.height) < 0.04;

const EASE = "cubic-bezier(.25,.8,.25,1)";

export function SegFlyer({ value, seg, deco, onDone }: { value: number | null; seg: Seg; deco?: FlySpec["deco"]; onDone: () => void }) {
  const outer = useRef<HTMLDivElement>(null);
  const flipEl = useRef<HTMLDivElement>(null);
  const layerA = useRef<HTMLDivElement>(null);
  const layerB = useRef<HTMLDivElement>(null);
  const rack = seg.layer !== "top";
  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) { onDone(); return; }
    const { from, to } = seg;
    if (rack) {
      const p = el.parentElement?.getBoundingClientRect();
      el.style.left = `${to.left - (p?.left ?? 0)}px`;
      el.style.top = `${to.top - (p?.top ?? 0)}px`;
    }
    const k0 = from.width / to.width;
    const dx = from.left - to.left, dy = from.top - to.top;
    const arc = seg.arc ?? 0;
    const a = el.animate([
      { transform: `translate(${dx}px,${dy}px) scale(${k0})` },
      { offset: 0.5, transform: `translate(${dx * 0.5}px,${dy * 0.5 - arc}px) scale(${k0 + (1 - k0) * 0.5})` },
      { transform: "translate(0px,0px) scale(1)" },
    ], { duration: seg.dur, delay: seg.delay ?? 0, easing: seg.ease ?? EASE, fill: "both" });
    if (seg.flip && flipEl.current) {
      flipEl.current.animate([{ transform: "rotateY(180deg)" }, { transform: "rotateY(0deg)" }], { duration: seg.dur * 0.8, delay: seg.delay ?? 0, easing: "ease-in-out", fill: "both" });
    }
    const SH = "drop-shadow(0 10px 8px rgba(0,0,0,.35))", NO = "drop-shadow(0 0 0 rgba(0,0,0,0))";
    if (seg.land) el.animate([{ filter: SH }, { filter: SH, offset: 0.35 }, { filter: NO }], { duration: seg.dur, delay: seg.delay ?? 0, easing: "linear", fill: "both" });
    else if (seg.lift) el.animate([{ filter: NO }, { filter: SH, offset: 0.4 }, { filter: SH }], { duration: seg.dur, delay: seg.delay ?? 0, easing: "linear", fill: "both" });
    if (seg.fade && layerA.current && layerB.current) {
      const t = { duration: seg.dur, delay: seg.delay ?? 0, fill: "both" as const };
      layerB.current.animate([{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 1 }], { ...t, easing: "linear" });
      layerA.current.animate([{ opacity: 1 }, { opacity: 1, offset: 0.42 }, { opacity: 0, offset: 0.43 }, { opacity: 0 }], { ...t, easing: "linear" });
    }
    let fin = false;
    const end = () => { if (!fin) { fin = true; onDone(); } };
    a.finished.then(end, end);
    return () => { try { a.cancel(); } catch { /* */ } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { from, to } = seg;
  const delayed = (seg.delay ?? 0) > 0;
  const style: Record<string, string | number | undefined> = { width: to.width, height: to.height, opacity: delayed ? 0 : 1, animation: delayed ? `f0-appear 1ms ${seg.delay}ms forwards` : undefined };
  if (!rack) { style.left = to.left; style.top = to.top; }
  else style.zIndex = RACK_SIZE - (seg.layer as { slot: number }).slot;
  const dc = deco?.ord && (seg.rest || seg.land || seg.lift) ? "ord" : "";
  const aH = (from.height * to.width) / from.width;
  return (
    <div ref={outer} class={`f0-flyer ${rack ? "in" : ""} ${seg.rest ? `rest sh-${seg.rest}` : ""} ${seg.land ? `land sh-${seg.land}` : ""}`} style={style} aria-hidden="true">
      {seg.fade && <div ref={layerA} class="f0-fl-a" style={{ height: aH }}><Tile v={value} class={dc} pts={deco?.pts} /></div>}
      <div ref={layerB} class="f0-fl-b" style={seg.fade ? { opacity: 0 } : undefined}>
        {seg.flip && value !== null ? (
          <div ref={flipEl} class="f0-flip">
            <Tile v={value} class="f0-flip-front" />
            <Tile v={null} class="f0-flip-back" />
          </div>
        ) : <Tile v={value} class={dc} pts={deco?.pts} />}
      </div>
    </div>
  );
}
