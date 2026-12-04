import { useEffect, useState } from "preact/hooks";
import { POWER, PowerGlyph } from "./Art";
import { HowTo } from "./HowTo";
import { setRulesOpen, useRules } from "./dock";

/** "?" button for the table header: opens a compact reminder of the odd-card powers, with the full rules one tap away. */
export function Quickref() {
  const { showDock, showModal } = useRules();
  const [full, setFull] = useState(false);
  const open = showDock || showModal;
  useEffect(() => {
    if (!showModal) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setRulesOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [showModal]);
  const close = () => { setRulesOpen(false); setFull(false); };
  const body = full ? <HowTo onClose={() => setFull(false)} /> : (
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
  );
  return (
    <>
      <button class={`btn ghost small wf-qbtn ${open ? "on" : ""}`} data-testid="rules-btn" aria-label="Card powers and rules" aria-expanded={open} onClick={() => (open ? close() : setRulesOpen(true))}>?</button>
      {showDock && (
        <aside class="wf-qdock" data-testid="rules-panel" aria-label="Card powers and rules">
          <button class="wf-qx btn ghost small" aria-label="Close rules" onClick={close}>×</button>
          {body}
          {full && <button class="btn small" style={{ marginTop: 8 }} onClick={close}>Close</button>}
        </aside>
      )}
      {showModal && (
        <div class="wf-qback" onClick={close} data-testid="rules-panel">
          <div class="wf-qsheet" role="dialog" aria-modal="true" aria-label="Card powers" onClick={(e) => e.stopPropagation()}>
            {body}
            {full && <button class="btn small" style={{ marginTop: 8 }} onClick={close}>Close</button>}
          </div>
        </div>
      )}
    </>
  );
}
