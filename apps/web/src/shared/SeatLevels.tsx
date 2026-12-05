import "./seatLevels.css";
import { Seg } from "./Seg";

/** Per-bot difficulty helpers shared by the multi-seat games. */
export type SeatLevel = "easy" | "normal" | "hard" | "inhuman";
export const SEAT_LEVELS: SeatLevel[] = ["easy", "normal", "hard", "inhuman"];
export const SEAT_LEVEL_LABEL: Record<SeatLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong", inhuman: "Inhuman" };
const OPTIONS = SEAT_LEVELS.map((v) => ({ v, t: SEAT_LEVEL_LABEL[v] }));
const isLevel = (x: unknown): x is SeatLevel => x === "easy" || x === "normal" || x === "hard" || x === "inhuman";

/** `levels=a,b,c` (one per bot seat) wins when valid; otherwise `level=` applies to all bots. */
export function parseSeatLevels(query: URLSearchParams, bots: number): SeatLevel[] {
  const lvq = query.get("level");
  const all: SeatLevel = isLevel(lvq) ? lvq : "normal";
  const list = (query.get("levels") ?? "").split(",");
  if (list.length === bots && list.every(isLevel)) return list as SeatLevel[];
  return Array(bots).fill(all);
}

/** Query string tail (without `?`) for a solo link: `level` (first bot) plus `levels` (one per bot). */
export function seatLevelsQuery(levels: SeatLevel[]): string {
  return `level=${levels[0] ?? "normal"}&levels=${levels.join(",")}`;
}

const key = (game: string) => `${game}:soloLevels`;
/** Remembered solo choice, always `max` entries. */
export function loadSoloLevels(game: string, max = 6): SeatLevel[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key(game)) ?? "null");
    if (Array.isArray(raw) && raw.length > 0 && raw.every(isLevel)) return Array.from({ length: max }, (_, i) => raw[i] ?? raw[raw.length - 1]);
  } catch { /* storage unavailable */ }
  return Array(max).fill("normal");
}
export function saveSoloLevels(game: string, levels: SeatLevel[]) {
  try { localStorage.setItem(key(game), JSON.stringify(levels)); } catch { /* storage unavailable */ }
}

const stop = (e: Event) => e.stopPropagation(); // nameplates may be click / drop targets

/** Compact select for one bot. */
export function LevelSelect({ value, onChange, label, disabled, compact }: { value: SeatLevel; onChange: (l: SeatLevel) => void; label: string; disabled?: boolean; compact?: boolean }) {
  // Phones: a single letter (W/M/S/I) keeps nameplates readable; the full name stays in aria-label and title.
  const short = !!compact && typeof matchMedia === "function" && matchMedia("(max-width: 699px)").matches;
  return (
    <select title={SEAT_LEVEL_LABEL[value]} class={`lvl-select${compact ? " lvl-compact" : ""}`} aria-label={label} value={value} disabled={disabled} onClick={stop} onPointerDown={stop} onKeyDown={stop} onChange={(e) => onChange((e.target as HTMLSelectElement).value as SeatLevel)}>
      {SEAT_LEVELS.map((l) => <option key={l} value={l} title={SEAT_LEVEL_LABEL[l]}>{short ? SEAT_LEVEL_LABEL[l][0] : SEAT_LEVEL_LABEL[l]}</option>)}
    </select>
  );
}

/** Setup control: "All bots" shortcut plus one select per bot seat. `levels` has one entry per bot. */
export function SoloLevels({ levels, onChange }: { levels: SeatLevel[]; onChange: (l: SeatLevel[]) => void }) {
  const same = levels.every((l) => l === levels[0]);
  return (
    <div class="lvl-setup">
      <div class="row"><span>Bot difficulty</span>
        <span class="lvl-all">
          {!same && <small class="muted">Mixed</small>}
          <Seg<SeatLevel | "mixed"> label="All bots" value={same ? levels[0] : "mixed"} onChange={(v) => { if (v !== "mixed") onChange(levels.map(() => v)); }} options={OPTIONS} />
        </span>
      </div>
      {levels.length > 1 && (
        <div class="lvl-bots" role="group" aria-label="Per-bot difficulty">
          {levels.map((l, i) => (
            <label key={i} class="lvl-bot"><span>Bot {i + 1}</span>
              <LevelSelect value={l} label={`Bot ${i + 1} difficulty`} onChange={(v) => onChange(levels.map((x, j) => (j === i ? v : x)))} />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
