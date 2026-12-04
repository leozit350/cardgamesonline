import { FRAME_0_SCORE, RUN_BONUS, MAX_PLAYERS, MIN_PLAYERS, PREFIX_POINTS, RACK_SIZE, TARGET_SCORE } from "@cgo/frame-0-engine";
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
          <li><b>Draw</b> one card: the unseen top of the <b>deck</b>, or the face-up top of the <b>discard pile</b>. The card you draw sits lifted on top of the pile it came from.</li>
          <li><b>Place</b> it in any slot of your frame. The card that was there is dropped face up on the discard pile. You may swap the card into a slot you have already filled, so you can keep improving.</li>
          <li>If you drew from the deck you may instead <b>discard</b> the card without placing it. A card taken from the discard pile must be placed.</li>
        </ol>
        <p>Just drag the cards where they need to go: press a pile and drag the card straight onto a slot of your rack, or pick up the lifted card again and drop it on a slot (or, for a deck card, on the discard pile to discard it). While you hover a slot, the card is layered into your rack at that slot. If you let go anywhere else, the card settles back on its pile. Prefer tapping? Tap a pile to draw, then tap a slot to place it, or tap the discard pile to discard a deck card. Keyboard: <b>D</b> deck, <b>F</b> discard pile, <b>X</b> discard the drawn card, <b>1</b> to <b>9</b> and <b>0</b> for slots 1 to 10, <b>Enter</b> call Frame-0, <b>K</b> keep playing.</p>
        <p>Everyone's rack is hidden from the others. You can see which slot an opponent replaces, but you have to remember what went there.</p>
        <h3>Scoring</h3>
        <p>When all ten slots are in strictly rising order you may call <b>Frame-0!</b>: the round ends at once and you score {FRAME_0_SCORE} points. Calling is your choice. After a turn that leaves your frame in order you can call, or choose <b>Keep playing</b> and carry on; you can also call at the start of any later turn while it is still in order. Everyone else scores {PREFIX_POINTS} points for each card in their rising run counted from slot 1. The running points show on your cards as you go.</p>
        <p><b>Run bonus.</b> The player who calls also scores a bonus for their longest run of consecutive numbers sitting in adjacent slots, each exactly one more than the slot before: {RUN_BONUS.slice().reverse().map(([n, pts]) => `${n}${n === 6 ? "+" : ""} in a row = ${pts}`).join(", ")}. Only the longest run counts and nobody else gets a bonus, so with a run already in place it can be worth playing on to lengthen it before you call. Your longest run is marked on your rack as you build it.</p>
        <Row cards={[4, 5, 6, 7, 27, 33, 38, 42, 45, 49]} lit={10} />
        <p>Here 4, 5, 6, 7 is a run of four: calling would score {FRAME_0_SCORE} + 100 = {FRAME_0_SCORE + 100}.</p>
        <Row cards={[4, 9, 15, 21, 19, 33, 38, 12, 45, 49]} lit={4} />
        <p>Here the first four are in order (4 &lt; 9 &lt; 15 &lt; 21), so this frame scores {4 * PREFIX_POINTS}. The first player to reach {TARGET_SCORE} points ends the game after that round; the highest total wins. If the deck runs out, the discard pile is turned over (not shuffled) to form a new deck.</p>
        <p class="f0-fine">Frame-0 is an unofficial fan recreation of the rules of the card game Rack-O. Not affiliated with or endorsed by its publisher. All art is original.</p>
        {onClose && <button class="btn" onClick={onClose}>Got it</button>}
      </div>
    </MaxCardCtx.Provider>
  );
}
