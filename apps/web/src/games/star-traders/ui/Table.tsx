import {
  BUILD_COSTS, BUILD_NAMES, ITEM_NAMES, LAB_CAP, MODULES, MODULE_DEFS, MODULE_FX, PIRATE_TOLL, RESOURCES, SPECIAL_CARDS, STATION_VISITS, TARGET_PLANETS, WIN_VP,
  buildError, cardDef, dockOptions, missionDef, missionPayable, prices, quoteTrade, room, tradeItems, tradeLimit,
  type Action, type BotLevel, type BuildKind, type Cost, type Deal, type GameEvent, type Item, type ModuleId, type PlayerView, type SeatView,
} from "@cgo/star-traders-engine";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import type { OnlineGame } from "../game/online";
import { useRerender } from "../../../shared/hooks";
import { Card, CardBack, Die, ItemIcon, Logo, ModuleTile, Shake, Star, cardTitle } from "./Art";
import { Presence, Spectating } from "./Presence";
import { HowTo } from "./HowTo";

const LEVEL_LABEL: Record<BotLevel, string> = { easy: "Weak", normal: "Medium", hard: "Strong" };
type NameOf = (seat: number, you?: boolean) => string;

function useCtrl(ctrl: GameController): number {
  const [bump, n] = useRerender();
  useEffect(() => { const un = ctrl.subscribe(bump); bump(); return un; }, [ctrl, bump]);
  return n;
}

const iname = (i: Item | string) => (i in ITEM_NAMES ? ITEM_NAMES[i as Item] : i);

function CostList({ cost }: { cost: Cost }) {
  return (
    <span class="st-cost">
      {(Object.entries(cost) as [Item | "credits", number][]).filter(([, n]) => n).map(([k, n]) => (
        <span key={k} class="st-ci">{n > 1 && <b>{n}</b>}<ItemIcon item={k} size={15} /></span>
      ))}
    </span>
  );
}

function describe(e: GameEvent, nameOf: NameOf, me: number | null): string | null {
  const w = (s: number) => nameOf(s);
  const v = (s: number, a: string, b: string) => (s === me ? a : b);
  switch (e.type) {
    case "start": return `${w(e.startSeat)} ${v(e.startSeat, "start", "starts")} the game.`;
    case "modulesRevealed": return "Both captains have chosen their modules.";
    case "turnStart": return `${w(e.seat)} rolled ${e.die}: speed ${e.speed}, ${e.maxActions} actions.`;
    case "produce": return `${w(e.seat)} ${v(e.seat, "get", "gets")} 1 ${iname(e.item)}${e.source === "colony" ? "" : e.source === "science" ? " (Lab Wing)" : " (Fabricator)"}${e.lost ? ", but there is no room" : ""}.`;
    case "explore": return `${w(e.seat)} ${v(e.seat, "fly", "flies")} into sector ${e.sector + 1}.`;
    case "navigate": return `${w(e.seat)} ${v(e.seat, "check", "checks")} the star charts (${e.top} on top, ${e.bottom} to the bottom).`;
    case "reveal": return `Found: ${cardDef(e.card).name}.`;
    case "pirateAppears": return "Pirates! They want " + PIRATE_TOLL + " credits.";
    case "pay": return `${w(e.seat)} ${v(e.seat, "pay", "pays")} ${cardDef(e.pirate).name} ${e.credits} credits.`;
    case "combat": {
      const p = cardDef(e.pirate);
      const pc = p.kind === "pirate" ? p.cannons : 0;
      return `${w(e.seat)} ${v(e.seat, "fight", "fights")} ${p.name}: ${e.myBase}+${e.myRoll} vs ${pc}+${e.pirateRoll}, ${e.win ? "victory!" : "defeat."}`;
    }
    case "reward": return `${w(e.seat)} ${v(e.seat, "take", "takes")} 1 ${iname(e.item)} as a reward.`;
    case "damage": return `${w(e.seat)} ${v(e.seat, "lose", "loses")} ${e.part === "module" ? MODULE_DEFS[e.target as ModuleId]?.name ?? "a module" : e.target === "l2" ? `a level 2 ${e.part} (now level 1)` : `a ${e.part}`}.`;
    case "replace": return e.card === null ? null : `${cardDef(e.card).name} comes in from the reserve.`;
    case "trade": {
      const parts = e.deals.map((d) => `${d.n > 0 ? "buy" : "sell"} ${Math.abs(d.n)} ${iname(d.item)}`).join(", ");
      return `${w(e.seat)} ${v(e.seat, "trade", "trades")} at ${cardDef(e.card).name}: ${parts} (${e.credits >= 0 ? "+" : ""}${e.credits} credits).`;
    }
    case "station": return `${w(e.seat)} ${v(e.seat, "build", "builds")} a trade station at ${cardDef(e.card).name}.`;
    case "colonize": return `${w(e.seat)} ${v(e.seat, "found", "founds")} a colony on ${cardDef(e.card).name}.`;
    case "mission": return `${w(e.seat)} ${v(e.seat, "complete", "completes")} mission ${e.mission} at ${TARGET_PLANETS[e.planet]}.`;
    case "flightEnd": return `${e.seat === me ? "Your" : `${w(e.seat)}'s`} flight ends${e.reason === "voluntary" ? " (by choice)" : e.reason === "actions" ? " (no actions left)" : e.reason === "pirate" ? " (beaten by pirates)" : ""}.`;
    case "build": return `${w(e.seat)} ${v(e.seat, "build", "builds")} ${e.module ? `${e.what === "moduleUp" ? "level 2 " : ""}${MODULE_DEFS[e.module].name}` : BUILD_NAMES[e.what].toLowerCase()}.`;
    case "dock": return `${w(e.seat)} ${v(e.seat, "buy", "buys")} 1 ${iname(e.item)} from ${w(e.from)} for ${e.credits} credits.`;
    case "special": return e.holder === null ? `Nobody holds the ${e.card === "friend" ? SPECIAL_CARDS.friend.name : SPECIAL_CARDS.hero.name} card now.` : `${w(e.holder)} ${v(e.holder, "take", "takes")} the ${e.card === "friend" ? SPECIAL_CARDS.friend.name : SPECIAL_CARDS.hero.name} card.`;
    case "endTurn": return null;
    case "gameOver": return e.winner === null ? "The game ends in a draw." : `${w(e.winner)} ${v(e.winner, "win", "wins")} with ${e.vp[e.winner]} VP!`;
    default: return null;
  }
}

// ---------------------------------------------------------------- ship panel

function Ship({ s, v, name, mine, active }: { s: SeatView; v: PlayerView; name: string; mine: boolean; active: boolean }) {
  const [open, setOpen] = useState(mine);
  const special = (v.friendHolder === s.seat ? 1 : 0) + (v.heroHolder === s.seat ? 1 : 0);
  return (
    <section class={`st-ship ${mine ? "mine" : "opp"} ${active ? "active" : ""}`} data-testid={mine ? "my-ship" : "opp-ship"} aria-label={`${name}'s starship`}>
      <header class="st-ship-h">
        <b class="st-ship-name">{name}</b>
        <span class="st-vpbig" title="Victory points" data-testid={`vp-${s.seat}`}>{s.vp}<small>/{WIN_VP} VP</small></span>
        <span class="st-cr" title="Credits"><ItemIcon item="credits" size={18} /><b>{s.credits}</b></span>
        <span class="st-tag" title="Friendship icons"><Shake />{s.friendship}{v.friendHolder === s.seat && <em title={SPECIAL_CARDS.friend.name}>Envoy</em>}</span>
        <span class="st-tag" title="Fame"><Star />{s.fame}{v.heroHolder === s.seat && <em title={SPECIAL_CARDS.hero.name}>Hero</em>}</span>
        {!mine && <button class="btn small ghost st-more" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Less" : "More"}</button>}
      </header>
      <div class="st-cargo">
        {RESOURCES.map((r) => <span key={r} class="st-res" title={`${ITEM_NAMES[r]}: ${s.res[r]} of ${s.cap}`}><ItemIcon item={r} size={18} /><b>{s.res[r]}</b><small>/{s.cap}</small></span>)}
        <span class="st-res" title={`tech: ${s.tech} of ${LAB_CAP}`}><ItemIcon item="tech" size={18} /><b>{s.tech}</b><small>/{LAB_CAP}</small></span>
      </div>
      <div class="st-parts">
        <span title="Boosters (flight speed)">Boosters {s.boosters.length ? s.boosters.map((b, i) => <i key={i} class={`st-pip b${b}`}>{b}</i>) : <i class="st-none">none</i>}</span>
        <span title="Cannons (combat strength)">Cannons {s.cannons.length ? s.cannons.map((b, i) => <i key={i} class={`st-pip c${b}`}>{b}</i>) : <i class="st-none">none</i>}</span>
        <span title="Ships in the hangar">Hangar {Array.from({ length: s.hangar.colony }, (_, i) => <i key={"c" + i} class="st-shipico col" title="colony ship">C</i>)}{Array.from({ length: s.hangar.trade }, (_, i) => <i key={"t" + i} class="st-shipico trd" title="trade ship">T</i>)}{s.hangar.colony + s.hangar.trade === 0 && <i class="st-none">empty</i>}</span>
      </div>
      <div class="st-mods">{MODULES.map((m) => <ModuleTile key={m} m={m} level={s.modules[m]} hidden={s.modulesHidden} />)}</div>
      {open && (
        <div class="st-area">
          <div class="st-area-row"><span class="st-lbl">Colonies</span><div class="st-minis">{s.colonies.map((id) => <Card key={id} id={id} small />)}</div></div>
          {s.stations.length > 0 && <div class="st-area-row"><span class="st-lbl">Trade stations</span><div class="st-minis">{s.stations.map((id) => <Card key={id} id={id} small dim={mine && v.visited.includes(id)} />)}</div></div>}
          {(s.missions.length > 0 || s.pirates.length > 0 || special > 0) && (
            <div class="st-area-row"><span class="st-lbl">Trophies</span><div class="st-minis">
              {s.missions.map((m) => <MissionCard key={m} id={m} small />)}
              {s.pirates.map((id) => <Card key={id} id={id} small />)}
            </div></div>
          )}
        </div>
      )}
    </section>
  );
}

function rewardText(id: number): string {
  const r = missionDef(id).reward;
  const out: string[] = [];
  if (r.vp) out.push(`${r.vp} VP`);
  if (r.credits) out.push(`${r.credits} credits`);
  if (r.choice) out.push(`${r.choice} resource of choice`);
  if (r.friendship) out.push(`${r.friendship} friendship`);
  if (r.fame) out.push(`${r.fame} fame`);
  return out.join(" + ");
}

function MissionCard({ id, small, locked, payable, onClick }: { id: number; small?: boolean; locked?: boolean; payable?: boolean; onClick?: () => void }) {
  const m = missionDef(id);
  const Tag = onClick ? "button" : "div";
  return (
    <Tag class={`st-mission ${small ? "small" : ""} ${payable ? "ok" : ""} ${locked ? "locked" : ""}`} onClick={onClick} title={`Mission ${id} at ${TARGET_PLANETS[m.planet]}: pay ${Object.entries(m.cost).map(([k, n]) => `${n} ${iname(k)}`).join(", ")}; reward ${rewardText(id)}`} data-testid={`mission-${id}`}>
      <span class="st-mnum">#{id}</span>
      <b class="st-mplanet">{TARGET_PLANETS[m.planet]}</b>
      {!small && <CostList cost={m.cost} />}
      <span class="st-mrew">{m.reward.vp ? <span class="st-vp">{m.reward.vp}</span> : null}{m.reward.credits ? <span class="st-ci"><b>{m.reward.credits}</b><ItemIcon item="credits" size={13} /></span> : null}{m.reward.choice ? <span class="st-any">+1</span> : null}{m.reward.friendship ? <Shake /> : null}{m.reward.fame ? <span class="st-fame"><Star />{m.reward.fame}</span> : null}</span>
    </Tag>
  );
}

// ---------------------------------------------------------------- trade box

function TradeBox({ s, cardId, onTrade, label }: { s: SeatView; cardId: number; onTrade: (deals: Deal[]) => void; label: string }) {
  const card = cardDef(cardId);
  const items = tradeItems(card);
  const [q, setQ] = useState<Record<string, number>>({});
  const deals: Deal[] = items.filter((it) => q[it]).map((it) => ({ item: it, n: q[it] }));
  let quote: { credits: number } | null = null, err = "";
  if (deals.length) { try { quote = quoteTrade(s, card, deals); } catch (e) { err = e instanceof Error ? e.message : "not allowed"; } }
  const lim = tradeLimit(card);
  const step = (it: Item, d: number) => {
    const next = (q[it] ?? 0) + d;
    const n = { ...q, [it]: next };
    if (card.kind === "trade" || lim === 1) for (const k of Object.keys(n)) if (k !== it) n[k] = 0;
    setQ(n);
  };
  return (
    <div class="st-tradebox" data-testid="tradebox">
      <div class="st-trows">
        {items.map((it) => {
          const p = prices(s, card, it);
          const n = q[it] ?? 0;
          const canMinus = p.sell !== null && (n > 0 || -(n - 1) <= (it === "tech" ? s.tech : s.res[it as (typeof RESOURCES)[number]]));
          const canPlus = p.buy !== null && (n < 0 || room(s, it) > n);
          return (
            <div key={it} class="st-trow">
              <ItemIcon item={it} size={20} />
              <span class="st-tprice">{p.buy !== null && <>buy {p.buy}</>}{p.buy !== null && p.sell !== null && " · "}{p.sell !== null && <>sell {p.sell}</>}</span>
              <button class="btn small" disabled={!canMinus} onClick={() => step(it, -1)} aria-label={`sell one more ${iname(it)}`}>−</button>
              <b class={`st-tq ${n > 0 ? "buy" : n < 0 ? "sell" : ""}`}>{n > 0 ? `+${n}` : n}</b>
              <button class="btn small" disabled={!canPlus} onClick={() => step(it, 1)} aria-label={`buy one more ${iname(it)}`}>+</button>
            </div>
          );
        })}
      </div>
      <div class="st-tfoot">
        <span class="muted">{lim < 99 ? `up to ${lim} per visit` : "as many as you can store or hold"}</span>
        {quote && <span class={quote.credits >= 0 ? "st-plus" : "st-minus"}>{quote.credits >= 0 ? "+" : ""}{quote.credits} credits</span>}
        {err && <span class="error">{err}</span>}
        <button class="btn primary small" data-testid="do-trade" disabled={!quote} onClick={() => { onTrade(deals); setQ({}); }}>{label}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- action panel

function BuildMenu({ s, v, seat, send }: { s: SeatView; v: PlayerView; seat: number; send: (a: Action) => void }) {
  const plain: BuildKind[] = ["colonyShip", "tradeShip", "booster", "boosterUp", "cannon", "cannonUp"];
  return (
    <div class="st-build">
      <h4>Build</h4>
      <div class="st-blist">
        {plain.map((k) => {
          const err = buildError(s, k, undefined, v.l2, seat);
          return <button key={k} class="st-bitem" disabled={!!err} title={err ?? `Build ${BUILD_NAMES[k].toLowerCase()}`} data-testid={`build-${k}`} onClick={() => send({ type: "build", what: k })}><span>{BUILD_NAMES[k]}</span><CostList cost={BUILD_COSTS[k]} /></button>;
        })}
      </div>
      <div class="st-blist">
        {MODULES.map((m) => {
          const lv = s.modules[m];
          if (lv >= 2) return null;
          const what: BuildKind = lv === 0 ? "module" : "moduleUp";
          const err = buildError(s, what, m, v.l2, seat);
          const taken = lv === 1 && v.l2[m] !== null && v.l2[m] !== seat;
          return <button key={m} class="st-bitem" disabled={!!err} title={err ?? MODULE_DEFS[m].text[lv + 1]} data-testid={`build-${what}-${m}`} onClick={() => send({ type: "build", what, module: m })}><span>{lv === 0 ? "" : "Upgrade "}{MODULE_DEFS[m].name}{lv === 1 && <em> +1 VP</em>}{taken && <em> (taken)</em>}</span><CostList cost={BUILD_COSTS[what]} /></button>;
        })}
      </div>
    </div>
  );
}

function Navigate({ cards, send }: { cards: number[]; send: (a: Action) => void }) {
  const [order, setOrder] = useState<number[]>(cards);
  const [bottom, setBottom] = useState<Set<number>>(new Set());
  useEffect(() => { setOrder(cards); setBottom(new Set()); }, [cards.join()]);
  const move = (i: number, d: number) => { const o = order.slice(); const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; setOrder(o); };
  return (
    <div class="st-nav">
      <p>Star Charts: the top {cards.length} cards of this sector. Order them (left is drawn first) and send any to the bottom.</p>
      <div class="st-navrow">
        {order.map((id, i) => (
          <div key={id} class={`st-navc ${bottom.has(id) ? "down" : ""}`}>
            <Card id={id} />
            <div class="st-navb">
              <button class="btn small ghost" aria-label="earlier" onClick={() => move(i, -1)} disabled={i === 0}>◀</button>
              <button class="btn small" onClick={() => { const b = new Set(bottom); if (b.has(id)) b.delete(id); else b.add(id); setBottom(b); }}>{bottom.has(id) ? "Bottom" : "Top"}</button>
              <button class="btn small ghost" aria-label="later" onClick={() => move(i, 1)} disabled={i === order.length - 1}>▶</button>
            </div>
          </div>
        ))}
      </div>
      <button class="btn primary" data-testid="nav-go" onClick={() => send({ type: "navigate", top: order.filter((x) => !bottom.has(x)), bottom: order.filter((x) => bottom.has(x)) })}>Start the flight</button>
    </div>
  );
}

function Actions({ v, me, send, nameOf }: { v: PlayerView; me: number; send: (a: Action) => void; nameOf: NameOf }) {
  const s = v.seats[me];
  const [picked, setPicked] = useState<ModuleId[]>([]);
  const [station, setStation] = useState<number | null>(null);
  const f = v.flight;
  if (v.turn !== me) return <p class="st-wait">Waiting for {nameOf(v.turn, false)}…</p>;
  switch (v.step) {
    case "setup":
      return (
        <div class="st-act">
          <p><b>Choose 2 starting modules.</b> Your choice stays secret until both captains have chosen.</p>
          <div class="st-modpick">{MODULES.map((m) => <div key={m} class="st-modopt"><ModuleTile m={m} level={1} selected={picked.includes(m)} onClick={() => setPicked(picked.includes(m) ? picked.filter((x) => x !== m) : [...picked.slice(-1), m])} /><small>{MODULE_DEFS[m].text[1]}</small></div>)}</div>
          <button class="btn primary" data-testid="choose-modules" disabled={picked.length !== 2} onClick={() => send({ type: "chooseModules", modules: picked })}>Confirm modules</button>
        </div>
      );
    case "produce":
      return (
        <div class="st-act"><p><b>Pick the colony that produces this turn.</b></p>
          <div class="btn-row">{v.produceOptions.map((id) => { const c = cardDef(id); return <button key={id} class="btn" onClick={() => send({ type: "produce", colony: id })}>{c.name}: 1 {c.kind === "colony" ? ITEM_NAMES[c.resource] : ""}</button>; })}</div>
        </div>
      );
    case "explore":
      return <div class="st-act"><p><b>Pick a sector to explore</b> (tap a stack above). Flight speed {s.boosters.reduce((a, b) => a + b, 0) + (v.die ?? 0)}, {MODULE_FX.actions[s.modules.command]} actions.</p>
        <div class="btn-row">{v.sectors.map((sec, i) => <button key={i} class="btn" data-testid={`explore-${i}`} disabled={sec.size === 0} onClick={() => send({ type: "explore", sector: i })}>Sector {i + 1}</button>)}</div></div>;
    case "navigate":
      return <div class="st-act"><Navigate cards={f?.peek ?? []} send={send} /></div>;
    case "pirate":
      return (
        <div class="st-act st-pirate-act">
          <p><b>Pirates block your way!</b> Pay {PIRATE_TOLL} credits, or fight: your cannons {s.cannons.reduce((a, b) => a + b, 0)} + a blue die against theirs (unknown until you decide). You win ties.</p>
          <div class="btn-row">
            <button class="btn" data-testid="pay" disabled={s.credits < PIRATE_TOLL} onClick={() => send({ type: "pay" })}>Pay {PIRATE_TOLL} credits</button>
            <button class="btn primary" data-testid="fight" onClick={() => send({ type: "fight" })}>Fight</button>
          </div>
        </div>
      );
    case "reward":
      return <div class="st-act"><p><b>Take one resource of your choice.</b></p><div class="btn-row">{RESOURCES.map((r) => <button key={r} class="btn" data-testid={`reward-${r}`} disabled={room(s, r) <= 0} onClick={() => send({ type: "reward", item: r })}><ItemIcon item={r} /> {ITEM_NAMES[r]}</button>)}</div></div>;
    case "damage":
      return <div class="st-act"><p><b>The pirates hit your ship. What do you lose?</b></p><div class="btn-row">{(v.damage?.options ?? []).map((t) => <button key={t} class="btn" onClick={() => send({ type: "damage", target: t })}>{v.damage!.part === "module" ? `${MODULE_DEFS[t as ModuleId].name}${s.modules[t as ModuleId] === 2 ? " (back to level 1)" : ""}` : t === "l1" ? `Remove a level 1 ${v.damage!.part}` : `Downgrade a level 2 ${v.damage!.part}`}</button>)}</div></div>;
    case "card": {
      const e = f!.path[f!.path.length - 1];
      const c = e && e.card !== null ? cardDef(e.card) : null;
      const left = Math.min(f!.speed - f!.revealed, f!.left);
      const canAct = c && !e.acted;
      const missions = c && c.kind === "target" && !e.acted ? v.missions.filter((m) => missionDef(m).planet === c.planet) : [];
      return (
        <div class="st-act">
          <p>{c ? <><b>{c.name}</b>: {cardTitle(c)}.</> : "Nothing here."} <span class="muted">Actions {f!.actions}/{f!.maxActions} · {left} card{left === 1 ? "" : "s"} left.</span></p>
          {canAct && c!.kind === "colony" && <button class="btn primary" data-testid="colonize" disabled={s.hangar.colony < 1} onClick={() => send({ type: "colonize" })}>Found a colony{s.hangar.colony < 1 ? " (no colony ship)" : ""}</button>}
          {canAct && (c!.kind === "trade" || c!.kind === "outpost" || c!.kind === "embassy") && c!.station && <button class="btn primary" data-testid="station" disabled={s.hangar.trade < 1} onClick={() => send({ type: "station" })}>Build a trade station{s.hangar.trade < 1 ? " (no trade ship)" : ""}</button>}
          {canAct && (c!.kind === "trade" || c!.kind === "outpost") && <TradeBox key={e.card} s={s} cardId={e.card as number} label="Trade (1 action)" onTrade={(deals) => send({ type: "trade", deals })} />}
          {missions.length > 0 && <div class="st-mrow">{missions.map((m) => { const ok = missionPayable(s, m) && !f!.locked.includes(m); return <div key={m} class="st-mopt"><MissionCard id={m} payable={ok} locked={f!.locked.includes(m)} /><button class="btn small primary" data-testid={`do-mission-${m}`} disabled={!ok} onClick={() => send({ type: "mission", mission: m })}>Complete</button></div>; })}</div>}
          <div class="btn-row">
            <button class="btn" data-testid="next" onClick={() => send({ type: "next" })}>{left > 0 ? "Next card" : "Finish flight"}</button>
            <button class="btn ghost" data-testid="end-flight" onClick={() => send({ type: "endFlight" })}>End flight</button>
          </div>
        </div>
      );
    }
    case "trade": {
      const visitsLeft = STATION_VISITS - v.visited.length;
      const dock = dockOptions(v, me);
      return (
        <div class="st-act">
          <p><b>Trade and build.</b> <span class="muted">Station visits left: {visitsLeft}.</span></p>
          {s.stations.length > 0 && (
            <div class="st-stations">
              {s.stations.map((id) => {
                const c = cardDef(id);
                const usable = (c.kind === "trade" || c.kind === "outpost") && !v.visited.includes(id) && visitsLeft > 0;
                return <button key={id} class={`st-stbtn ${station === id ? "on" : ""}`} disabled={!usable} onClick={() => setStation(station === id ? null : id)}><Card id={id} small dim={!usable} /></button>;
              })}
            </div>
          )}
          {station !== null && !v.visited.includes(station) && <TradeBox key={station} s={s} cardId={station} label="Trade here" onTrade={(deals) => { send({ type: "stationTrade", card: station, deals }); setStation(null); }} />}
          {s.modules.dock > 0 && <div class="st-dock"><span>Freight Bay ({MODULE_FX.dockUses[s.modules.dock] - v.docked} left): buy from {nameOf(1 - me, false)} for {MODULE_FX.dockPrice}</span>{RESOURCES.map((r) => <button key={r} class="btn small" disabled={!dock.some((a) => a.type === "dock" && a.item === r)} onClick={() => send({ type: "dock", item: r })}><ItemIcon item={r} /></button>)}</div>}
          <BuildMenu s={s} v={v} seat={me} send={send} />
          <div class="btn-row"><button class="btn primary big" data-testid="end-turn" onClick={() => send({ type: "endTurn" })}>End turn</button></div>
        </div>
      );
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------- table

export function Table({ ctrl, onLeave }: { ctrl: GameController; onLeave: () => void }) {
  const tick = useCtrl(ctrl);
  const [log, setLog] = useState<{ k: number; t: string }[]>([]);
  const [rollKey, setRollKey] = useState(0);
  const [how, setHow] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const v = ctrl.view;
  const names = ctrl.seats;
  const me = v?.viewer ?? null;
  const nameOf: NameOf = (seat, you = true) => (you && seat === me ? "You" : names[seat]?.name ?? `Captain ${seat + 1}`);

  useEffect(() => {
    const added: string[] = [];
    let rolled = false;
    while (ctrl.queue.length) {
      const u = ctrl.queue.shift()!;
      for (const e of u.events) {
        if (e.type === "turnStart") rolled = true;
        const t = describe(e, nameOf, u.view.viewer);
        if (t) added.push(t);
      }
    }
    if (rolled) setRollKey((k) => k + 1);
    if (added.length) setLog((l) => [...l, ...added.map((t, i) => ({ k: Date.now() + i + Math.random(), t }))].slice(-60));
  }, [tick]);

  const send = (a: Action) => { ctrl.send(a); };
  const order = useMemo(() => (me === null ? [1, 0] : [1 - me, me]), [me]);
  if (!v) return <div class="st st-page"><main class="screen center"><Logo /><p class="muted">Loading…</p></main></div>;
  const online = ctrl.kind === "online" ? (ctrl as OnlineGame) : null;
  const f = v.flight;
  const active = v.turn;
  const status = v.phase === "gameOver" ? "Game over" : v.phase === "setup" ? "Choosing modules" : `${nameOf(active)} ${active === me ? "are" : "is"} on turn`;
  const lastLines = log.slice(-4);

  return (
    <div class="st st-page st-table">
      <header class="st-bar">
        <button class="btn ghost small" onClick={onLeave}>Leave</button>
        <Logo height={28} />
        <span class="st-status" data-testid="status" aria-live="polite">{status}</span>
        {ctrl.botLevel && (ctrl.setLevel
          ? <label class="st-lv">Bot <select value={ctrl.botLevel} onChange={(e) => ctrl.setLevel!((e.target as HTMLSelectElement).value as BotLevel)}>{(["easy", "normal", "hard"] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select></label>
          : <span class="muted st-lv">Bot: {LEVEL_LABEL[ctrl.botLevel]}</span>)}
        <button class="btn ghost small" onClick={() => setHow(true)}>Rules</button>
      </header>
      {online && <Presence ctrl={online} />}
      {!ctrl.connected && <p class="hint center-text">Reconnecting…</p>}

      <div class="st-grid">
        <div class="st-opp">{order.slice(0, 1).map((i) => <Ship key={i} s={v.seats[i]} v={v} name={nameOf(i, false)} mine={false} active={active === i} />)}</div>

        <section class="st-board" aria-label="Space sectors">
          <div class="st-sectors">
            {v.sectors.map((sec, i) => {
              const flying = f?.sector === i;
              const pick = v.step === "explore" && active === me;
              return (
                <button key={i} class={`st-sector ${flying ? "flying" : ""} ${pick ? "pick" : ""}`} disabled={!pick || sec.size === 0} data-testid={`sector-${i}`} onClick={() => send({ type: "explore", sector: i })} aria-label={`Sector ${i + 1}, ${sec.size} cards`}>
                  <CardBack n={flying ? f!.left : sec.size} />
                  <span class="st-secname">Sector {i + 1}</span>
                  {sec.known.length > 0 && <span class="st-known" title={`Seen in this sector: ${sec.known.map((id) => cardDef(id).name).join(", ")}`}>{sec.known.slice(0, 9).map((id) => <i key={id} class={`k-${cardDef(id).kind}`} />)}</span>}
                </button>
              );
            })}
            <div class="st-decks">
              <span title="Reserve deck">Reserve <b>{v.reserveSize}</b></span>
              <span title="Mission deck">Missions <b>{v.missionDeckSize}</b></span>
              <span class="st-dice" title="Orange die">{v.die !== null && <Die key={rollKey} v={v.die} rolling />}</span>
            </div>
          </div>
          <div class="st-missions" aria-label="Open missions">
            {v.missions.map((m) => <MissionCard key={m} id={m} payable={me !== null && missionPayable(v.seats[me], m)} locked={!!f?.locked.includes(m)} />)}
          </div>
          <div class="st-flight" aria-label="Flight path" data-testid="flight">
            {f ? (
              <>
                <span class="st-flabel">{nameOf(active)} · sector {f.sector + 1} · speed {f.revealed}/{f.speed} · actions {f.actions}/{f.maxActions}</span>
                <div class="st-path">
                  {f.path.map((e, i) => e.card === null ? <div key={i} class="st-card gone" /> : <Card key={`${i}-${e.card}`} id={e.card} class={`st-in ${e.acted ? "acted" : ""} ${e.reserve ? "reserve" : ""}`} />)}
                  {f.piratePending && (f.pirate !== null ? <Card id={f.pirate} class="st-in st-pend" /> : <div class="st-card back st-in st-pend pirate-q"><b>?</b><span>Pirates</span></div>)}
                  {active === me && v.step !== "navigate" && f.peek.map((id, i) => <Card key={"p" + i} id={id} class="st-peek" />)}
                </div>
              </>
            ) : v.lastCombat && v.step === "trade" ? null : <span class="st-flabel muted">{v.phase === "setup" ? "Both captains pick their starting modules." : v.step === "trade" ? `${nameOf(active)} ${active === me ? "are" : "is"} trading and building.` : "No flight in progress."}</span>}
            {v.lastCombat && (
              <div class={`st-combat ${v.lastCombat.win ? "win" : "lose"}`} key={`${v.lastCombat.pirate}-${v.lastCombat.myRoll}-${v.lastCombat.pirateRoll}`} data-testid="combat">
                <span>{nameOf(active)} {v.lastCombat.myBase}+</span><Die v={v.lastCombat.myRoll} color="blue" rolling />
                <span>vs {(() => { const p = cardDef(v.lastCombat.pirate); return p.kind === "pirate" ? p.cannons : 0; })()}+</span><Die v={v.lastCombat.pirateRoll} color="blue" rolling />
                <b>{v.lastCombat.win ? "Victory" : "Defeat"}</b>
              </div>
            )}
          </div>
          {me !== null && v.phase !== "gameOver" && <Actions v={v} me={me} send={send} nameOf={nameOf} />}
          {me === null && <Spectating ctrl={ctrl} totals={Object.fromEntries(v.seats.map((s) => [s.seat, s.vp]))} />}
          {ctrl.lastError && <p class="error" role="alert">{ctrl.lastError}</p>}
          <div class="st-log" aria-live="polite">
            {(showLog ? log : lastLines).map((l) => <p key={l.k}>{l.t}</p>)}
            {log.length > 4 && <button class="link" onClick={() => setShowLog(!showLog)}>{showLog ? "Show less" : "Show full log"}</button>}
          </div>
        </section>

        <div class="st-me">{order.slice(1).map((i) => <Ship key={i} s={v.seats[i]} v={v} name={nameOf(i, false) + (i === me ? " (you)" : "")} mine={i === me} active={active === i} />)}</div>
      </div>

      {v.phase === "gameOver" && (
        <div class="st-overlay" role="dialog" aria-modal="true" aria-label="Game over" data-testid="game-over">
          <div class="st-panel">
            <h2>{v.winner === null ? "A draw" : v.winner === me ? "You win!" : `${nameOf(v.winner)} wins`}</h2>
            <table class="st-score">
              <thead><tr><th>Captain</th><th>VP</th><th>Colonies</th><th>Missions</th><th>Level 2</th><th>Cards</th></tr></thead>
              <tbody>{v.seats.map((s) => (
                <tr key={s.seat} class={s.seat === v.winner ? "win" : ""}>
                  <td>{nameOf(s.seat, false)}</td><td><b>{s.vp}</b></td><td>{s.colonies.length}</td>
                  <td>{s.missions.reduce((a, m) => a + (missionDef(m).reward.vp ?? 0), 0)}</td>
                  <td>{MODULES.filter((m) => s.modules[m] === 2).length}</td>
                  <td>{(v.friendHolder === s.seat ? 1 : 0) + (v.heroHolder === s.seat ? 1 : 0)}</td>
                </tr>
              ))}</tbody>
            </table>
            <div class="btn-row">
              {me !== null && <button class="btn primary" data-testid="rematch" onClick={() => ctrl.rematch()}>Rematch</button>}
              <button class="btn" onClick={onLeave}>Home</button>
            </div>
          </div>
        </div>
      )}
      {how && <div class="st-overlay" role="dialog" aria-modal="true" aria-label="Rules" onClick={(e) => { if (e.target === e.currentTarget) setHow(false); }}><div class="st-panel st-scroll"><HowTo onClose={() => setHow(false)} /></div></div>}
    </div>
  );
}


