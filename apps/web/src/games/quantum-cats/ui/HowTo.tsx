import { COL } from "./Art";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="qc-howto">
      <h2>How to play</h2>
      <p>The deck has five copies of each number 1–9 and <b>no colours</b>. A card only gets a colour when you play it: you <b>declare</b> it red, blue, yellow or green. <b>Red is trump.</b></p>
      <p>Fewer players use fewer numbers: 5 players use 1–9 (9 cards each, 7 tricks), 4 players 1–8 (10 cards, 8 tricks), 3 players 1–6 (10 cards, 8 tricks), 2 players 1–5 (10 cards each, 8 tricks). The game lasts one round per player.</p>
      <h3>The shared board</h3>
      <p>The board has one space for every colour and number (four rows × nine columns). When you declare a card, your token goes on that space. <b>A colour/number can only be declared if its space is still empty.</b></p>
      <p>Everyone also has four markers, one per colour: <span class="qc-inline-mk">{COL.map((c, i) => <span key={i} style={{ background: c.hex, color: c.ink }}>{c.shape}</span>)}</span>. You can only declare colours whose marker you still have.</p>
      <h3>A round</h3>
      <ol>
        <li><b>Set aside</b> one card face down (everyone at once). It is out of the round.</li>
        <li><b>Predict</b> how many tricks you will win, starting with the start player (3 players: 1, 3 or 4; 4–5 players: 0–4). 2 players skip this.</li>
        <li><b>Tricks.</b> The leader plays a card and declares its colour; the others follow in turn, each declaring a colour. You do <i>not</i> have to follow the led colour, but if you declare a different colour you <b>lose your marker for the led colour</b> (if you still had it) and can't declare it again this round.</li>
        <li>The leader may not lead red until a red token is on the board, unless they have no other choice.</li>
        <li>The highest red wins the trick; with no red, the highest card of the led colour. The winner leads next. Play stops when everyone has one card left.</li>
      </ol>
      <h3>Paradox</h3>
      <p>If it is your turn and none of your cards can be declared in any colour, you cause a <b>paradox</b>: your hand is revealed and the round ends at once.</p>
      <h3>Scoring</h3>
      <p>+1 point per trick won. If you won exactly your prediction, add a bonus equal to your <b>largest group of connected tokens</b> (orthogonally adjacent) on the board. Whoever caused a paradox instead <b>loses</b> 1 point per trick and gets no bonus. Highest total after the last round wins; a tie goes to the best score in the final round.</p>
      <p><b>2 players:</b> 5 cards go to a centre pile and 3 are revealed; each places a neutral token in green, a duplicate number also in yellow, a third copy in blue. There is no prediction: you get the bonus if you win 4 tricks or fewer.</p>
      <h3>Controls</h3>
      <p>Tap a card, then a colour. Or tap a highlighted space on the board directly. Colours you cannot use are greyed out with the reason.</p>
      <p class="qc-fine">Quantum Cats is an unofficial fan recreation of the rules of the card game Cat in the Box (Muneyuki Yokouchi; Hobby Japan / Bezier Games). Not affiliated with or endorsed by its publishers. All art is original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
