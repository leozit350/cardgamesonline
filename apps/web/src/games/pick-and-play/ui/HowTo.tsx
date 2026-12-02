import { MAX_PLAYERS, MIN_PLAYERS } from "@pnp/engine";
import type { HeldCard } from "@pnp/engine";
import { CardFace } from "./Card";

const h = (id: number, a: number, b: number, flipped = false): HeldCard => ({ card: { id, a, b }, flipped });
const Row = ({ cards }: { cards: HeldCard[] }) => (
  <div class="mini-row" style="--cw:42px">{cards.map((c, i) => <CardFace key={i} h={c} />)}</div>
);

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="howto">
      <h2>How to play</h2>
      <p>Pick &amp; Play is for {MIN_PLAYERS} to {MAX_PLAYERS} players. Every card has two numbers, one at each end, and the one at the top counts. You can never reorder your hand. The aim: score the most points over all rounds (3 to 5 players play one round each; 2 players play two).</p>
      <div class="ex"><Row cards={[h(1, 3, 8), h(1, 3, 8, true)]} /><span>Same card, two values: the big number on top counts, the small one at the bottom is the other side. Turn the card around and they swap.</span></div>

      <h3>Each round</h3>
      <p><b>1. Flip decision.</b> Before play, look at your hand and flip the whole hand as often as you like (this reverses the order and turns every card over), then press Ready.</p>
      <p><b>2. On your turn do one thing:</b></p>
      <ul>
        <li><b>Show</b> some neighbouring cards from your hand that form a set or a run and are stronger than the cards currently on the table. You capture the old cards (1 point each).</li>
        <li><b>Scout</b> by picking up a card from either end of the table cards and dropping it into your hand where you like (move it over Flip to turn it around; drop it anywhere but your hand to put it back). It then waits in your hand, outlined, until you press <b>End turn</b> or <b>Undo</b>. The owner of those cards gets a token (1 point).</li>
        <li><b>Scout &amp; Show</b>, once per round: after placing the scouted card, select cards and press Show instead of ending your turn. Once it is used, you can only end your turn after scouting.</li>
      </ul>

      <h3>Sets and runs</h3>
      <div class="ex"><Row cards={[h(4, 6, 7), h(5, 6, 9), h(6, 4, 6, true)]} /><span><b>Set:</b> the same top number (a single card counts as a set).</span></div>
      <div class="ex"><Row cards={[h(7, 3, 4), h(8, 4, 5), h(9, 5, 8)]} /><span><b>Run:</b> consecutive top numbers in hand order, going up or down. 2 or more cards.</span></div>
      <p><b>Strength:</b> more cards beat fewer. With the same count a set beats a run. Otherwise the higher lowest number wins. A tie does not beat.</p>

      <h3>Round end and scoring</h3>
      <p>A round ends when someone shows their last card, or when everyone else scouts and the turn comes back to the owner of the table cards.</p>
      <p>Each player scores <b>captured cards + tokens - cards left in hand</b>. The player who ended the round does not lose points for cards in hand. Highest total after the last round wins.</p>
      <h3>2 players</h3>
      <p>With two players the deck loses its 9/10 card (44 cards). You get 11 cards each and play <b>two rounds</b>; the other 22 cards are dealt for round 2. There is no Scout &amp; Show. Instead each player has <b>3 scout chips</b> per round: every Scout spends a chip (and the show's owner gets no token), and <b>after scouting it is still your turn</b>, so you scout again or Show. Dropping a scouted card into your hand scouts at once, with nothing to confirm. You can never pass. The round ends when someone empties their hand, or when you cannot Show and have no chips left. Every <b>unspent chip is worth 1 point</b>.</p>
      <p class="fine">Pick &amp; Play is an unofficial fan re-implementation of the rules of the card game SCOUT (by Kei Kajino, Oink Games). Not affiliated with or endorsed by them. All art is original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
