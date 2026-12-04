import { difficultyOf, taskById, type Card as CardT, type PlayerCount, type TaskStatus } from "@cgo/the-group-engine";
import type { ComponentChildren } from "preact";
import { Symbols } from "./Symbols";

export interface SuitMeta { name: string; c: string; ink: string; bg: string }
/** Four suit colours, each with its own symbol so colour is never the only cue. */
export const SUIT: Record<string, SuitMeta> = {
  pink: { name: "Pink", c: "#e5457f", ink: "#a3144f", bg: "#ffe3ee" },
  blue: { name: "Blue", c: "#2f8fe6", ink: "#14609f", bg: "#dcefff" },
  green: { name: "Green", c: "#2fae5a", ink: "#17703a", bg: "#dcf6e4" },
  yellow: { name: "Yellow", c: "#f0b400", ink: "#8a6200", bg: "#fff3c4" },
  trump: { name: "Summit", c: "#3b4a73", ink: "#1c2543", bg: "#e5e9f5" },
};
export const cardName = (c: { suit: string; value: number }) => (c.suit === "trump" ? `summit ${c.value}` : `${c.suit} ${c.value}`);

/** Suit symbols on a 24 x 24 grid: peak, drop, leaf, sun; summit = mountain with a flag. */
export function SuitIcon({ suit, class: cls }: { suit: string; class?: string }) {
  let g: ComponentChildren;
  switch (suit) {
    case "pink": g = <path d="M12 3 L22 20 H2 Z" />; break;
    case "blue": g = <path d="M12 2.5 C12 2.5 5 10.5 5 15 a7 7 0 0 0 14 0 C19 10.5 12 2.5 12 2.5 Z" />; break;
    case "green": g = <g><path d="M3.5 20.5 C3.5 9 10 4 20.5 3.5 C20.5 14 15 20.5 3.5 20.5 Z" /><path d="M3.5 20.5 L14 10" stroke="#fff" stroke-opacity=".7" stroke-width="1.6" fill="none" stroke-linecap="round" /></g>; break;
    case "yellow": g = <g><circle cx="12" cy="12" r="5.2" />{Array.from({ length: 8 }, (_, i) => <rect key={i} x="11" y="1.2" width="2" height="4.2" rx="1" transform={`rotate(${i * 45} 12 12)`} />)}</g>; break;
    default: g = <g><path d="M1.5 21 L9.5 8 L13 13.5 L16 9.5 L22.5 21 Z" /><path d="M9.5 8 V2.5 L15 4.3 L9.5 6.2" stroke="#fff" stroke-width="1.4" fill="none" stroke-linejoin="round" /></g>;
  }
  return <svg viewBox="0 0 24 24" class={cls} fill="currentColor" aria-hidden="true">{g}</svg>;
}

export function FlagIcon({ class: cls }: { class?: string }) {
  return <svg viewBox="0 0 24 24" class={cls} aria-hidden="true"><path d="M6 2 V22" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" /><path d="M7 3.5 H20 L16.5 8.5 L20 13.5 H7 Z" fill="currentColor" /></svg>;
}

export function CardFace({ c, class: cls = "" }: { c: CardT; class?: string }) {
  const m = SUIT[c.suit];
  return (
    <div class={`grp-card face s-${c.suit} ${cls}`} style={{ "--sc": m.c, "--si": m.ink, "--sb": m.bg }} role="img" aria-label={cardName(c)}>
      <span class="grp-corner tl"><b>{c.value}</b><SuitIcon suit={c.suit} /></span>
      <span class="grp-art"><SuitIcon suit={c.suit} /></span>
      <span class="grp-corner br"><b>{c.value}</b><SuitIcon suit={c.suit} /></span>
    </div>
  );
}
export function CardBack({ class: cls = "" }: { class?: string }) {
  return <div class={`grp-card back ${cls}`} aria-hidden="true"><span class="grp-back-mark"><FlagIcon /></span></div>;
}
export function Card({ c, class: cls = "" }: { c: CardT | null; class?: string }) {
  return c ? <CardFace c={c} class={cls} /> : <CardBack class={cls} />;
}

export function Mark({ status }: { status: TaskStatus }) {
  if (status === "pending") return null;
  return (
    <svg viewBox="0 0 24 24" class="grp-mk" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      {status === "done" ? <path d="M4 13 L10 19 L21 6" /> : <path d="M5 5 L19 19 M19 5 L5 19" />}
    </svg>
  );
}

/** A task card. The same element is used big (offer), medium (own tasks) and mini (opponents): content scales with its width. */
export function TaskCard({ id, n, order, status = "pending", hint, class: cls = "", children, ...rest }: {
  id: string; n: PlayerCount; order?: number; status?: TaskStatus; hint?: string | null; class?: string; children?: ComponentChildren;
} & Record<string, unknown>) {
  const def = taskById(id);
  const d = difficultyOf(def, n);
  return (
    <div class={`grp-task st-${status} ${cls}`} title={def.text} aria-label={`${def.text}${status === "pending" ? "" : `, ${status}`}`} {...rest}>
      <span class="grp-t-dots" aria-label={`difficulty ${d}`}>{Array.from({ length: Math.min(5, d) }, (_, i) => <i key={i} />)}</span>
      {order !== undefined && <span class="grp-t-ord" aria-label={`order ${order}`}>{order}</span>}
      <span class="grp-t-sym"><Symbols spec={def.spec} /></span>
      <span class="grp-t-text">{def.text}</span>
      {hint ? <span class="grp-t-hint">{hint}</span> : null}
      <span class="grp-t-mini">{order !== undefined && <i class="grp-t-mo">{order}</i>}<Symbols spec={def.spec} />{status !== "pending" && <Mark status={status} />}</span>
      {status !== "pending" && <span class="grp-t-mark" aria-label={status}><Mark status={status} /></span>}
      {children}
    </div>
  );
}

export function Logo({ height = 40 }: { height?: number }) {
  return (
    <span class="grp-logo" style={{ fontSize: `${height * 0.5}px` }}>
      <svg viewBox="0 0 48 40" height={height} aria-hidden="true">
        <path d="M1 38 L17 9 L25 22 L31 14 L47 38 Z" fill="#3b6b6f" />
        <path d="M17 9 L21.5 17 L17 15.5 L13 17.5 Z" fill="#fff" />
        <path d="M31 14 L34.5 20 L31 19 L28 20.5 Z" fill="#fff" opacity=".9" />
        <path d="M17 9 V1.5" stroke="#8a2a10" stroke-width="1.6" stroke-linecap="round" />
        <path d="M17.6 2 H25 L22.6 4.8 L25 7.6 H17.6 Z" fill="#e4572e" />
      </svg>
      <span>The Group</span>
    </span>
  );
}
