import { CAMPAIGN_MISSIONS, MAX_PLAYERS, MIN_PLAYERS } from "@cgo/the-group-engine";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="grp-howto">
      <h2>How to play</h2>
      <p>The Group is a cooperative trick-taking game for {MIN_PLAYERS} to {MAX_PLAYERS} players. The deck has four colours (pink, blue, green, yellow; each with its own symbol) numbered 1 to 9, plus four <b>summit</b> cards 1 to 4 that beat every colour. Everyone is on one team: you win a mission only if <b>every task</b> is completed.</p>
      <h3>A mission</h3>
      <ol>
        <li><b>Tasks.</b> A set of task cards is laid out. Starting with the leader (the holder of summit 4, marked with a flag) and going to the left, each player takes one task, by dragging it to their area or tapping it. A task says what its owner must achieve with the tricks they win, e.g. "Win the pink 9" or "Win exactly 2 tricks".</li>
        <li><b>Distress signal (optional).</b> Once per mission, one player may call it: then everybody passes one card (not a summit) to the player on their left.</li>
        <li><b>Tricks.</b> The leader plays any card; everyone else must follow the colour if they can. The highest summit wins the trick, otherwise the highest card of the colour led. The winner leads next. Play all the tricks.</li>
      </ol>
      <h3>Talking is limited</h3>
      <p>You may not discuss your hand. Once per mission, before a trick starts, you can <b>communicate</b>: show one card (not a summit) and say whether it is your highest, lowest or only card of its colour. Tap Communicate and pick a card, or drag a card to your communication slot; only true statements are offered.</p>
      <h3>Special missions</h3>
      <p>Later missions can forbid communication, force some tasks to be done in order (numbered tokens), or let the leader take two tasks. The campaign has {CAMPAIGN_MISSIONS} missions; free play lets you choose how hard the task set is. A failed mission is simply dealt again.</p>
      <p class="grp-fine">The Group is an unofficial fan recreation of the rules of the card game The Crew: Mission Deep Sea (Thomas Sing, KOSMOS). Not affiliated with or endorsed by its publisher. All art is original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
