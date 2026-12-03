import { createContext } from "preact";
import type { HTMLAttributes } from "preact";
import { useContext } from "preact/hooks";

/** Highest card value in the current game (the deck is 1..max). Scales the colour gradient. */
export const MaxCardCtx = createContext(60);

const STOPS: [number, [number, number, number]][] = [
  [0.0, [0x4b, 0x2f, 0xa0]],
  [0.17, [0x2f, 0x5f, 0xd0]],
  [0.34, [0x17, 0x96, 0xb5]],
  [0.5, [0x1f, 0xae, 0x6e]],
  [0.66, [0x9f, 0xc2, 0x3a]],
  [0.82, [0xf0, 0xb4, 0x29]],
  [1.0, [0xe5, 0x50, 0x3a]],
];

/** Canvas colour for a card value: a smooth sweep, so a rising frame reads as a rising gradient. */
export function canvasColor(v: number, max: number): { bg: string; bg2: string; ink: string } {
  const t = Math.min(1, Math.max(0, (v - 1) / Math.max(1, max - 1)));
  let i = 0;
  while (i < STOPS.length - 2 && t > STOPS[i + 1][0]) i++;
  const [t0, c0] = STOPS[i], [t1, c1] = STOPS[i + 1];
  const k = (t - t0) / (t1 - t0);
  const c = c0.map((x, j) => Math.round(x + (c1[j] - x) * k));
  const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const lift = (n: number) => Math.min(255, Math.round(n + (255 - n) * 0.28));
  return {
    bg: `rgb(${c[0]},${c[1]},${c[2]})`,
    bg2: `rgb(${lift(c[0])},${lift(c[1])},${lift(c[2])})`,
    ink: lum > 0.52 ? "#1d1a2b" : "#fff",
  };
}

interface TileProps extends Omit<HTMLAttributes<HTMLDivElement>, "size"> {
  /** Card value; null/undefined draws the back. */
  v: number | null | undefined;
  /** Running round points to show on the card's top strip (rack cards in the ascending run). */
  pts?: number;
}

/** A landscape card: a coloured canvas on a cream mat with the number in both top corners, or the stretcher back. Fills its parent's width. */
export function Tile({ v, pts, class: cls, ...rest }: TileProps) {
  const max = useContext(MaxCardCtx);
  if (v === null || v === undefined) {
    return <div {...rest} class={`f0-tile back ${cls ?? ""}`} aria-hidden="true"><span class="f0-back-x" /></div>;
  }
  const c = canvasColor(v, max);
  return (
    <div {...rest} class={`f0-tile face ${cls ?? ""}`} style={{ "--c1": c.bg2, "--c2": c.bg, "--ink": c.ink }} aria-label={`Card ${v}`}>
      <span class="f0-canvas">
        <span class="f0-cn tl">{v}</span>
        <span class="f0-cn tr">{pts !== undefined && <span class="f0-pts">{pts}<small> pts</small></span>}<span>{v}</span></span>
        <span class="f0-num">{v}</span>
      </span>
    </div>
  );
}

/** Wordmark: an art-gallery frame with a zero in it. */
export function Logo({ height = 40 }: { height?: number }) {
  return (
    <svg class="f0-logo" height={height} viewBox="0 0 250 64" role="img" aria-label="Frame-0">
      <defs>
        <linearGradient id="f0lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9a441" /><stop offset="1" stop-color="#8a5a1c" /></linearGradient>
        <linearGradient id="f0lc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f5fd0" /><stop offset=".5" stop-color="#1fae6e" /><stop offset="1" stop-color="#f0b429" /></linearGradient>
      </defs>
      <rect x="4" y="6" width="46" height="52" rx="4" fill="url(#f0lg)" />
      <rect x="10" y="12" width="34" height="40" rx="2" fill="url(#f0lc)" />
      <path d="M10 44 L24 30 L32 38 L38 32 L44 40 L44 52 L10 52Z" fill="rgba(255,255,255,.28)" />
      <text x="62" y="46" font-size="38" font-weight="800" fill="currentColor" font-family="Georgia, 'Iowan Old Style', 'Palatino Linotype', serif" letter-spacing="-.5">Frame<tspan fill="#d9a441">-0</tspan></text>
    </svg>
  );
}
