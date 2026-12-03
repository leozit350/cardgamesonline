import { useEffect, useState } from "preact/hooks";
import { POWER, PowerGlyph } from "./Art";
import { HowTo } from "./HowTo";

/** "?" button for the table header: opens a compact reminder of the odd-card powers, with the full rules one tap away. */
export function Quickref() {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const close = () => { setOpen(false); setFull(false); };
  return (
    <>
      <button class="btn ghost small wf-qbtn" data-testid="rules-btn" aria-label="Card powers and rules" aria-haspopup="dialog" onClick={() => setOpen(true)}>?</button>
      {open && (
        <div class="wf-qback" onClick={close} data-testid="rules-panel">
          <div class="wf-qsheet" role="dialog" aria-modal="true" aria-label="Card powers" onClick={(e) => e.stopPropagation()}>
            {full ? <HowTo onClose={() => setFull(false)} /> : (
              <>
                <h2>Odd cards</h2>
                <ul class="wf-qlist">
                  {[1, 3, 5, 7, 9, 11].map((r) => (
                    <li key={r}>
                      <span class="wf-qnum">{r}</span>
                      <svg viewBox="0 0 64 64" class="wf-qico" aria-hidden="true"><PowerGlyph rank={r} /></svg>
                      <span><b>{POWER[r].name}.</b> {POWER[r].text}</span>
                    </li>
                  ))}
                </ul>
                <p class="wf-qfoot">Trump is the decree suit. Round scoring: 0–3 tricks 6, 4: 1, 5: 2, 6: 3, 7–9: 6, 10+: 0.</p>
                <div class="wf-qrow"><button class="btn ghost small" onClick={() => setFull(true)}>Full rules</button><button class="btn small" onClick={close}>Close</button></div>
              </>
            )}
            {full && <button class="btn small" style={{ marginTop: 8 }} onClick={close}>Close</button>}
          </div>
        </div>
      )}
    </>
  );
}
