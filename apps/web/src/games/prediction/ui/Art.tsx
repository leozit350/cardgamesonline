import { ECHO, DRIFTER, SPECIAL_NAMES, SUIT_NAMES, TITAN, WISP, rankOf, suitOf } from "@cgo/prediction-engine";

/** Suit colours: light, dark, and ink for text on the light tone. */
export const SUIT_COL: { c1: string; c2: string; ink: string }[] = [
  { c1: "#c9d3df", c2: "#6c7c92", ink: "#33404f" }, // Pebble
  { c1: "#9fe0a6", c2: "#2a9a52", ink: "#145c2d" }, // Leaf
  { c1: "#9cc8ff", c2: "#2a6fd6", ink: "#143f85" }, // Wave
  { c1: "#ffb48a", c2: "#e2461f", ink: "#8a2410" }, // Flame
];
export const SPECIAL_COL: Record<number, { c1: string; c2: string; ink: string; rule: string }> = {
  [WISP]: { c1: "#e7dcff", c2: "#8c6ae0", ink: "#3a1d8c", rule: "Lowest of the lead suit" },
  [ECHO]: { c1: "#c8f3ee", c2: "#1f9f94", ink: "#0b4d47", rule: "Copies the card before it, +½" },
  [TITAN]: { c1: "#ffe9a3", c2: "#d99a00", ink: "#5b3c00", rule: "Highest trump" },
  [DRIFTER]: { c1: "#e3e6ee", c2: "#4a5063", ink: "#1d2130", rule: "Highest non-trump" },
};
export const SPECIAL_VALUE: Record<number, string> = { [WISP]: "0", [ECHO]: "+½", [TITAN]: "15", [DRIFTER]: "15" };

export const suitName = (s: number): string => SUIT_NAMES[s];
export const cardName = (c: number): string => (c >= 56 ? SPECIAL_NAMES[c] : `${SUIT_NAMES[suitOf(c)]} ${rankOf(c)}`);

/** Flat suit glyph in a 24 x 24 box. */
export function Glyph({ k, fill, acc }: { k: number; fill: string; acc: string }) {
  switch (k) {
    case 0: // Pebble
      return (<g><path d="M3.5 14.5c0-5.2 4.2-9.5 9.6-9.5 3.4 0 5.6 2.1 5.6 5.4 0 5.6-4.5 9.6-9.9 9.6-3.2 0-5.3-2.2-5.3-5.5z" fill={fill} /><path d="M8 11c1.2-2 3.2-3.2 5.4-3.4" stroke={acc} stroke-width="1.6" fill="none" stroke-linecap="round" /><circle cx="14.5" cy="15" r="1.1" fill={acc} /></g>);
    case 1: // Leaf
      return (<g><path d="M4 20C3.5 9.5 10 4 20.5 3.5 20.5 13.5 15 20 4 20z" fill={fill} /><path d="M5 19.5C9 14 12.5 10.5 17 7" stroke={acc} stroke-width="1.6" fill="none" stroke-linecap="round" /></g>);
    case 2: // Wave
      return (<g><path d="M2 12.5c2.3-4 4.4-4 6.7 0s4.4 4 6.7 0 3.4-2.6 6.6-2.2V21H2z" fill={fill} /><path d="M2 7.2c2.3-3.4 4.4-3.4 6.7 0s4.4 3.4 6.7 0 3-2.2 6.6-1.8" stroke={acc} stroke-width="1.8" fill="none" stroke-linecap="round" /></g>);
    case 3: // Flame
      return (<g><path d="M12.4 2.5c.8 4 5.9 6.2 5.9 11.6a6.3 6.3 0 0 1-12.6 0c0-2.9 1.6-4.6 3-6.8.7 1.8 1.5 2.2 2.2 1.5.9-1.1.6-3.5 1.5-6.3z" fill={fill} /><path d="M12 21c-2.2 0-3.5-1.5-3.5-3.4 0-2 1.7-3 2.6-4.6 1 1.6 4.4 2.6 4.4 5.2 0 1.7-1.5 2.8-3.5 2.8z" fill={acc} opacity=".55" /></g>);
    case 4: // Wisp (ghost-like drop)
      return (<g><path d="M12 2.8c4.2 0 6.6 3.2 6.6 7.4v10.8l-3.3-2.3-3.3 2.3-3.3-2.3-3.3 2.3V10.2c0-4.2 2.4-7.4 6.6-7.4z" fill={fill} /><circle cx="9.4" cy="10.2" r="1.4" fill={acc} /><circle cx="14.6" cy="10.2" r="1.4" fill={acc} /></g>);
    case 5: // Echo (ripples)
      return (<g fill="none" stroke={fill} stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="2.4" fill={fill} /><path d="M7.4 7.4a6.5 6.5 0 0 0 0 9.2M16.6 7.4a6.5 6.5 0 0 1 0 9.2" /><path d="M4.6 4.6a10.4 10.4 0 0 0 0 14.8M19.4 4.6a10.4 10.4 0 0 1 0 14.8" stroke={acc} opacity=".7" /></g>);
    case 6: // Titan (crown of peaks)
      return (<g><path d="M2.5 19.5 5 7.5l4.6 5.4L12 3.5l2.4 9.4L19 7.5l2.5 12z" fill={fill} /><rect x="2.5" y="19.5" width="19" height="2.4" rx="1" fill={acc} /></g>);
    default: // Drifter (comet)
      return (<g><path d="M3 21 15.5 8.5" stroke={acc} stroke-width="2.2" stroke-linecap="round" opacity=".7" /><path d="M2.5 15 12 9.5M9 22 14.5 12.5" stroke={acc} stroke-width="1.6" stroke-linecap="round" opacity=".5" /><circle cx="16.5" cy="7.5" r="5" fill={fill} /></g>);
  }
}
const glyphKey = (c: number): number => (c < 56 ? suitOf(c) : c - 56 + 4);

export function SuitIcon({ s, size = 18, class: cls }: { s: number; size?: number | string; class?: string }) {
  const col = SUIT_COL[s];
  return (
    <svg class={`pr-suit-ic ${cls ?? ""}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <Glyph k={s} fill={col.c2} acc={col.ink} />
    </svg>
  );
}

export function CardFace({ c, class: cls, ...rest }: { c: number; class?: string } & Record<string, unknown>) {
  if (c >= 56) {
    const col = SPECIAL_COL[c];
    return (
      <div class={`pr-card face special sp${c - 56} ${cls ?? ""}`} style={{ "--c1": col.c1, "--c2": col.c2, "--ink": col.ink }} {...rest}>
        <span class="pr-rank">{SPECIAL_VALUE[c]}</span>
        <svg class="pr-art" viewBox="0 0 24 24" aria-hidden="true"><Glyph k={glyphKey(c)} fill={col.c2} acc={col.ink} /></svg>
        <span class="pr-sname">{SPECIAL_NAMES[c]}</span>
        <span class="pr-rule">{col.rule}</span>
      </div>
    );
  }
  const s = suitOf(c);
  const col = SUIT_COL[s];
  return (
    <div class={`pr-card face suit s${s} ${cls ?? ""}`} style={{ "--c1": col.c1, "--c2": col.c2, "--ink": col.ink }} {...rest}>
      <span class="pr-rank">{rankOf(c)}</span>
      <svg class="pr-art" viewBox="0 0 24 24" aria-hidden="true"><Glyph k={s} fill={col.c2} acc={col.ink} /></svg>
      <span class="pr-pips" aria-hidden="true">{Array.from({ length: s }, (_, i) => <i key={i} />)}</span>
      <span class="pr-rank low">{rankOf(c)}</span>
    </div>
  );
}

export function CardBack({ class: cls, ...rest }: { class?: string } & Record<string, unknown>) {
  return (
    <div class={`pr-card back ${cls ?? ""}`} {...rest}>
      <span class="pr-back-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="currentColor" /><circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4" /><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 3" /></svg></span>
    </div>
  );
}

export function Card({ c, class: cls, ...rest }: { c: number | null; class?: string } & Record<string, unknown>) {
  return c === null ? <CardBack class={cls} {...rest} /> : <CardFace c={c} class={cls} {...rest} />;
}

export function Logo({ height = 28 }: { height?: number }) {
  return (
    <span class="pr-logo" style={{ fontSize: height * 0.62 }} aria-label="Prediction">
      <svg viewBox="0 0 40 40" width={height} height={height} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#2b1f5c" stroke="#f2b134" stroke-width="2.5" />
        <path d="M20 8c1.5 6 7.5 8 7.5 14.5a7.5 7.5 0 0 1-15 0C12.5 18 15 16.5 16.5 13c1 2 2.5 2.5 3.5-5z" fill="#f2b134" />
        <circle cx="20" cy="23" r="3" fill="#2b1f5c" />
      </svg>
      <span>Prediction</span>
    </span>
  );
}
