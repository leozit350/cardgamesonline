import { bottomValue, topValue, type HeldCard } from "@pnp/engine";
import type { JSX } from "preact";
import type { CSSProperties, HTMLAttributes } from "preact";

export const VALUE_COLORS = [
  "", "#e4572e", "#ee8a1f", "#b8860b", "#5f9a12", "#1b9e5a",
  "#14a0a0", "#2a7de1", "#5b5bd6", "#9b4fc9", "#d63f8c",
];

function poly(n: number, r = 30): string {
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}
function star(points: number): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? 32 : 18;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

/** Simple geometric motif per value: 1 circle, 2 lens, 3-9 regular polygons, 10 star. */
export function Motif({ v }: { v: number }) {
  const common = { fill: "rgba(255,255,255,.22)", stroke: "rgba(255,255,255,.85)", "stroke-width": 3, "stroke-linejoin": "round" as const };
  let shape: JSX.Element;
  if (v === 1) shape = <circle cx="50" cy="50" r="24" {...common} />;
  else if (v === 2) shape = <path d="M50 18 C78 36 78 64 50 82 C22 64 22 36 50 18Z" {...common} />;
  else if (v === 10) shape = <polygon points={star(5)} {...common} />;
  else shape = <polygon points={poly(v)} {...common} />;
  return (
    <svg class="motif" viewBox="0 0 100 100" aria-hidden="true">
      {shape}
      <circle cx="50" cy="50" r="4" fill="rgba(255,255,255,.9)" />
    </svg>
  );
}

export function cardLabel(h: HeldCard): string {
  return `card ${topValue(h)} on top, ${bottomValue(h)} on bottom`;
}

interface FaceProps extends Omit<HTMLAttributes<HTMLElement>, "size"> {
  h: HeldCard;
  tag?: "div" | "button";
  type?: string;
}
export function CardFace({ h, tag = "div", class: cls, ...rest }: FaceProps) {
  const t = topValue(h), b = bottomValue(h);
  const Tag = tag as "div";
  return (
    <Tag
      {...(rest as object)}
      class={`card face ${cls ?? ""}`}
      style={{ "--ct": VALUE_COLORS[t], "--cb": VALUE_COLORS[b], ...(typeof rest.style === "object" ? rest.style : {}) } as CSSProperties}
      aria-label={rest["aria-label"] ?? cardLabel(h)}
    >
      <span class="cv top" aria-hidden="true">{t}</span>
      <Motif v={t} />
      <span class="cv bot" aria-hidden="true">{b}</span>
    </Tag>
  );
}

export function CardBack({ known, class: cls, ...rest }: { known?: HeldCard | null } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} class={`card back ${cls ?? ""}`} aria-hidden="true">
      <span class="back-mark" />
      {known && <span class="known">{topValue(known)}</span>}
    </div>
  );
}

export function Wordmark({ height = 44 }: { height?: number }) {
  return (
    <svg class="wordmark" height={height} viewBox="0 0 330 64" role="img" aria-label="Pick & Play">
      <g transform="rotate(-12 26 34)"><rect x="8" y="8" width="34" height="48" rx="7" fill="#e4572e" /><circle cx="25" cy="32" r="8" fill="none" stroke="#fff" stroke-width="3.5" /></g>
      <g transform="rotate(10 50 34)"><rect x="34" y="10" width="34" height="48" rx="7" fill="#2a7de1" stroke="#fff" stroke-width="2.5" /><path d="M51 22l10 18H41z" fill="#fff" /></g>
      <text x="82" y="46" font-size="40" font-weight="800" fill="currentColor" font-family="ui-rounded, 'SF Pro Rounded', 'Nunito', 'Segoe UI', system-ui, sans-serif" letter-spacing="-1">
        Pick <tspan fill="#ee8a1f">&amp;</tspan> Play
      </text>
    </svg>
  );
}
