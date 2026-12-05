import { ASSASSINATE_COST, CORSAIR, ENVOY, FORCED_OVERTHROW_AT, INFILTRATOR, OVERTHROW_COST, SENTINEL, TREASURER } from "@cgo/insurrection-engine";
import { useEffect, useState } from "preact/hooks";
import { RoleIcon, roleName } from "./Art";
import { HowTo } from "./HowTo";
import { setRulesOpen, useRules } from "./dock";

const ROLES: { r: number; act: string; block: string }[] = [
  { r: TREASURER, act: "Tax: take 3 coins.", block: "Blocks Foreign Aid." },
  { r: INFILTRATOR, act: `Assassinate: pay ${ASSASSINATE_COST}, a player loses an influence.`, block: "" },
  { r: CORSAIR, act: "Steal: take 2 coins from a player.", block: "Blocks Steal." },
  { r: ENVOY, act: "Exchange: draw 2 from the court deck, keep as many as you hold.", block: "Blocks Steal." },
  { r: SENTINEL, act: "No action.", block: "Blocks Assassinate." },
];

/** "?" button for the table header: what each role does, docked beside the table on wide screens, with the full rules one tap away. */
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
      <h2>Roles</h2>
      <ul class="ins-qlist">
        {ROLES.map(({ r, act, block }) => (
          <li key={r}>
            <RoleIcon r={r} size={30} class="ins-qico" />
            <span><b>{roleName(r)}.</b> {act}{block && <> <i>{block}</i></>}</span>
          </li>
        ))}
      </ul>
      <h2>Anyone</h2>
      <ul class="ins-qlist plain">
        <li><span><b>Income</b>: take 1 coin. Cannot be stopped.</span></li>
        <li><span><b>Foreign Aid</b>: take 2 coins. A Treasurer can block it.</span></li>
        <li><span><b>Overthrow</b>: pay {OVERTHROW_COST}, a player loses an influence. Cannot be stopped. Required at {FORCED_OVERTHROW_AT}+ coins.</span></li>
      </ul>
      <p class="ins-qfoot">Any claim can be challenged. A wrong challenger loses an influence; a caught bluffer loses one instead. The court deck has 3 of each role.</p>
      <div class="ins-qrow"><button class="btn ghost small" onClick={() => setFull(true)}>Full rules</button><button class="btn small" onClick={close}>Close</button></div>
    </>
  );
  return (
    <>
      <button class={`btn ghost small ins-qbtn ${open ? "on" : ""}`} data-testid="rules-btn" aria-label="Role reference and rules" aria-expanded={open} onClick={() => (open ? close() : setRulesOpen(true))}>?</button>
      {showDock && (
        <aside class="ins-qdock" data-testid="rules-panel" aria-label="Role reference and rules">
          <button class="ins-qx btn ghost small" aria-label="Close rules" onClick={close}>×</button>
          {body}
          {full && <button class="btn small" style={{ marginTop: 8 }} onClick={close}>Close</button>}
        </aside>
      )}
      {showModal && (
        <div class="ins-qback" onClick={close} data-testid="rules-panel">
          <div class="ins-qsheet" role="dialog" aria-modal="true" aria-label="Role reference" onClick={(e) => e.stopPropagation()}>
            {body}
            {full && <button class="btn small" style={{ marginTop: 8 }} onClick={close}>Close</button>}
          </div>
        </div>
      )}
    </>
  );
}
