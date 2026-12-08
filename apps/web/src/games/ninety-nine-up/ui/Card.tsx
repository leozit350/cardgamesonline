import { MINUS_TEN, NINETY_NINE, PLAY_TWO, REVERSE, cardLabel, isNumberCard } from "@cgo/ninety-nine-up-engine";

const kind = (c: number) => (isNumberCard(c) ? "num" : c === MINUS_TEN ? "minus" : c === REVERSE ? "rev" : c === PLAY_TWO ? "two" : "nn");
const sub: Record<string, string> = { minus: "Minus ten", rev: "Reverse", two: "Play two", nn: "Never playable" };

function Face({ c }: { c: number }) {
  if (isNumberCard(c)) return <span class="nn-big">{c}</span>;
  if (c === MINUS_TEN) return <span class="nn-big">−10</span>;
  if (c === REVERSE) return (
    <svg class="nn-sym" viewBox="0 0 40 40" aria-hidden="true"><path d="M10 15h18l-5-5M30 25H12l5 5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
  );
  if (c === PLAY_TWO) return <span class="nn-big">×2</span>;
  return <span class="nn-big">99</span>;
}

/** One card face. Original design: cream stock, a brass rim and a gauge tick along the bottom. */
export function Card({ c, size = "md", playable, onClick, label }: { c: number; size?: "sm" | "md" | "lg"; playable?: boolean; onClick?: () => void; label?: string }) {
  const k = kind(c);
  const cls = `nn-card nn-k-${k} nn-${size}${playable === false ? " dim" : ""}${playable ? " ok" : ""}`;
  const inner = (
    <>
      <span class="nn-corner">{c === REVERSE ? "⇄" : c === PLAY_TWO ? "×2" : c === NINETY_NINE ? "99" : cardLabel(c)}</span>
      <Face c={c} />
      {k !== "num" && <span class="nn-sub">{sub[k]}</span>}
      {k === "num" && <span class="nn-tick" style={{ width: `${(c / 10) * 70 + 8}%` }} />}
    </>
  );
  if (onClick) return <button type="button" class={cls} onClick={onClick} aria-label={label ?? cardLabel(c)} disabled={playable === false}>{inner}</button>;
  return <span class={cls} aria-label={label ?? cardLabel(c)} role="img">{inner}</span>;
}

export function CardBack({ size = "sm" }: { size?: "sm" | "md" }) {
  return <span class={`nn-card nn-back nn-${size}`} aria-hidden="true"><span class="nn-back-dial" /></span>;
}

export function Logo({ height = 48 }: { height?: number }) {
  return (
    <svg class="nn-logo" viewBox="0 0 330 64" height={height} role="img" aria-label="Ninety-Nine Up">
      <g transform="translate(32 32)">
        <circle r="28" fill="#123a42" stroke="#c99a3b" stroke-width="4" />
        {[...Array(9)].map((_, i) => { const a = (-210 + i * 30) * Math.PI / 180; return <line key={i} x1={Math.cos(a) * 18} y1={Math.sin(a) * 18} x2={Math.cos(a) * 23} y2={Math.sin(a) * 23} stroke="#f3e7c8" stroke-width="2.4" stroke-linecap="round" />; })}
        <line x1="0" y1="0" x2="15" y2="-14" stroke="#e9643b" stroke-width="4" stroke-linecap="round" />
        <circle r="4" fill="#c99a3b" />
      </g>
      <text x="72" y="42" font-family="Georgia, 'Iowan Old Style', serif" font-weight="700" font-size="34" fill="currentColor">Ninety-Nine <tspan fill="#c99a3b">Up</tspan></text>
    </svg>
  );
}
