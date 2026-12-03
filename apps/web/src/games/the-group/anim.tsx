import { useLayoutEffect, useRef } from "preact/hooks";
import type { Card as CardT, PlayerCount } from "@cgo/the-group-engine";
import { Card, CardBack, CardFace, TaskCard } from "./ui/Art";

export const prefersReducedMotion = (): boolean => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

export interface R { left: number; top: number; width: number; height: number }
export const toR = (r: DOMRect): R => ({ left: r.left, top: r.top, width: r.width, height: r.height });
export const validR = (r: R | null | undefined): r is R => !!r && r.width > 1 && r.height > 1;

/** What a flying piece looks like (null card = face down). */
export type Face = { t: "card"; c: CardT | null } | { t: "task"; id: string; order?: number; n: PlayerCount };

/** One leg of a flight. The piece is drawn at the larger of the two sizes and moved with translate + uniform scale only: it is never stretched. */
export interface Seg {
  from: R;
  to: R;
  dur: number;
  delay?: number;
  arc?: number;
  flip?: "up" | "down";
  ease?: string;
}
export interface FlySpec { face: Face; segs: Seg[] }
export interface Flying extends FlySpec { id: number; idx: number }

const EASE = "cubic-bezier(.25,.8,.25,1)";

export function SegFlyer({ face, seg, onDone }: { face: Face; seg: Seg; onDone: () => void }) {
  const outer = useRef<HTMLDivElement>(null);
  const flipEl = useRef<HTMLDivElement>(null);
  const { from, to } = seg;
  const big = from.width > to.width ? from : to;
  const cxT = to.left + to.width / 2, cyT = to.top + to.height / 2;
  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) { onDone(); return; }
    const s0 = from.width / big.width, s1 = to.width / big.width;
    const dx = from.left + from.width / 2 - cxT;
    const dy = from.top + from.height / 2 - cyT;
    const arc = seg.arc ?? 0;
    const SH = "drop-shadow(0 8px 6px rgba(0,0,0,.35))", NO = "drop-shadow(0 0 0 rgba(0,0,0,0))";
    const opts: KeyframeAnimationOptions = { duration: seg.dur, delay: seg.delay ?? 0, easing: seg.ease ?? EASE, fill: "both" };
    const a = el.animate([
      { transform: `translate(${dx}px,${dy}px) scale(${s0})`, filter: NO },
      { offset: 0.45, transform: `translate(${dx * 0.55}px,${dy * 0.55 - arc}px) scale(${s0 + (s1 - s0) * 0.45})`, filter: SH },
      { transform: `translate(0px,0px) scale(${s1})`, filter: NO },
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
  const style = { left: cxT - big.width / 2, top: cyT - big.height / 2, width: big.width, height: big.height };
  let inner;
  if (face.t === "task") inner = <TaskCard id={face.id} n={face.n} order={face.order} class="fly" />;
  else if (seg.flip && face.c) inner = <div ref={flipEl} class="grp-flip"><CardFace c={face.c} class="grp-flip-front" /><CardBack class="grp-flip-back" /></div>;
  else inner = <Card c={face.c} />;
  return <div ref={outer} class={`grp-flyer ${face.t}`} style={style} aria-hidden="true">{inner}</div>;
}
