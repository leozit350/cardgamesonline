import { MODULES, MODULE_DEFS, PIRATE_TOLL, START_CREDITS, WIN_VP } from "@cgo/star-traders-engine";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="st-howto">
      <h2>How to play</h2>
      <p>You and your rival are stranded in an alien quadrant. Found colonies, build trade stations, fight pirates, upgrade your ship and complete missions for the Orrin Concord. The first captain with <b>{WIN_VP} victory points</b> during their own turn wins. The starting player gets {START_CREDITS.first} credits, the other {START_CREDITS.second}.</p>
      <h3>Victory points</h3>
      <ul>
        <li>1 per colony (your starting colony counts), 1 per level 2 module, and the points on completed missions.</li>
        <li>1 for the <b>Envoy</b> card: the most friendship icons (at least 3; every trade station shows one). 1 for the <b>Hero</b> card: the most fame (at least 3; from pirates and missions). A tie means nobody holds the card.</li>
      </ul>
      <h3>Your turn</h3>
      <ol>
        <li><b>Roll.</b> The orange die (1, 1, 2, 2, 3, 3) is rolled for you. For both players, one colony showing that number produces its resource (you pick if you have a choice), and modules may give trade goods or tech. Cargo bays hold 2 of each resource (more with the Cargo Hold), the lab 4 tech.</li>
        <li><b>Fly.</b> Pick one of the four sectors. Its cards are revealed one by one, up to your flight speed (boosters + die). On a card you may take one action, or go on: trade at trade planets and outposts, build a trade station (spends a trade ship), found a colony (spends a colony ship) or complete missions at their target planet. You have 2 actions (more with the Bridge). A pirate asks for {PIRATE_TOLL} credits: pay, or fight with your cannons + a blue die against its cannons + a blue die (you win ties). Winning earns a resource and fame; losing ends the flight and some pirates destroy a part.</li>
        <li><b>Trade and build.</b> Trade at up to 2 of your trade stations, then build ships, boosters, cannons and modules. End your turn.</li>
      </ol>
      <h3>Modules</h3>
      <ul>
        {MODULES.map((m) => <li key={m}><b>{MODULE_DEFS[m].name}:</b> {MODULE_DEFS[m].text[1]} Level 2 (1 VP, only one of each exists): {MODULE_DEFS[m].text[2]}</li>)}
      </ul>
      <p>You pick two modules for free at the start; the others cost 1 ore, 1 carbon and 1 food. Upgrading to level 2 costs 1 ore, 1 carbon and 2 food.</p>
      <p class="st-fine">Star Traders is an unofficial fan recreation of the rules of the card game CATAN – Starfarers Duel (Klaus and Benjamin Teuber, CATAN Studio). Not affiliated with or endorsed by its publisher. All names and art are original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
