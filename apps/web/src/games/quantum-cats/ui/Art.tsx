import { COLOURS, type ColourIdx } from "@cgo/quantum-cats-engine";

/** Display data for the four declarable colours: a hue plus a shape so they never rely on colour alone. */
export const COL: { name: string; hex: string; ink: string; shape: string }[] = [
  { name: "Red", hex: "#e0464e", ink: "#fff", shape: "★" },
  { name: "Blue", hex: "#3d7ff0", ink: "#fff", shape: "●" },
  { name: "Yellow", hex: "#f2c230", ink: "#3a2a00", shape: "▲" },
  { name: "Green", hex: "#2f9e65", ink: "#fff", shape: "◆" },
];
export const colourName = (c: ColourIdx) => COL[c].name;
export const colourId = (c: ColourIdx) => COLOURS[c];

/** Seat accents for tokens (kept away from the four board hues). */
export const SEAT_HUES = ["#8e4ec6", "#f76b15", "#0d9fb5", "#d6409f", "#7a5c3a"];

const bare = (name: string) => name.replace(/^Bot\s+/, "").trim() || "?";
/** One letter per player for board tokens; two letters where first letters collide. */
export function uniqueInitials(names: string[]): string[] {
  const one = names.map((n) => bare(n)[0].toUpperCase());
  return names.map((n, i) => (one.filter((x) => x === one[i]).length > 1 ? (bare(n)[0].toUpperCase() + (bare(n)[1] ?? String(i + 1))).slice(0, 2) : one[i]));
}

/** A small cat head (original line art), used in the logo and on tokens. */
export function CatHead({ size = 24, fill = "currentColor", eye = "#fff" }: { size?: number; fill?: string; eye?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 6 L11 12 Q16 10 21 12 L27 6 L27 18 Q27 28 16 28 Q5 28 5 18 Z" fill={fill} />
      <ellipse cx="12" cy="18" rx="2" ry="2.6" fill={eye} />
      <ellipse cx="20" cy="18" rx="2" ry="2.6" fill={eye} />
      <path d="M14.6 22.4 L16 23.6 L17.4 22.4" stroke={eye} stroke-width="1.2" fill="none" stroke-linecap="round" />
    </svg>
  );
}

export function Logo({ height = 40 }: { height?: number }) {
  return (
    <span class="qc-logo" style={{ fontSize: `${height * 0.62}px` }}>
      <span class="qc-logo-cat"><CatHead size={height} fill="#2b2d6e" eye="#f2c230" /><i class="qc-logo-ghost"><CatHead size={height} fill="#7d7fe0" eye="#fff" /></i></span>
      Quantum Cats
    </span>
  );
}

/** A number card. `colour` set = declared (shown tinted). */
export function NumCard({ n, colour, small }: { n: number; colour?: ColourIdx | null; small?: boolean }) {
  const c = colour === undefined || colour === null ? null : COL[colour];
  return (
    <span class={`qc-card${small ? " small" : ""}${c ? " declared" : ""}`} style={c ? { background: c.hex, color: c.ink } : undefined}>
      <b>{n}</b>
      {c && <i class="qc-card-shape" aria-hidden="true">{c.shape}</i>}
    </span>
  );
}

/** The four personal markers; lost ones are crossed out. */
export function Markers({ markers }: { markers: readonly boolean[] }) {
  return (
    <span class="qc-markers" aria-label={`Markers: ${markers.map((m, i) => `${COL[i].name} ${m ? "available" : "lost"}`).join(", ")}`}>
      {markers.map((m, i) => (
        <span key={i} class={`qc-mk${m ? "" : " lost"}`} style={{ background: m ? COL[i].hex : "transparent", borderColor: COL[i].hex, color: COL[i].ink }} title={`${COL[i].name} ${m ? "available" : "lost"}`}>{COL[i].shape}</span>
      ))}
    </span>
  );
}
