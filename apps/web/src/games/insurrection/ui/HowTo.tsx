import { ASSASSINATE_COST, FORCED_OVERTHROW_AT, OVERTHROW_COST } from "@cgo/insurrection-engine";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="ins-howto">
      <h2>How to play</h2>
      <p>You lead a faction in a city-state on the edge of revolt. You start with <b>two influence cards</b> (face down, only you can look) and <b>two coins</b>. Lose both cards and you are out. The <b>last faction standing wins</b>.</p>
      <p>The court deck holds 15 cards: three each of five roles. Nobody can check what you hold unless they challenge you, so you may claim any role, true or not.</p>
      <h3>On your turn: pick one action</h3>
      <ul>
        <li><b>Income</b>: take 1 coin. Cannot be stopped.</li>
        <li><b>Foreign Aid</b>: take 2 coins. Anyone claiming the <b>Treasurer</b> can block it.</li>
        <li><b>Overthrow</b>: pay {OVERTHROW_COST} coins, and a player of your choice loses an influence. Cannot be blocked. With {FORCED_OVERTHROW_AT} or more coins you <b>must</b> overthrow.</li>
        <li><b>Tax</b> (claim <b>Treasurer</b>): take 3 coins.</li>
        <li><b>Assassinate</b> (claim <b>Infiltrator</b>): pay {ASSASSINATE_COST} coins; a player of your choice loses an influence. The <b>Sentinel</b> can block it.</li>
        <li><b>Steal</b> (claim <b>Corsair</b>): take 2 coins from a player. A <b>Corsair</b> or an <b>Envoy</b> can block it.</li>
        <li><b>Exchange</b> (claim <b>Envoy</b>): draw 2 cards from the court deck, keep as many as you hold, return the rest.</li>
      </ul>
      <h3>Challenges and blocks</h3>
      <p>Whenever someone claims a role (to act or to block), any other player may <b>challenge</b> the claim. The challenged player must show the card. If they hold it, the challenger loses an influence, and the shown card is shuffled back into the deck and replaced. If they don't, they lose an influence and the action or block fails. A challenge is first come, first served.</p>
      <p>After a role action is not challenged, the player it targets (anyone, for Foreign Aid) can <b>block</b> it by claiming the role that stops it. The block itself can be challenged too. The {ASSASSINATE_COST} coins for an assassination are spent even when it is blocked, but they come back if the assassin is caught bluffing.</p>
      <p>Online, every claim opens a short <b>response window</b> with a countdown. It closes early once everyone has answered; staying silent counts as allowing.</p>
      <p>Bot levels: Weak, Medium, Strong and Inhuman. Inhuman keeps count of every revealed card, weighs what each rival has claimed, and tests its options on many imagined deals; it can take a moment to think.</p>
      <h3>Losing influence</h3>
      <p>The player who loses influence picks which of their cards to turn face up. Face-up cards are out of the game and visible to everyone, which helps you work out what is left. When both are face up, that player is eliminated and their coins go back to the treasury.</p>
      <h3>The five roles</h3>
      <ul>
        <li><b>Treasurer</b>: Tax; blocks Foreign Aid.</li>
        <li><b>Infiltrator</b>: Assassinate.</li>
        <li><b>Corsair</b>: Steal; blocks Steal.</li>
        <li><b>Envoy</b>: Exchange; blocks Steal.</li>
        <li><b>Sentinel</b>: blocks Assassinate.</li>
      </ul>
      <p class="ins-fine">Insurrection is an unofficial fan recreation of the rules of the card game Coup (Rikki Tahta, Indie Boards &amp; Cards / La Mame Games). Not affiliated with or endorsed by its publisher. All art, role names and card names are original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
