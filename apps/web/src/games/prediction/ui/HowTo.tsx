import { PLAYER_COUNT_RULES, ROUNDS, SUIT_NAMES, TRUMP_ORDER, SUPPORTED_PLAYER_COUNTS } from "@cgo/prediction-engine";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="pr-howto">
      <h2>How to play</h2>
      <p>Prediction is a trick-taking game with one twist: before each round you secretly <b>predict how many tricks you will win</b> by setting cards aside face down. The closer your play is to your prediction, the better you score. A game is {ROUNDS} rounds.</p>
      <h3>The deck</h3>
      <p>60 cards: four suits ({SUIT_NAMES.join(", ")}) numbered 1 to 14, plus four special cards: the <b>Wisp</b>, the <b>Echo</b>, the <b>Titan</b> and the <b>Drifter</b>. Each round has a trump suit, following the trump wheel: {TRUMP_ORDER.map((s) => SUIT_NAMES[s]).join(", ")}.</p>
      <h3>Predicting</h3>
      <p>Choose suited cards from your hand (never a special card) and set them aside face down. Each suit is worth a number when set aside: {SUIT_NAMES.map((n, i) => `${n} ${i}`).join(", ")}. Your prediction is the sum, and the cards stay out of play. Drag cards to your prediction area, or tap them, then confirm.</p>
      <p>How many cards you set aside depends on the table: {SUPPORTED_PLAYER_COUNTS.map((n) => `${n} players: ${PLAYER_COUNT_RULES[n].betCards}`).join(" · ")}.</p>
      <p>In rounds 2 to 7 the player(s) in the lead predict first and their prediction is shown to everyone. The others then predict face down, and nobody sees those until the round ends. In the first and last rounds every prediction is hidden.</p>
      <h3>Tricks</h3>
      <p>The player left of the dealer leads. Everyone plays one card; you must follow the suit that was led if you can, but a special card may always be played instead. The highest trump wins; if no trump was played, the highest card of the lead suit wins. The winner leads the next trick.</p>
      <ul>
        <li><b>Titan</b> (15): the highest trump. Leading it makes trump the lead suit.</li>
        <li><b>Drifter</b> (15): the highest card that is not trump, but any trump beats it. If you lead it, name a lead suit (not trump).</li>
        <li><b>Wisp</b> (0): the lowest card of the lead suit. If you lead it, name any lead suit, trump included.</li>
        <li><b>Echo</b> (+½): counts as the card played just before it, half a rank higher, so it beats that card, even a special. It cannot lead; if the Echo is your last card and you must lead, the lead passes left and you score nothing that round.</li>
      </ul>
      <h3>Scoring</h3>
      <p>Each trick you win is worth 1 point. If your tricks match your prediction exactly you also earn a bonus ({SUPPORTED_PLAYER_COUNTS.map((n) => `${n} players: ${PLAYER_COUNT_RULES[n].bonus}`).join(" · ")}). After round {ROUNDS} the highest score wins; ties go to the player who predicted correctly most often.</p>
      <p class="pr-fine">Prediction is an unofficial fan recreation of the rules of the card game Prophecy (IELLO). Not affiliated with or endorsed by its publisher. All art and card names are original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
