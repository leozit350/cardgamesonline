import { TYPE_NAMES } from "@cgo/beetle-craps-engine";

/** Colours of the eight beetle kinds: light tone, main tone and ink for text on the light tone. */
export const KIND_COL: { c1: string; c2: string; ink: string }[] = [
  { c1: "#c5d3f0", c2: "#4a68b0", ink: "#1c2f66" }, // Rhino Beetle: slate blue
  { c1: "#e6c9a4", c2: "#8b5a2b", ink: "#4a2c0e" }, // Stag Beetle: brown
  { c1: "#ffc4c0", c2: "#d6342f", ink: "#7a100d" }, // Ladybird: red
  { c1: "#fff0a0", c2: "#e0b400", ink: "#5e4700" }, // Firefly: yellow
  { c1: "#b5ecd2", c2: "#1f9d6b", ink: "#0b4d33" }, // Scarab: emerald
  { c1: "#e0d2f4", c2: "#8260b8", ink: "#3d2468" }, // Weevil: violet
  { c1: "#ffd5a8", c2: "#ee7d12", ink: "#7a3b00" }, // Tiger Beetle: orange
  { c1: "#b0e8f0", c2: "#1996ad", ink: "#0a4452" }, // Longhorn: teal
];
export const kindName = (k: number): string => TYPE_NAMES[k];
/** Short name used on cramped chips. */
export const kindShort = (k: number): string => ["Rhino", "Stag", "Ladybird", "Firefly", "Scarab", "Weevil", "Tiger", "Longhorn"][k];

/** Top-down beetle in a 24 x 24 box. Every kind has its own silhouette feature: horn, mandibles, spots, glowing tail, shield, snout, stripes, long antennae. */
export function Glyph({ k }: { k: number }) {
  const col = KIND_COL[k];
  const body = col.c2, dark = col.ink, light = col.c1;
  const legs = (
    <g stroke={dark} stroke-width="1.3" stroke-linecap="round" fill="none">
      <path d="M7 11l-4-2M7 14.5l-4.2.5M7.5 18l-3.5 2.5M17 11l4-2M17 14.5l4.2.5M16.5 18l3.5 2.5" />
    </g>
  );
  switch (k) {
    case 0: // Rhino Beetle: one big curved horn
      return (<g>{legs}
        <ellipse cx="12" cy="15" rx="6.4" ry="7" fill={body} /><path d="M12 8.5v13" stroke={dark} stroke-width=".9" opacity=".6" />
        <circle cx="12" cy="8.6" r="2.7" fill={dark} />
        <path d="M12 7c-.3-3 .8-5 3.2-5.6-.8 1.4-.7 2.6-1.6 3.4-.5.6-.9 1.4-1.6 2.2z" fill={dark} />
        <ellipse cx="9.5" cy="14" rx="1.6" ry="3" fill={light} opacity=".35" /></g>);
    case 1: // Stag Beetle: two big mandibles
      return (<g>{legs}
        <ellipse cx="12" cy="15.5" rx="5.8" ry="6.6" fill={body} /><path d="M12 9.5v12.5" stroke={dark} stroke-width=".9" opacity=".6" />
        <rect x="8.6" y="6.4" width="6.8" height="4.4" rx="2" fill={dark} />
        <path d="M9.6 7.2C6.4 6 5.2 3.8 6.4 1.8c.6 2 2.2 2.8 4 3.4zM14.4 7.2c3.2-1.2 4.4-3.4 3.2-5.4-.6 2-2.2 2.8-4 3.4z" fill={dark} />
        <ellipse cx="9.8" cy="15" rx="1.4" ry="3" fill={light} opacity=".3" /></g>);
    case 2: // Ladybird: round, red, black spots
      return (<g>{legs}
        <circle cx="12" cy="14.2" r="7.4" fill={body} /><path d="M12 7v14.4" stroke="#222" stroke-width="1" />
        <path d="M7.4 5.4a5.2 3.6 0 0 1 9.2 0c-1.2 1.6-2.6 2-4.6 2s-3.4-.4-4.6-2z" fill="#222" />
        {([[8.6, 12], [15.4, 12], [8.8, 17], [15.2, 17], [12, 19.4]] as [number, number][]).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.5" fill="#222" />)}</g>);
    case 3: // Firefly: dark body with a glowing tail
      return (<g>{legs}
        <circle cx="12" cy="21" r="4.2" fill="#fff3a0" opacity=".55" />
        <ellipse cx="12" cy="14.6" rx="5" ry="7" fill="#3a3550" />
        <ellipse cx="12" cy="19.8" rx="3.7" ry="2.6" fill={body} />
        <circle cx="12" cy="8.2" r="2.5" fill="#241f35" /><path d="M9.2 9.5h5.6" stroke="#ff9a3c" stroke-width="2" stroke-linecap="round" />
        <path d="M10.6 6.2L8.4 2.6M13.4 6.2l2.2-3.6" stroke="#241f35" stroke-width="1.1" stroke-linecap="round" /></g>);
    case 4: // Scarab: shield-shaped, glossy, notched head
      return (<g>{legs}
        <path d="M12 8c5.2 0 7.6 3.6 7.2 8.4-.3 3.2-3.4 5.2-7.2 5.2s-6.9-2-7.2-5.2C4.4 11.6 6.8 8 12 8z" fill={body} />
        <path d="M12 9v12.6" stroke={dark} stroke-width="1" opacity=".6" />
        <path d="M8.6 7.6l1.4-2.2 1-1.4 1 1 1-1 1 1.4 1.4 2.2z" fill={dark} />
        <path d="M7.6 12.4c.6-1.8 2-2.8 3.4-3" stroke="#fff" stroke-width="1.3" stroke-linecap="round" opacity=".6" fill="none" /></g>);
    case 5: // Weevil: round with a long snout
      return (<g>{legs}
        <circle cx="12" cy="15.4" r="6.6" fill={body} />
        <circle cx="12" cy="8.6" r="2.4" fill={dark} />
        <path d="M12 6.6C12 3.8 13.4 2 15.6 1.4" stroke={dark} stroke-width="1.8" stroke-linecap="round" fill="none" />
        <circle cx="9.8" cy="14" r="1.1" fill={light} opacity=".5" /><circle cx="14" cy="17" r="1.1" fill={light} opacity=".5" /><circle cx="11" cy="18.4" r=".9" fill={light} opacity=".5" /></g>);
    case 6: // Tiger Beetle: orange with cream stripes
      return (<g>{legs}
        <ellipse cx="12" cy="15" rx="6" ry="7.2" fill={body} />
        <path d="M6.6 12.6l4-1.2M6.2 16.2l5-1.6M7 19.6l4.2-1.2M17.4 12.6l-4-1.2M17.8 16.2l-5-1.6M17 19.6l-4.2-1.2" stroke="#fff4dc" stroke-width="1.5" stroke-linecap="round" />
        <circle cx="12" cy="8.2" r="2.6" fill={dark} /><circle cx="10.6" cy="7.8" r=".8" fill="#fff" /><circle cx="13.4" cy="7.8" r=".8" fill="#fff" />
        <path d="M10.2 6.6L6.6 5M13.8 6.6L17.4 5" stroke={dark} stroke-width="1.1" stroke-linecap="round" /></g>);
    default: // Longhorn: slim body, very long antennae
      return (<g>{legs}
        <ellipse cx="12" cy="15.2" rx="4.4" ry="7.6" fill={body} /><path d="M12 8.4v14" stroke={dark} stroke-width=".9" opacity=".6" />
        <circle cx="12" cy="7.6" r="2.2" fill={dark} />
        <path d="M10.6 6.4C7.4 4.4 3.4 4.6 1.4 7.6M13.4 6.4c3.2-2 7.2-1.8 9.2 1.2" stroke={dark} stroke-width="1.1" stroke-linecap="round" fill="none" />
        <path d="M10.6 5.8C8.4 2.4 5.2 1.4 2.6 2.4M13.4 5.8c2.2-3.4 5.4-4.4 8-3.4" stroke={dark} stroke-width="1" stroke-linecap="round" fill="none" opacity=".7" /></g>);
  }
}

/** A beetle in a rounded tile (used in pickers and tokens). */
export function BeetleIcon({ k, size = 28, class: cls }: { k: number; size?: number; class?: string }) {
  return (
    <svg class={cls} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><Glyph k={k} /></svg>
  );
}

export function CardFace({ c, class: cls, ...rest }: { c: number; class?: string } & Record<string, unknown>) {
  const col = KIND_COL[c];
  return (
    <div class={`bc-card face k${c} ${cls ?? ""}`} style={{ "--c1": col.c1, "--c2": col.c2, "--ink": col.ink }} {...rest}>
      <svg class="bc-art" viewBox="0 0 24 24" aria-hidden="true"><Glyph k={c} /></svg>
      <span class="bc-kname">{kindShort(c)}</span>
    </div>
  );
}

export function CardBack({ class: cls, ...rest }: { class?: string } & Record<string, unknown>) {
  return (
    <div class={`bc-card back ${cls ?? ""}`} {...rest}>
      <span class="bc-back-mark">
        <svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="13" rx="5" ry="6.4" fill="currentColor" /><circle cx="12" cy="6" r="2.4" fill="currentColor" /><path d="M12 7v12M7 10l-3-2M7 13l-3.2.4M7.4 16.4L4.6 18M17 10l3-2M17 13l3.2.4M16.6 16.4l2.8 1.6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" /></svg>
      </span>
    </div>
  );
}

export function Card({ c, class: cls, ...rest }: { c: number | null; class?: string } & Record<string, unknown>) {
  return c === null ? <CardBack class={cls} {...rest} /> : <CardFace c={c} class={cls} {...rest} />;
}

export function Logo({ height = 28 }: { height?: number }) {
  return (
    <span class="bc-logo" style={{ fontSize: height * 0.62 }} aria-label="Beetle Craps">
      <svg viewBox="0 0 40 40" width={height} height={height} aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#23412f" stroke="#f0b429" stroke-width="2.5" />
        <g transform="translate(8 7) scale(1)"><Glyph k={4} /></g>
        <g transform="translate(14 17) scale(.5)" opacity=".0" />
      </svg>
      <span>Beetle Craps</span>
    </span>
  );
}

export function RowTokens({ row, seat, hid, big }: { row: number[]; seat: number; hid: Set<string>; big?: boolean }) {
  return (
    <span class={`bc-toks ${big ? "big" : ""}`}>
      {row.map((n, k) => n > 0 ? (
        <span key={k} class={`bc-tok k${k} ${n >= 3 ? "warn" : ""} ${hid.has(`rk:${seat}:${k}`) ? "bc-hid" : ""}`} data-k={`rk:${seat}:${k}`} data-testid={`tok-${seat}-${k}`}
          style={{ "--c1": `var(--k${k}a)`, "--c2": `var(--k${k}b)` }} title={`${kindName(k)} × ${n}`} aria-label={`${n} ${kindName(k)}${n >= 3 ? ", danger: one more loses" : ""}`}>
          <BeetleIcon k={k} size={32} class="bc-tok-ic" /><b class="bc-tok-n">{n}</b>
        </span>
      ) : null)}
    </span>
  );
}

