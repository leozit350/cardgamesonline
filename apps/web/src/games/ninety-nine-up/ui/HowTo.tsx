import { HAND_SIZE, MAX_PLAYERS, MIN_PLAYERS, MINUS_TEN, NINETY_NINE, PLAY_TWO, REVERSE, START_TOKENS } from "@cgo/ninety-nine-up-engine";
import { Card } from "./Card";

export const CREDIT = "Ninety-Nine Up is an unofficial fan recreation of the rules of the card game O'NO 99 (Mattel). Not affiliated with or endorsed by its publisher. All art is original.";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="nn-howto">
      <h2>How to play</h2>
      <p>For {MIN_PLAYERS} to {MAX_PLAYERS} players. Everyone holds {HAND_SIZE} cards. Take turns playing one card onto a shared pile and add it to the running total, which starts at 0. Then draw back up to {HAND_SIZE}. <b>Never take the total over 99.</b> If it is your turn and none of your cards keeps the total at 99 or below, you <b>bust</b>.</p>
      <div class="nn-ex">{[0, 5, 10].map((c) => <Card key={c} c={c} size="sm" />)}<span>Number cards 0 to 10 add their value.</span></div>
      <div class="nn-ex"><Card c={MINUS_TEN} size="sm" /><span>Minus ten: takes 10 off the total. The total may drop below zero.</span></div>
      <div class="nn-ex"><Card c={REVERSE} size="sm" /><span>Reverse: the total stays, play changes direction. With only two players it counts as a 0.</span></div>
      <div class="nn-ex"><Card c={PLAY_TWO} size="sm" /><span>Play two: the total stays; the next player must play two cards in a row (drawing after each). If they play a Reverse or Play two as either card, the obligation passes on to the next player instead (it never grows beyond two).</span></div>
      <div class="nn-ex"><Card c={NINETY_NINE} size="sm" /><span>The 99 card can never be played. It just clogs your hand.</span></div>
      <h3>Modes</h3>
      <p><b>Tokens</b> (default, quick play): everyone starts with {START_TOKENS} tokens. A bust costs a token and starts a new round: fresh shuffle, new hands, total back to 0, and the player who busted leads. Busting with no tokens left knocks you out.</p>
      <p><b>Sudden death</b>: a bust knocks you out at once. Your cards go to the discard pile and the round carries on at the same total. If you hold four 99 cards, you may swap all four for new cards on your turn instead of playing.</p>
      <p>The last player left wins. When the draw pile runs out, the discard pile (except its top card) is shuffled into a new one.</p>
      <p class="hint">Tap a card to play it (keys 1 to 4 work too). Cards that would take the total over 99 are greyed out.</p>
      <p class="nn-fine">{CREDIT}</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
