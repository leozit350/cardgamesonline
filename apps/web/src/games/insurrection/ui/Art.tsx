import { CORSAIR, ENVOY, INFILTRATOR, ROLE_NAMES, SENTINEL, TREASURER } from "@cgo/insurrection-engine";

export const roleName = (r: number): string => ROLE_NAMES[r] ?? "?";

/** Role palettes: light tone, strong tone, ink. */
export const ROLE_COL: { c1: string; c2: string; ink: string; rule: string }[] = [
  { c1: "#ffe9a3", c2: "#d99a00", ink: "#5b3c00", rule: "Tax +3 · blocks Aid" }, // Treasurer
  { c1: "#ffc7c2", c2: "#c0392b", ink: "#5c1010", rule: "Pay 3: assassinate" }, // Infiltrator
  { c1: "#bdf0ea", c2: "#1f9f94", ink: "#0b4d47", rule: "Steal 2 · blocks Steal" }, // Corsair
  { c1: "#e0d4ff", c2: "#7a56d9", ink: "#2f1a73", rule: "Exchange · blocks Steal" }, // Envoy
  { c1: "#c6dcf5", c2: "#3a6ea5", ink: "#14385f", rule: "Blocks assassination" }, // Sentinel
];

/** Flat role emblem in a 24 x 24 box. */
export function Glyph({ k, fill, acc }: { k: number; fill: string; acc: string }) {
  switch (k) {
    case TREASURER: // coin purse
      return (<g><path d="M8.2 3.2c1.2 1.4 2.4 1.6 3.8 1.6s2.6-.2 3.8-1.6l-1 3.4H9.2z" fill={fill} /><path d="M9 7.4h6c3.6 2.6 5.5 6 5.5 9.2 0 2.8-2 4.6-4.6 4.6H8.1c-2.6 0-4.6-1.8-4.6-4.6 0-3.2 1.9-6.6 5.5-9.2z" fill={fill} /><circle cx="12" cy="14.8" r="3.6" fill="none" stroke={acc} stroke-width="1.6" /><path d="M12 12.9v3.8M10.7 14.8h2.6" stroke={acc} stroke-width="1.4" stroke-linecap="round" /></g>);
    case INFILTRATOR: // dagger
      return (<g><path d="M12 1.8 15.2 11 12 14.6 8.8 11z" fill={fill} /><path d="M12 3.6v9.4" stroke={acc} stroke-width="1.2" stroke-linecap="round" opacity=".7" /><rect x="6.6" y="13.8" width="10.8" height="2.4" rx="1.2" fill={acc} /><rect x="10.7" y="16.2" width="2.6" height="4.4" rx="1" fill={fill} /><circle cx="12" cy="21.4" r="1.5" fill={acc} /></g>);
    case CORSAIR: // sail and hull
      return (<g><path d="M12.6 2.5v13.2h7.4z" fill={fill} /><path d="M11.4 4.6v11.1H5.3z" fill={fill} opacity=".7" /><path d="M3 17.4h18l-3.3 3.8H6.3z" fill={acc} /><path d="M12 2.5v15" stroke={acc} stroke-width="1.2" /></g>);
    case ENVOY: // sealed letter
      return (<g><rect x="2.8" y="5.2" width="18.4" height="13.6" rx="2" fill={fill} /><path d="M3.6 6.6 12 13l8.4-6.4" fill="none" stroke={acc} stroke-width="1.6" stroke-linejoin="round" /><circle cx="12" cy="13.2" r="3" fill={acc} /><path d="M12 11.6v3.2M10.4 13.2h3.2" stroke={fill} stroke-width="1.2" stroke-linecap="round" /></g>);
    default: // Sentinel: shield with tower
      return (<g><path d="M12 2.2 20 5v6.2c0 5-3.4 8.7-8 10.6-4.6-1.9-8-5.6-8-10.6V5z" fill={fill} /><path d="M8.6 17.2v-5.4h1.4v1h1.2v-1h1.6v1h1.2v-1h1.4v5.4z" fill={acc} /><rect x="10.8" y="14.6" width="2.4" height="2.6" rx="1.1" fill={fill} /></g>);
  }
}

export function RoleIcon({ r, size = 18, class: cls }: { r: number; size?: number | string; class?: string }) {
  const col = ROLE_COL[r];
  return (
    <svg class={`ins-role-ic ${cls ?? ""}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <Glyph k={r} fill={col.c2} acc={col.ink} />
    </svg>
  );
}

/** A role card, face up. Scales with its own width (container units). */
export function CardFace({ r, class: cls, ...rest }: { r: number; class?: string } & Record<string, unknown>) {
  const col = ROLE_COL[r];
  return (
    <div class={`ins-card face ${cls ?? ""}`} style={{ "--c1": col.c1, "--c2": col.c2, "--ink": col.ink }} {...rest}>
      <span class="ins-rname">{roleName(r)}</span>
      <svg class="ins-art" viewBox="0 0 24 24" aria-hidden="true"><Glyph k={r} fill={col.c2} acc={col.ink} /></svg>
      <span class="ins-rrule">{col.rule}</span>
    </div>
  );
}

export function CardBack({ class: cls, ...rest }: { class?: string } & Record<string, unknown>) {
  return (
    <div class={`ins-card back ${cls ?? ""}`} {...rest}>
      <svg class="ins-gate" viewBox="0 0 40 56" aria-hidden="true">
        <path d="M8 52V24a12 12 0 0 1 24 0v28z" fill="none" stroke="#f2c14e" stroke-width="2" />
        <path d="M14 52V26a6 6 0 0 1 12 0v26" fill="none" stroke="#f2c14e" stroke-width="1.4" opacity=".7" />
        <path d="M6 14h4v-4h3v4h3v-4h3v4h3v-4h3v4h4v-4h3v4h2" fill="none" stroke="#f2c14e" stroke-width="1.4" opacity=".6" />
        <circle cx="20" cy="30" r="2.2" fill="#f2c14e" />
      </svg>
    </div>
  );
}

export function Coin({ class: cls, ...rest }: { class?: string } & Record<string, unknown>) {
  return (
    <svg class={`ins-coin ${cls ?? ""}`} viewBox="0 0 24 24" aria-hidden="true" {...rest}>
      <circle cx="12" cy="12" r="11" fill="#f2b134" stroke="#8a5a00" stroke-width="1.4" />
      <circle cx="12" cy="12" r="7.6" fill="#ffd36b" stroke="#c98a10" stroke-width="1.2" />
      <path d="M12 7.2 13.5 11l4 .3-3 2.6 1 3.9L12 15.4 8.5 17.8l1-3.9-3-2.6 4-.3z" fill="#d99a00" />
    </svg>
  );
}

/** Wordmark: a city gate over the name. */
export function Logo({ height = 40 }: { height?: number }) {
  return (
    <span class="ins-logo" style={{ fontSize: height * 0.52 }}>
      <svg viewBox="0 0 32 32" width={height * 0.8} height={height * 0.8} aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#2a1722" />
        <path d="M6 27V13l3-2v-3h3v3h2V8h4v3h2V8h3v3l3 2v14z" fill="#e0a526" />
        <path d="M12.5 27v-8a3.5 3.5 0 0 1 7 0v8z" fill="#2a1722" />
        <path d="M16 3v6M16 3l5 1.6L16 6" stroke="#e8573c" stroke-width="1.6" fill="#e8573c" stroke-linecap="round" />
      </svg>
      <span>Insurrection</span>
    </span>
  );
}
