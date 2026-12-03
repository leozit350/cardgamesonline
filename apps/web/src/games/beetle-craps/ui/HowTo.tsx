import { LOSE_AT, MAX_PLAYERS, MIN_PLAYERS, TYPE_NAMES } from "@cgo/beetle-craps-engine";
import { BeetleIcon } from "./Art";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="bc-howto">
      <h2>How to play</h2>
      <p>Beetle Craps is a bluffing game for {MIN_PLAYERS} to {MAX_PLAYERS} players. Hand beetles to your rivals, tell a story about what they are, and try not to collect {LOSE_AT} of the same kind.</p>
      <h3>The cards</h3>
      <p>64 cards: eight kinds of beetle, eight cards each. All cards are dealt out (some players get one more when it does not divide evenly). Your hand is secret, but everyone can see how many cards you hold.</p>
      <p class="bc-kinds">{TYPE_NAMES.map((n, k) => <span key={k}><BeetleIcon k={k} size={22} /> {n}</span>)}</p>
      <h3>Your turn</h3>
      <p>Pick a card from your hand and give it, face down, to any other player. Say what kind of beetle it is. You can tell the truth or lie. On a computer drag the card onto a player; or tap the card, then tap the player. Then pick the beetle you claim.</p>
      <h3>When a card is offered to you</h3>
      <p>You have two choices:</p>
      <ul>
        <li><b>Call it.</b> Say <b>True</b> (the claim is right) or <b>False</b> (it is a lie). The card is turned over. If you guessed right, the player who passed it to you must take it. If you guessed wrong, you take it. The card goes face up in the taker's row.</li>
        <li><b>Peek and pass.</b> Look at the card secretly, then pass it to another player who has not seen it yet, with a new claim (it does not have to match). When every other player has already seen the card, the last receiver must call it.</li>
      </ul>
      <p>Whoever takes the card starts the next turn.</p>
      <h3>Losing</h3>
      <p>You lose when you have {LOSE_AT} face-up cards of the same kind in your row, or when it is your turn to offer a card and you have none left. The game ends at once: you lose, and everyone else wins. Watch the glow on rows with three of a kind.</p>
      <p class="bc-fine">Beetle Craps is an unofficial fan recreation of the rules of the card game Cockroach Poker (Jacques Zeimet, Drei Magier Spiele). Not affiliated. All art and creature names are original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
