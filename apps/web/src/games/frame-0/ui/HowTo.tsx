import { FRAME_0_SCORE, MAX_PLAYERS, MIN_PLAYERS, PREFIX_POINTS, RACK_SIZE, TARGET_SCORE } from "@cgo/frame-0-engine";
import { MaxCardCtx } from "./Card";
import { Rack } from "./Rack";

const Row = ({ cards, lit = 0 }: { cards: number[]; lit?: number }) => (
  <div class="f0-ex-row"><Rack cards={cards} seat={0} size="ex" pre={lit} showPts={lit > 0} plates label="Example rack, lowest at the bottom" /></div>
);

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <MaxCardCtx.Provider value={50}>
      <div class="f0-howto">
        <h2>How to play</h2>
        <p>Frame-0 is for {MIN_PLAYERS} to {MAX_PLAYERS} players. You hold a rack of {RACK_SIZE} numbered cards that overlap like a real rack, with the lowest slot at the bottom (nearest you) and the highest at the top. The goal is to get them in rising order from the bottom up: the lowest number in slot 1, the highest in slot {RACK_SIZE}. The colour of a card shifts along a gradient with its number, so a well-ordered rack looks like a smooth sweep of colour.</p>
        <Row cards={[4, 9, 15, 21, 27, 33, 38, 42, 45, 49]} lit={10} />
        <h3>Your turn</h3>
        <ol>
          <li><b>Draw</b> one card: the unseen top of the <b>deck</b>, or the face-up top of the <b>discard pile</b>.</li>
          <li><b>Place</b> it in any slot of your frame. The card that was there is dropped face up on the discard pile. You may swap the card into a slot you have already filled, so you can keep improving.</li>
          <li>If you drew from the deck you may instead <b>discard</b> the card without placing it. A card taken from the discard pile must be placed.</li>
        </ol>
        <p>Click or tap a pile, then a slot. You can also press a pile and drag the card straight onto a slot of your rack (or, for a deck card, onto the discard pile to discard it); if you let go elsewhere you keep holding it. Keyboard: <b>D</b> deck, <b>F</b> discard pile, <b>X</b> discard the drawn card, <b>1</b> to <b>9</b> and <b>0</b> for slots 1 to 10.</p>
        <p>Everyone's rack is hidden from the others. You can see which slot an opponent replaces, but you have to remember what went there.</p>
        <h3>Scoring</h3>
        <p>When you complete all ten slots in strictly rising order, call <b>Frame-0!</b>: the round ends at once and you score {FRAME_0_SCORE} points. Everyone else scores {PREFIX_POINTS} points for each card in their rising run counted from slot 1. The running points show on your cards as you go.</p>
        <Row cards={[4, 9, 15, 21, 19, 33, 38, 12, 45, 49]} lit={4} />
        <p>Here the first four are in order (4 &lt; 9 &lt; 15 &lt; 21), so this frame scores {4 * PREFIX_POINTS}. The first player to reach {TARGET_SCORE} points ends the game after that round; the highest total wins. If the deck runs out, the discard pile is reshuffled into a new deck.</p>
        <p class="f0-fine">Frame-0 is an unofficial fan recreation of the rules of the card game Rack-O. Not affiliated with or endorsed by its publisher. All art is original.</p>
        {onClose && <button class="btn" onClick={onClose}>Got it</button>}
      </div>
    </MaxCardCtx.Provider>
  );
}
