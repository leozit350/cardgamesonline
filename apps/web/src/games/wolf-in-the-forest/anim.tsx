import { useLayoutEffect, useRef } from "preact/hooks";
import type { Card as CardData } from "@cgo/wolf-in-the-forest-engine";
import { Card, CardBack, CardFace } from "./ui/Art";

export const prefersReducedMotion = (): boolean => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

export interface R { left: number; top: number; width: number; height: number }
export const toR = (r: DOMRect): R => ({ left: r.left, top: r.top, width: r.width, height: r.height });
export const validR = (r: R | null | undefined): r is R => !!r && r.width > 1 && r.height > 1;

/** What a flying piece looks like: a card face (c) or a back (null). Cards keep one aspect ratio everywhere, so a flight is only ever translated and uniformly scaled. */
export interface Face { c: CardData | null }

/** One leg of a flight, drawn at the destination's size and moved with translate + uniform scale only. `flip` turns a card over on the way. */
export interface Seg {
  from: R;
  to: R;
  dur: number;
  delay?: number;
  arc?: number;
  flip?: "up" | "down";
  ease?: string;
}
export interface FlySpec { face: Face; segs: Seg[]; /** keys revealed as soon as this flight lands */ reveal?: string[] }
export interface Flying extends FlySpec { id: number; idx: number }

const EASE = "cubic-bezier(.25,.8,.25,1)";

export function SegFlyer({ face, seg, onDone }: { face: Face; seg: Seg; onDone: () => void }) {
  const outer = useRef<HTMLDivElement>(null);
  const flipEl = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) { onDone(); return; }
    const { from, to } = seg;
    const k0 = from.width / to.width;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const arc = seg.arc ?? 0;
    const SH = "drop-shadow(0 8px 6px rgba(0,0,0,.35))", NO = "drop-shadow(0 0 0 rgba(0,0,0,0))";
    const opts: KeyframeAnimationOptions = { duration: seg.dur, delay: seg.delay ?? 0, easing: seg.ease ?? EASE, fill: "both" };
    const a = el.animate([
      { transform: `translate(${dx}px,${dy}px) scale(${k0})`, filter: NO },
      { offset: 0.45, transform: `translate(${dx * 0.55}px,${dy * 0.55 - arc}px) scale(${k0 + (1 - k0) * 0.45})`, filter: SH },
      { transform: "translate(0px,0px) scale(1)", filter: NO },
    ], opts);
    if (seg.flip && flipEl.current) {
      const f = seg.flip === "up" ? [{ transform: "rotateY(180deg)" }, { transform: "rotateY(0deg)" }] : [{ transform: "rotateY(0deg)" }, { transform: "rotateY(180deg)" }];
      flipEl.current.animate(f, { duration: seg.dur * 0.75, delay: seg.delay ?? 0, easing: "ease-in-out", fill: "both" });
    }
    let fin = false;
    const end = () => { if (!fin) { fin = true; onDone(); } };
    a.finished.then(end, end);
    return () => { try { a.cancel(); } catch { /* */ } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { to } = seg;
  const style = { left: to.left, top: to.top, width: to.width, height: to.height };
  const inner = seg.flip && face.c !== null
    ? <div ref={flipEl} class="wf-flip" data-flip={seg.flip}><CardFace c={face.c} class="wf-flip-front" /><CardBack class="wf-flip-back" /></div>
    : <Card c={face.c} />;
  return <div ref={outer} class="wf-flyer" style={{ ...style, "--s": `${to.width}px` }} aria-hidden="true">{inner}</div>;
}
