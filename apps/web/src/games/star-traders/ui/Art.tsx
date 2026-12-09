// Original sci-fi art for Star Traders, all CSS/SVG. Scoped with the st- prefix.
import { FACTIONS, ITEM_NAMES, MODULE_DEFS, cardDef, type CardDef, type Item, type ModuleId } from "@cgo/star-traders-engine";
import type { JSX } from "preact";

export const ITEM_COLOR: Record<Item | "credits", string> = {
  ore: "#9aa7b8", fuel: "#ffb14a", carbon: "#7b6cff", food: "#3cc99a", goods: "#ff6f91", tech: "#38d6ff", credits: "#ffd65c",
};

/** Small glyph for a resource, tech or credits. */
export function ItemIcon({ item, size = 18, title }: { item: Item | "credits"; size?: number; title?: string }) {
  const c = ITEM_COLOR[item];
  const t = title ?? (item === "credits" ? "credits" : ITEM_NAMES[item]);
  let body: JSX.Element;
  switch (item) {
    case "ore": body = <path d="M5 8 L10 3 L16 5 L19 11 L15 18 L7 18 L3 13 Z" fill={c} stroke="#2b3240" stroke-width="1.3" />; break;
    case "fuel": body = <path d="M11 2 C11 2 4 10 4 14 a7 7 0 0 0 14 0 C18 10 11 2 11 2 Z" fill={c} stroke="#5a3200" stroke-width="1.3" />; break;
    case "carbon": body = <path d="M11 2 L19 9 L11 20 L3 9 Z M3 9 H19 M7 9 L11 20 L15 9" fill={c} stroke="#241a70" stroke-width="1.2" />; break;
    case "food": body = <><path d="M4 17 C4 8 10 3 19 3 C19 12 14 18 6 18 Z" fill={c} stroke="#0d5a42" stroke-width="1.3" /><path d="M5 17 L14 8" stroke="#0d5a42" stroke-width="1.3" /></>; break;
    case "goods": body = <><rect x="3.5" y="6" width="15" height="12" rx="2" fill={c} stroke="#6a1430" stroke-width="1.3" /><path d="M3.5 10 H18.5 M11 6 V18" stroke="#6a1430" stroke-width="1.2" /></>; break;
    case "tech": body = <><circle cx="11" cy="11" r="2.6" fill={c} /><ellipse cx="11" cy="11" rx="8.5" ry="3.4" fill="none" stroke={c} stroke-width="1.5" /><ellipse cx="11" cy="11" rx="8.5" ry="3.4" fill="none" stroke={c} stroke-width="1.5" transform="rotate(60 11 11)" /><ellipse cx="11" cy="11" rx="8.5" ry="3.4" fill="none" stroke={c} stroke-width="1.5" transform="rotate(-60 11 11)" /></>; break;
    default: body = <><circle cx="11" cy="11" r="8.5" fill={c} stroke="#7a5600" stroke-width="1.4" /><path d="M14 8.2 A4 4 0 1 0 14 13.8" fill="none" stroke="#7a5600" stroke-width="2" stroke-linecap="round" /></>;
  }
  return <svg class="st-ico" viewBox="0 0 22 22" width={size} height={size} role="img" aria-label={t}><title>{t}</title>{body}</svg>;
}

export function Logo({ height = 40 }: { height?: number }) {
  return (
    <span class="st-logo" style={{ fontSize: `${height * 0.55}px` }}>
      <svg viewBox="0 0 40 40" width={height} height={height} aria-hidden="true">
        <circle cx="20" cy="20" r="11" fill="url(#st-logo-g)" />
        <ellipse cx="20" cy="20" rx="18" ry="6" fill="none" stroke="#38d6ff" stroke-width="2" transform="rotate(-20 20 20)" />
        <path d="M27 9 l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 Z" fill="#ffd65c" />
        <defs><radialGradient id="st-logo-g" cx=".35" cy=".3"><stop offset="0" stop-color="#ffb3c6" /><stop offset="1" stop-color="#7b2cbf" /></radialGradient></defs>
      </svg>
      Star Traders
    </span>
  );
}

const PLANET_HUE: Record<string, [string, string]> = {
  ore: ["#d8dee9", "#4c566a"], fuel: ["#ffd18a", "#c2410c"], carbon: ["#c4b5fd", "#4338ca"], food: ["#a7f3d0", "#047857"],
  goods: ["#fecdd3", "#be123c"], tech: ["#a5f3fc", "#0e7490"], any: ["#fde68a", "#a16207"],
};

function Planet({ hue, ring, id }: { hue: [string, string]; ring?: boolean; id: string }) {
  return (
    <svg viewBox="0 0 60 60" class="st-art" aria-hidden="true">
      <defs><radialGradient id={id} cx=".35" cy=".3" r=".8"><stop offset="0" stop-color={hue[0]} /><stop offset="1" stop-color={hue[1]} /></radialGradient></defs>
      <circle cx="30" cy="30" r="17" fill={`url(#${id})`} />
      <path d="M16 26 q14 -6 28 2 M15 34 q15 5 29 -2" stroke="rgba(255,255,255,.25)" stroke-width="2" fill="none" />
      {ring && <ellipse cx="30" cy="30" rx="27" ry="8" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="2" transform="rotate(-18 30 30)" />}
    </svg>
  );
}

function Station({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 60 60" class="st-art" aria-hidden="true">
      <circle cx="30" cy="30" r="18" fill="none" stroke={color} stroke-width="5" />
      <circle cx="30" cy="30" r="6" fill={color} />
      <path d="M30 12 V24 M30 36 V48 M12 30 H24 M36 30 H48" stroke={color} stroke-width="3" />
      <rect x="4" y="26" width="10" height="8" rx="1" fill="#93c5fd" /><rect x="46" y="26" width="10" height="8" rx="1" fill="#93c5fd" />
    </svg>
  );
}

function Rocks() {
  return (
    <svg viewBox="0 0 60 60" class="st-art" aria-hidden="true">
      <path d="M8 22 l8 -6 l9 3 l2 8 l-7 6 l-10 -3 Z" fill="#8b7d6b" /><path d="M34 12 l9 -2 l6 7 l-4 8 l-9 -1 Z" fill="#a39382" />
      <path d="M28 36 l10 -4 l9 5 l1 10 l-9 6 l-11 -4 Z" fill="#76695a" /><circle cx="18" cy="46" r="4" fill="#9c8d7c" /><circle cx="50" cy="30" r="2.5" fill="#9c8d7c" />
    </svg>
  );
}

function PirateShip() {
  return (
    <svg viewBox="0 0 60 60" class="st-art" aria-hidden="true">
      <path d="M6 32 L26 18 L54 26 L54 34 L26 42 Z" fill="#3b0a17" stroke="#ff4d6d" stroke-width="2" />
      <path d="M26 18 L20 8 L34 21 M26 42 L20 52 L34 39" fill="#3b0a17" stroke="#ff4d6d" stroke-width="2" />
      <circle cx="40" cy="30" r="4" fill="#ff4d6d" /><path d="M54 28 H60 M54 32 H60" stroke="#ffd65c" stroke-width="2" />
    </svg>
  );
}

function Target({ planet }: { planet: number }) {
  const hues: [string, string][] = [["#fef3c7", "#d97706"], ["#e0e7ff", "#6d28d9"], ["#ccfbf1", "#0f766e"], ["#ffe4e6", "#9f1239"]];
  return (
    <svg viewBox="0 0 60 60" class="st-art" aria-hidden="true">
      <defs><radialGradient id={`st-tg${planet}`} cx=".35" cy=".3" r=".8"><stop offset="0" stop-color={hues[planet][0]} /><stop offset="1" stop-color={hues[planet][1]} /></radialGradient></defs>
      <circle cx="30" cy="32" r="16" fill={`url(#st-tg${planet})`} />
      <path d="M30 16 V3" stroke="#fff" stroke-width="2" /><path d="M30 3 L42 6 L30 10 Z" fill="#ffd65c" />
      <circle cx="30" cy="32" r="22" fill="none" stroke="rgba(255,214,92,.6)" stroke-width="1.5" stroke-dasharray="3 3" />
    </svg>
  );
}

export function cardTitle(c: CardDef): string {
  switch (c.kind) {
    case "trade": return `Trade planet: ${ITEM_NAMES[c.item]} for ${c.buy} credits`;
    case "outpost": return `Outpost: ${c.mode === "buy" ? "buy" : c.mode === "sell" ? "sell" : "buy or sell"} ${c.item === "any" ? "any resource" : ITEM_NAMES[c.item]} for ${c.price}, ${c.times}x`;
    case "embassy": return `Embassy planet: a trade station here shows ${c.friendship} friendship icons`;
    case "colony": return `Colony planet: ${ITEM_NAMES[c.resource]} on a roll of ${c.die}, ${c.vp} VP`;
    case "target": return `Target planet ${c.name}`;
    case "asteroid": return "Asteroid field: nothing to do here";
    case "pirate": return `Pirate: ${c.cannons} cannons, ${c.fame} fame${c.damage === "none" ? "" : `, destroys a ${c.damage} if it wins`}`;
  }
}

/** A sector card face. */
export function Card({ id, small, dim, class: cls }: { id: number; small?: boolean; dim?: boolean; class?: string }) {
  const c = cardDef(id);
  const kind = c.kind;
  let art: JSX.Element;
  let line: JSX.Element | null = null;
  switch (c.kind) {
    case "trade":
      art = <Planet hue={PLANET_HUE[c.item]} id={`st-p${id}`} ring={c.item === "tech"} />;
      line = <span class="st-cline"><ItemIcon item={c.item} size={16} /><b>{c.buy}</b><ItemIcon item="credits" size={13} /></span>;
      break;
    case "outpost":
      art = <Station color={c.mode === "sell" ? "#ffd65c" : c.mode === "buy" ? "#38d6ff" : "#c084fc"} />;
      line = <span class="st-cline">{c.mode === "sell" ? "sell" : c.mode === "buy" ? "buy" : "⇄"} {c.item === "any" ? <span class="st-any">any</span> : <ItemIcon item={c.item} size={16} />}<b>{c.price}</b><ItemIcon item="credits" size={13} />{c.times > 1 && <i>×{c.times}</i>}</span>;
      break;
    case "embassy":
      art = <Planet hue={["#fff7ed", "#c2410c"]} ring id={`st-p${id}`} />;
      line = <span class="st-cline"><Shake />×{c.friendship}</span>;
      break;
    case "colony":
      art = <Planet hue={PLANET_HUE[c.resource]} id={`st-p${id}`} />;
      line = <span class="st-cline"><span class="st-dief">{c.die}</span>→<ItemIcon item={c.resource} size={16} /><span class="st-vp">{c.vp}</span></span>;
      break;
    case "target":
      art = <Target planet={c.planet} />;
      line = <span class="st-cline">missions</span>;
      break;
    case "asteroid":
      art = <Rocks />;
      break;
    case "pirate":
      art = <PirateShip />;
      line = <span class="st-cline"><span class="st-gun">{c.cannons}</span><span class="st-fame"><Star />{c.fame}</span>{c.damage !== "none" && <span class="st-dmg">−{c.damage === "module" ? "mod" : c.damage}</span>}</span>;
      break;
  }
  const station = (c.kind === "trade" || c.kind === "outpost") && c.station;
  const fac = c.kind === "trade" || c.kind === "outpost" || c.kind === "embassy" ? FACTIONS[c.faction].name : "";
  return (
    <div class={`st-card k-${kind} ${small ? "small" : ""} ${dim ? "dim" : ""} ${cls ?? ""}`} title={`${c.name}. ${cardTitle(c)}${fac ? ` (${fac})` : ""}`} data-card={id}>
      <span class="st-cname">{c.name}</span>
      {station && <span class="st-badge-f" title="You can build a trade station here (1 friendship)"><Shake /></span>}
      <div class="st-cart">{art}</div>
      {line}
    </div>
  );
}

export function CardBack({ n, label, small }: { n?: number; label?: string; small?: boolean }) {
  return (
    <div class={`st-card back ${small ? "small" : ""}`} aria-label={label}>
      <svg viewBox="0 0 60 60" class="st-art" aria-hidden="true">
        <circle cx="30" cy="30" r="20" fill="none" stroke="rgba(56,214,255,.5)" stroke-width="1.5" />
        <circle cx="30" cy="30" r="12" fill="none" stroke="rgba(56,214,255,.35)" stroke-width="1.5" />
        <path d="M30 6 l3 21 l21 3 l-21 3 l-3 21 l-3 -21 l-21 -3 l21 -3 Z" fill="rgba(255,214,92,.75)" />
      </svg>
      {n !== undefined && <b class="st-backn">{n}</b>}
    </div>
  );
}

export function Shake() {
  return <svg class="st-ico" viewBox="0 0 22 22" width="15" height="15" aria-label="friendship"><title>friendship</title><path d="M2 11 L6 7 L10 9 L13 7 L20 11 L15 16 L11 13 L8 16 Z" fill="#ffd65c" stroke="#7a5600" stroke-width="1.2" /></svg>;
}

export function Die({ v, color = "orange", rolling }: { v: number | null; color?: "orange" | "blue"; rolling?: boolean }) {
  const pips: Record<number, [number, number][]> = { 1: [[11, 11]], 2: [[6, 6], [16, 16]], 3: [[6, 6], [11, 11], [16, 16]], 4: [[6, 6], [16, 6], [6, 16], [16, 16]], 5: [[6, 6], [16, 6], [11, 11], [6, 16], [16, 16]], 6: [[6, 5], [16, 5], [6, 11], [16, 11], [6, 17], [16, 17]] };
  return (
    <svg class={`st-die ${color} ${rolling ? "roll" : ""}`} viewBox="0 0 22 22" width="34" height="34" role="img" aria-label={v === null ? "die" : `die showing ${v}`}>
      <rect x="1" y="1" width="20" height="20" rx="5" />
      {v !== null && (pips[v] ?? []).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2" />)}
    </svg>
  );
}

export function ModuleTile({ m, level, onClick, selected, hidden }: { m: ModuleId; level: number; onClick?: () => void; selected?: boolean; hidden?: boolean }) {
  const d = MODULE_DEFS[m];
  const Tag = onClick ? "button" : "div";
  return (
    <Tag class={`st-mod l${hidden ? "x" : level} ${selected ? "sel" : ""}`} onClick={onClick} title={hidden ? "hidden" : `${d.name}${level ? ` (level ${level})` : " (not built)"}: ${d.text[Math.max(1, level)]}`} aria-pressed={onClick ? !!selected : undefined}>
      <b>{d.name}</b>
      <span>{hidden ? "?" : level === 0 ? "off" : level === 2 ? "L2" : "L1"}</span>
    </Tag>
  );
}

export function Star({ size = 14 }: { size?: number }) {
  return <svg class="st-ico" viewBox="0 0 22 22" width={size} height={size} aria-label="fame"><title>fame</title><path d="M11 2 L13.6 8.2 L20.5 8.7 L15.2 13.1 L16.9 19.8 L11 16.2 L5.1 19.8 L6.8 13.1 L1.5 8.7 L8.4 8.2 Z" fill="#ffd65c" stroke="#7a5600" stroke-width="1.1" /></svg>;
}
