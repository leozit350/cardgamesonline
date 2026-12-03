import { useLayoutEffect, useRef } from "preact/hooks";
import { Tile } from "./ui/Card";

export const prefersReducedMotion = (): boolean => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

export interface R { left: number; top: number; width: number; height: number }
export const toR = (r: DOMRect): R => ({ left: r.left, top: r.top, width: r.width, height: r.height });
export const validR = (r: R | null | undefined): r is R => !!r && r.width > 1 && r.height > 1;

/** One card in flight. `value` null = shown face down all the way; `flip` turns it face up on the way. */
export interface FlySpec {
  from: R;
  to: R;
  value: number | null;
  flip?: boolean;
  dur: number;
  delay?: number;
  /** Extra arc height in px (lift at mid-flight). */
  arc?: number;
}
export interface Flying extends FlySpec { id: number; done: () => void }

const EASE = "cubic-bezier(.25,.8,.25,1)";

function Flyer({ s }: { s: Flying }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) { s.done(); return; }
    const { from, to } = s;
    const sx = to.width / from.width, sy = to.height / from.height;
    const dx = to.left - from.left, dy = to.top - from.top;
    const arc = s.arc ?? 26;
    const a = el.animate([
      { transform: "translate(0px,0px) scale(1,1)" },
      { offset: 0.45, transform: `translate(${dx * 0.45}px,${dy * 0.45 - arc}px) scale(${1 + (sx - 1) * 0.45 + 0.06},${1 + (sy - 1) * 0.45 + 0.06})` },
      { transform: `translate(${dx}px,${dy}px) scale(${sx},${sy})` },
    ], { duration: s.dur, delay: s.delay ?? 0, easing: EASE, fill: "both" });
    if (s.flip && inner.current) {
      inner.current.animate([{ transform: "rotateY(180deg)" }, { transform: "rotateY(0deg)" }], { duration: s.dur * 0.7, delay: s.delay ?? 0, easing: "ease-in-out", fill: "both" });
    }
    let fin = false;
    const end = () => { if (!fin) { fin = true; s.done(); } };
    a.finished.then(end, end);
    return () => { try { a.cancel(); } catch { /* */ } };
  }, []);
  const { from } = s;
  const hiddenUntil = (s.delay ?? 0) > 0;
  return (
    <div ref={outer} class="f0-flyer" style={{ left: from.left, top: from.top, width: from.width, height: from.height, opacity: hiddenUntil ? 0 : 1, animation: hiddenUntil ? `f0-appear 1ms ${s.delay}ms forwards` : undefined }} aria-hidden="true">
      {s.flip && s.value !== null ? (
        <div ref={inner} class="f0-flip">
          <Tile v={s.value} class="f0-flip-front" />
          <Tile v={null} class="f0-flip-back" />
        </div>
      ) : <Tile v={s.value} />}
    </div>
  );
}

export function Flyers({ list }: { list: Flying[] }) {
  return <>{list.map((s) => <Flyer key={s.id} s={s} />)}</>;
}
