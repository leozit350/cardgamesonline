import type { Card as CardData, Suit } from "@cgo/wolf-in-the-forest-engine";

export interface SuitMeta { name: string; c1: string; c2: string; ink: string }
/** Colour (plus a distinct glyph) for each suit, readable at small sizes. */
export const SUIT: Record<Suit, SuitMeta> = {
  pine: { name: "Pine", c1: "#37b26c", c2: "#14623a", ink: "#ffffff" },
  moon: { name: "Moon", c1: "#6a86f6", c2: "#2b3aa3", ink: "#ffffff" },
  ember: { name: "Ember", c1: "#ff8a3a", c2: "#c4380a", ink: "#ffffff" },
};

export const POWER: Record<number, { name: string; text: string }> = {
  1: { name: "Moth", text: "If you play it and lose the trick, you lead the next one." },
  3: { name: "Magpie", text: "Swap a card from your hand with the decree card." },
  5: { name: "Mole", text: "Draw 1, then put any card under the draw pile." },
  7: { name: "Squirrel", text: "Whoever wins the trick scores 1 point for each 7 in it." },
  9: { name: "Owl", text: "A lone 9 in a trick counts as trump." },
  11: { name: "Stag", text: "When led, the follower must play their 1 or highest card of that suit." },
};

export const cardName = (c: CardData): string => `${SUIT[c.suit].name} ${c.rank}`;

/** Suit glyph in a 64 x 64 box. */
export function SuitGlyph({ suit, fill = "currentColor" }: { suit: Suit; fill?: string }) {
  switch (suit) {
    case "pine":
      return (<g fill={fill}><path d="M32 5 L47 24 H39 L52 40 H40 L55 56 H9 L24 40 H12 L25 24 H17 Z" /><rect x="29" y="54" width="6" height="7" rx="1" /></g>);
    case "moon":
      return (<g fill={fill}><path d="M41 6 A27 27 0 1 0 58 44 A21 21 0 1 1 41 6 Z" /><circle cx="49" cy="17" r="2.6" /><circle cx="55" cy="27" r="1.8" /></g>);
    default:
      return (<g fill={fill}><path d="M33 4 C36 15 52 22 52 40 C52 52 43 60 32 60 C21 60 12 52 12 41 C12 33 17 28 21 24 C21 31 25 33 27 33 C25 23 29 11 33 4 Z" /><path d="M32 58 C25 58 21 53 21 47 C21 40 27 37 29 31 C32 36 43 40 43 48 C43 54 38 58 32 58 Z" fill="rgba(255,255,255,.55)" /></g>);
  }
}

export function SuitIcon({ suit, class: cls }: { suit: Suit; class?: string }) {
  return <svg viewBox="0 0 64 64" class={cls} aria-hidden="true" style={{ color: SUIT[suit].c2 }}><SuitGlyph suit={suit} fill={SUIT[suit].c1} /></svg>;
}

/** Power glyph (white line art on the suit colour) in a 64 x 64 box. */
export function PowerGlyph({ rank }: { rank: number }) {
  const s = { fill: "none", stroke: "currentColor", "stroke-width": 3.4, "stroke-linecap": "round" as const, "stroke-linejoin": "round" as const };
  switch (rank) {
    case 1: // Moth
      return (<g><path d="M32 22 C20 8 6 14 8 28 C9 38 20 40 31 34 Z" fill="currentColor" opacity=".9" /><path d="M32 22 C44 8 58 14 56 28 C55 38 44 40 33 34 Z" fill="currentColor" opacity=".9" /><path d="M31 34 C22 40 18 52 24 58 C28 56 31 46 32 40 C33 46 36 56 40 58 C46 52 42 40 33 34 Z" fill="currentColor" opacity=".75" /><path d="M32 18 V46" {...s} /><path d="M32 18 C30 12 26 9 22 8 M32 18 C34 12 38 9 42 8" {...s} /></g>);
    case 3: // Magpie
      return (<g><path d="M8 38 C8 24 20 16 34 18 C42 19 46 14 54 14 L50 22 C54 28 52 40 42 48 L48 58 L38 54 C26 58 8 54 8 38 Z" fill="currentColor" /><circle cx="44" cy="22" r="2.2" fill="#123" /><path d="M14 36 C22 40 32 40 40 34" {...s} stroke="rgba(0,0,0,.35)" /></g>);
    case 5: // Mole
      return (<g><ellipse cx="30" cy="38" rx="22" ry="17" fill="currentColor" /><path d="M48 32 L61 36 L49 44 Z" fill="currentColor" /><circle cx="56" cy="36" r="2.6" fill="#c97" /><circle cx="42" cy="31" r="2" fill="#123" /><path d="M10 50 L6 60 M18 54 L16 62 M26 55 L26 62" {...s} /></g>);
    case 7: // Squirrel
      return (<g><path d="M18 58 C8 50 10 34 22 30 C26 20 26 12 18 8 C32 6 40 18 36 32 C50 28 60 38 54 50 C50 58 40 60 32 56" {...s} stroke-width="5" /><ellipse cx="38" cy="46" rx="9" ry="11" fill="currentColor" /><circle cx="36" cy="30" r="7" fill="currentColor" /><path d="M32 25 L31 19 M38 25 L40 19" {...s} /></g>);
    case 9: // Owl
      return (<g><path d="M12 56 C8 36 12 16 32 14 C52 16 56 36 52 56 Z" fill="currentColor" /><path d="M14 20 L12 8 L24 15 M50 20 L52 8 L40 15" fill="currentColor" /><circle cx="23" cy="30" r="9" fill="#fff" /><circle cx="41" cy="30" r="9" fill="#fff" /><circle cx="23" cy="30" r="4.4" fill="#123" /><circle cx="41" cy="30" r="4.4" fill="#123" /><path d="M32 34 L28 42 H36 Z" fill="#f3a712" /></g>);
    default: // Stag (11)
      return (<g><path d="M24 40 C18 34 14 24 10 8 M16 28 L5 24 M14 18 L4 12 M40 40 C46 34 50 24 54 8 M48 28 L59 24 M50 18 L60 12" {...s} stroke-width="3.6" /><path d="M22 36 L42 36 L36 58 H28 Z" fill="currentColor" /><circle cx="28" cy="43" r="2" fill="#123" /><circle cx="36" cy="43" r="2" fill="#123" /><ellipse cx="32" cy="55" rx="3.6" ry="2.6" fill="#123" /></g>);
  }
}

/** A playing card face at any size (sized by its container; all text uses container units). */
export function CardFace({ c, class: cls, ...rest }: { c: CardData; class?: string } & Record<string, unknown>) {
  const m = SUIT[c.suit];
  const pw = POWER[c.rank];
  return (
    <div {...rest} class={`wf-card face ${pw ? "power" : ""} ${cls ?? ""}`} style={{ "--c1": m.c1, "--c2": m.c2, "--ink": m.ink }} role="img" aria-label={`${cardName(c)}${pw ? `, ${pw.name}` : ""}`}>
      <div class="wf-corner tl"><b>{c.rank}</b><svg viewBox="0 0 64 64" class="wf-ci"><SuitGlyph suit={c.suit} fill="#fff" /></svg></div>
      <div class="wf-corner br"><b>{c.rank}</b><svg viewBox="0 0 64 64" class="wf-ci"><SuitGlyph suit={c.suit} fill="#fff" /></svg></div>
      <div class="wf-art">
        {pw ? <svg viewBox="0 0 64 64" class="wf-pw" style={{ color: "#fff" }}><PowerGlyph rank={c.rank} /></svg> : <svg viewBox="0 0 64 64" class="wf-pw big"><SuitGlyph suit={c.suit} fill="rgba(255,255,255,.92)" /></svg>}
      </div>
      {pw && <div class="wf-pname">{pw.name}</div>}
    </div>
  );
}

export function CardBack({ class: cls, ...rest }: { class?: string } & Record<string, unknown>) {
  return (
    <div {...rest} class={`wf-card back ${cls ?? ""}`} aria-hidden="true">
      <div class="wf-back-mark">
        <svg viewBox="0 0 64 64"><g fill="#f2d9a0"><ellipse cx="32" cy="42" rx="13" ry="11" /><ellipse cx="14" cy="26" rx="6" ry="8" transform="rotate(-18 14 26)" /><ellipse cx="26" cy="15" rx="6" ry="8" transform="rotate(-6 26 15)" /><ellipse cx="40" cy="15" rx="6" ry="8" transform="rotate(6 40 15)" /><ellipse cx="52" cy="26" rx="6" ry="8" transform="rotate(18 52 26)" /></g></svg>
      </div>
    </div>
  );
}

/** A card or a back when `c` is null. */
export function Card({ c, class: cls, ...rest }: { c: CardData | null; class?: string } & Record<string, unknown>) {
  return c ? <CardFace c={c} class={cls} {...rest} /> : <CardBack class={cls} {...rest} />;
}

export function Logo({ height = 28 }: { height?: number }) {
  return (
    <span class="wf-logo" style={{ fontSize: height * 0.58 }} aria-label="The Wolf in the Woods">
      <svg viewBox="0 0 44 32" height={height} aria-hidden="true">
        <path d="M2 30 L8 14 L14 20 L22 6 L30 20 L36 14 L42 30 Z" fill="#14623a" />
        <path d="M2 30 L10 30 L6 20 Z M34 30 L42 30 L38 20 Z" fill="#0d3f25" />
        <path d="M14 22 L18 12 L22 18 L26 12 L30 22 Q22 30 14 22 Z" fill="#cfd6e4" stroke="#4a5470" stroke-width="1.2" />
        <circle cx="19" cy="20" r="1.5" fill="#f3a712" /><circle cx="25" cy="20" r="1.5" fill="#f3a712" />
        <path d="M22 22 L20.5 24.5 H23.5 Z" fill="#2a2f3f" />
      </svg>
      <span>The Wolf in the Woods</span>
    </span>
  );
}
