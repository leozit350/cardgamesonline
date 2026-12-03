import { RACK_SIZE, PREFIX_POINTS } from "@cgo/frame-0-engine";
import type { ComponentChildren } from "preact";
import { Tile } from "./Card";

export interface RackProps {
  /** The ten cards, slot 0 first; null = unknown (shown as card backs). */
  cards: readonly number[] | null;
  seat: number;
  size: "me" | "mini" | "res" | "ex";
  /** Length of the ascending run to light up and score (0 = none). */
  pre?: number;
  /** Show the running points on the strips of the ascending run. */
  showPts?: boolean;
  /** Slot numbers in a gutter at the left. */
  plates?: boolean;
  /** Interactive (my own rack): slots become buttons. */
  place?: { enabled: boolean; onPlace: (slot: number) => void };
  hid?: ReadonlySet<string>;
  hl?: ReadonlySet<string>;
  label: string;
  /** Extra layers rendered inside the rack's own stacking context (flying / hovering cards at their slot's level). */
  extra?: ComponentChildren;
  /** Slot dimmed while a card hovers over it. */
  dim?: number | null;
}

/**
 * A rack of overlapping cards, read from the bottom (slot 1, lowest) up to the top (slot 10, highest).
 * Each card covers most of the one above it, so every card shows a strip with its number in the corner.
 */
export function Rack({ cards, seat, size, pre = 0, showPts, plates, place, hid, hl, label, extra, dim }: RackProps) {
  const items = [];
  for (let i = 0; i < RACK_SIZE; i++) {
    const c = cards ? cards[i] ?? null : null;
    const key = `slot:${seat}:${i}`;
    const cls = `f0-rk-c ${i < pre ? "ord" : ""} ${hid?.has(key) ? "f0-hid" : ""} ${hl?.has(key) ? "hl" : ""} ${dim === i ? "f0-dim" : ""}`;
    const style = { top: `calc(${RACK_SIZE - 1 - i} * var(--step))`, zIndex: RACK_SIZE - i };
    const tile = <Tile v={c} pts={showPts && i < pre ? (i + 1) * PREFIX_POINTS : undefined} />;
    if (place) {
      items.push(
        <button
          key={i} class={`${cls} ${place.enabled ? "target" : ""}`} style={style} data-k={key} data-myslot={i} data-testid={`slot-${i}`}
          disabled={!place.enabled} onClick={() => place.onPlace(i)}
          aria-label={`Slot ${i + 1}: card ${c}${i < pre ? ", in order" : ""}${place.enabled ? ". Replace it" : ""}`}
        >{tile}</button>,
      );
    } else {
      items.push(<div key={i} class={cls} style={style} data-k={key}>{tile}</div>);
    }
  }
  return (
    <div class={`f0-rack ${size}`} role="group" aria-label={label}>
      {plates && (
        <div class="f0-rk-gut" aria-hidden="true">
          {Array.from({ length: RACK_SIZE }, (_, i) => (
            <span key={i} class={`f0-plate ${i < pre ? "ord" : ""}`} style={{ top: `calc(${RACK_SIZE - 1 - i} * var(--step))` }}>{i + 1}</span>
          ))}
        </div>
      )}
      <div class="f0-rk-stack" data-stack={seat}>{items}{extra}</div>
    </div>
  );
}
