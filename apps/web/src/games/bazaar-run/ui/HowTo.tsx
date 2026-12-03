import { CAMEL_TOKEN, HAND_LIMIT, MARKET_SIZE, MIN_EXCHANGE, PRECIOUS, PRECIOUS_MIN_SELL, SEALS_TO_WIN, EMPTY_STACKS_TO_END } from "@cgo/bazaar-run-engine";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="bz-howto">
      <h2>How to play</h2>
      <p>Bazaar Run is a game for two traders. Six goods (gems, gold, silver, silk, spice and leather) and camels fill the deck. Each good has a stack of coins: the first to sell a good takes the highest coins. Win rounds to earn seals; the first to {SEALS_TO_WIN} seals wins the game.</p>
      <h3>Your turn: do exactly one of these</h3>
      <ol>
        <li><b>Take one good.</b> Drag a good from the market into your hand, or tap it and press Take. Your hand holds at most {HAND_LIMIT} goods (camels do not count).</li>
        <li><b>Take all the camels.</b> Drag a market camel to your herd, or tap one and press Take all. Every camel in the market comes with it.</li>
        <li><b>Exchange.</b> Tap {MIN_EXCHANGE} or more market goods, then the same number of cards from your hand and/or camels from your herd (tap the herd to add camels). Press Exchange. You can also drag hand cards or a camel onto a market good to pair them. You may not take camels this way, and you may not give back a kind of good you are taking.</li>
        <li><b>Sell goods.</b> Tap cards of one good in your hand, then drag them onto that good's coin stack (or press Sell). You take the top coins, one per card sold. {PRECIOUS.join(", ")} must be sold {PRECIOUS_MIN_SELL} or more at a time. Selling 3, 4 or 5+ cards also earns a face-down bonus token worth more the bigger the set.</li>
      </ol>
      <p>After a take or an exchange, empty market slots refill from the deck so there are always {MARKET_SIZE} cards.</p>
      <h3>End of a round</h3>
      <p>The round ends when {EMPTY_STACKS_TO_END} goods coin stacks are empty, or when the deck can no longer refill the market. Everyone adds up goods coins and bonus tokens, and the player with the bigger herd takes the camel token, worth {CAMEL_TOKEN}. The higher score wins the round and a seal. Ties are broken by the most bonus tokens, then the most goods coins.</p>
      <p class="bz-fine">Bazaar Run is an unofficial fan recreation of the rules of the card game Jaipur (Sébastien Pauchon). Not affiliated with or endorsed by its publisher. All art is original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
