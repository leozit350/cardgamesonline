import type { BonusTier, CardType, Good } from "@cgo/bazaar-run-engine";

export interface GoodMeta { name: string; c1: string; c2: string; ink: string }
/** Colour (plus a distinct icon) for each good, readable at small sizes. */
export const META: Record<CardType, GoodMeta> = {
  gems: { name: "Gems", c1: "#f0447f", c2: "#a50f43", ink: "#ffffff" },
  gold: { name: "Gold", c1: "#ffd23f", c2: "#e19a00", ink: "#4a2f00" },
  silver: { name: "Silver", c1: "#d3dce6", c2: "#8497ad", ink: "#1f2d3f" },
  silk: { name: "Silk", c1: "#9b6bff", c2: "#5a2bd0", ink: "#ffffff" },
  spice: { name: "Spice", c1: "#ff8a3d", c2: "#cf4308", ink: "#ffffff" },
  leather: { name: "Leather", c1: "#b97c43", c2: "#6a3f1d", ink: "#ffffff" },
  camel: { name: "Camel", c1: "#f3dfb0", c2: "#cfa465", ink: "#4a3416" },
};
export const TIER_COL: Record<BonusTier, [string, string]> = { 3: ["#2bb6a3", "#127a6c"], 4: ["#3b8bf2", "#1b4fb0"], 5: ["#a45bf0", "#6a2bb5"] };

/** Flat icon in a 64 x 64 box. `ink` is the main fill, `acc` the detail colour. */
export function Icon({ c, ink, acc }: { c: CardType; ink: string; acc: string }) {
  switch (c) {
    case "gems":
      return (<g><path d="M14 24 L23 13 H41 L50 24 L32 53 Z" fill={ink} /><path d="M14 24 H50 M23 13 L28 24 L32 53 M41 13 L36 24 L32 53" stroke={acc} stroke-width="2.4" fill="none" stroke-linejoin="round" /></g>);
    case "gold":
      return (<g fill={ink}><path d="M6 49 L12 36 H29 L35 49 Z" /><path d="M29 49 L35 36 H52 L58 49 Z" /><path d="M17 36 L23 23 H41 L47 36 Z" /><path d="M16 42 H27 M39 42 H50 M25 30 H39" stroke={acc} stroke-width="2.4" stroke-linecap="round" fill="none" /></g>);
    case "silver":
      return (<g>{[44, 33, 22].map((y) => (<g key={y}><path d={`M13 ${y} v8 a19 6.5 0 0 0 38 0 v-8 Z`} fill={ink} /><ellipse cx="32" cy={y} rx="19" ry="6.5" fill={ink} stroke={acc} stroke-width="2.2" /></g>))}</g>);
    case "silk":
      return (<g><rect x="10" y="20" width="38" height="27" rx="4" fill={ink} /><ellipse cx="48" cy="33.5" rx="6.5" ry="13.5" fill={ink} stroke={acc} stroke-width="2.4" /><ellipse cx="48" cy="33.5" rx="2.2" ry="5" fill={acc} /><path d="M13 29 q6 -5 12 0 t12 0 M13 38 q6 -5 12 0 t12 0" stroke={acc} stroke-width="2.4" stroke-linecap="round" fill="none" /></g>);
    case "spice":
      return (<g><path d="M17 26 C14 44 30 56 52 49 C39 44 34 36 33 22 Z" fill={ink} /><path d="M17 26 C16 17 25 12 31 17 C33 19 33 21 33 22 C29 22 22 22 17 26 Z" fill={acc} /><path d="M24 15 q-1 -6 5 -9" stroke={ink} stroke-width="3.2" stroke-linecap="round" fill="none" /></g>);
    case "leather":
      return (<g><path d="M24 27 V19 a8 7 0 0 1 16 0 V27" stroke={ink} stroke-width="4.5" fill="none" stroke-linecap="round" /><rect x="11" y="25" width="42" height="27" rx="6" fill={ink} /><path d="M11 33 Q32 49 53 33 V31 Q32 45 11 31 Z" fill={acc} /><rect x="28" y="38" width="8" height="8" rx="2" fill={acc} /></g>);
    case "camel":
      return (<g fill={ink}><rect x="11" y="28" width="32" height="14" rx="7" /><ellipse cx="25" cy="26" rx="8.5" ry="7.5" /><path d="M38 32 L45 32 L49 17 L43 15 Z" /><ellipse cx="50" cy="14.5" rx="7" ry="4.2" transform="rotate(-8 50 14.5)" /><path d="M46 11 L47 6 L50 10 Z" /><rect x="14" y="39" width="4.4" height="17" rx="2" /><rect x="22" y="39" width="4.4" height="17" rx="2" /><rect x="33" y="39" width="4.4" height="17" rx="2" /><rect x="39.5" y="39" width="4.4" height="17" rx="2" /><path d="M12 31 Q5 34 8 44" stroke={ink} stroke-width="3" stroke-linecap="round" fill="none" /></g>);
  }
}

export function GoodIcon({ c, size, class: cls }: { c: CardType; size?: number | string; class?: string }) {
  const m = META[c];
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} class={cls} aria-hidden="true"><Icon c={c} ink={m.ink} acc={m.c2} /></svg>
  );
}

/** A good or camel card face. Sized by its container (width), text scales with container query units. */
export function CardFace({ c, class: cls, ...rest }: { c: CardType; class?: string } & Record<string, unknown>) {
  const m = META[c];
  return (
    <div {...rest} class={`bz-card face ${cls ?? ""}`} style={{ "--c1": m.c1, "--c2": m.c2, "--ink": m.ink }} aria-label={m.name}>
      <span class="bz-corner tl"><GoodIcon c={c} class="bz-ci" /><b>{m.name}</b></span>
      <span class="bz-art"><GoodIcon c={c} /></span>
    </div>
  );
}

export function CardBack({ class: cls, ...rest }: { class?: string } & Record<string, unknown>) {
  return <div {...rest} class={`bz-card back ${cls ?? ""}`} aria-hidden="true"><span class="bz-back-mark"><svg viewBox="0 0 32 32"><path d="M4 14 L8 6 H24 L28 14 Z M6 14 V26 H26 V14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" /></svg></span></div>;
}

export function Card({ c, class: cls, ...rest }: { c: CardType | null; class?: string } & Record<string, unknown>) {
  return c === null ? <CardBack class={cls} {...rest} /> : <CardFace c={c} class={cls} {...rest} />;
}

/** Round token showing its value. Sized by `--s` (set by CSS or style). */
export function Coin({ v, g, class: cls, style, ...rest }: { v: number; g: Good; class?: string; style?: Record<string, unknown> } & Record<string, unknown>) {
  const m = META[g];
  return <span {...rest} class={`bz-coin ${cls ?? ""}`} style={{ "--c1": m.c1, "--c2": m.c2, "--ink": m.ink, ...style }}><b>{v}</b></span>;
}

/** Bonus token: a rounded ticket. `v` null = face down (only its tier shows). */
export function Bonus({ tier, v, class: cls, style, ...rest }: { tier: BonusTier; v: number | null; class?: string; style?: Record<string, unknown> } & Record<string, unknown>) {
  const [a, b] = TIER_COL[tier];
  return (
    <span {...rest} class={`bz-bonus ${v === null ? "down" : ""} ${cls ?? ""}`} style={{ "--c1": a, "--c2": b, ...style }}>
      {v === null ? <i class="bz-pips">{Array.from({ length: Math.min(tier, 5) }, (_, i) => <u key={i} />)}</i> : <b>{v}</b>}
    </span>
  );
}

export function CamelToken({ class: cls, ...rest }: { class?: string } & Record<string, unknown>) {
  return <span {...rest} class={`bz-coin camel ${cls ?? ""}`} style={{ "--c1": META.camel.c1, "--c2": META.camel.c2, "--ink": META.camel.ink }}><b>5</b></span>;
}

/** A seal: a scalloped rosette with a star; empty = faint outline. */
export function Seal({ on, class: cls, ...rest }: { on: boolean; class?: string } & Record<string, unknown>) {
  return (
    <svg {...rest} viewBox="0 0 32 32" class={`bz-seal ${on ? "on" : ""} ${cls ?? ""}`} aria-hidden="true">
      <path d="M16 1.5 l3 2.6 3.9-.6 1.7 3.6 3.9 1 -.2 4 3 2.6 -2 3.5 1 3.9 -3.6 1.7 -.8 3.9 -4 .1 -2.7 3 -3.5-2 -3.5 2 -2.7-3 -4-.1 -.8-3.9 -3.6-1.7 1-3.9 -2-3.5 3-2.6 -.2-4 3.9-1 1.7-3.6 3.9.6z" fill={on ? "url(#bzseal)" : "none"} stroke={on ? "#8a5a00" : "currentColor"} stroke-width="1.2" stroke-dasharray={on ? "" : "2 2"} />
      {on && <path d="M16 9 l2 4.4 4.8.5 -3.6 3.2 1 4.7 -4.2-2.5 -4.2 2.5 1-4.7 -3.6-3.2 4.8-.5z" fill="#fff6d6" stroke="#8a5a00" stroke-width=".8" stroke-linejoin="round" />}
    </svg>
  );
}

/** Shared gradient defs, rendered once in the table. */
export function Defs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true"><defs>
      <linearGradient id="bzseal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd23f" /><stop offset="1" stop-color="#e08a00" /></linearGradient>
    </defs></svg>
  );
}

export function Logo({ height = 28 }: { height?: number }) {
  return (
    <span class="bz-logo" style={{ fontSize: height * 0.62 }} aria-label="Bazaar Run">
      <svg viewBox="0 0 40 28" height={height} aria-hidden="true">
        <path d="M2 12 L6 2 H34 L38 12 Z" fill="#e4572e" /><path d="M10 2 L8 12 M18 2 L17 12 M26 2 L27 12 M34 2 L33 12" stroke="#fff" stroke-width="3" opacity=".9" />
        <path d="M2 12 q3 5 6 0 q3 5 6 0 q3 5 6 0 q3 5 6 0 q3 5 6 0 q3 5 6 0" fill="#e4572e" />
        <rect x="6" y="16" width="28" height="3" rx="1.5" fill="#6a3f1d" /><rect x="8" y="19" width="3" height="8" fill="#6a3f1d" /><rect x="29" y="19" width="3" height="8" fill="#6a3f1d" />
        <circle cx="15" cy="13.5" r="2.8" fill="#ffd23f" /><circle cx="22" cy="13.5" r="2.8" fill="#9b6bff" /><circle cx="28" cy="13.5" r="2.8" fill="#f0447f" />
      </svg>
      <span>Bazaar Run</span>
    </span>
  );
}

