import { GlyphRow, LEGEND } from "./Symbols";
import { CAMPAIGN_MISSIONS, MAX_PLAYERS, MIN_PLAYERS } from "@cgo/the-group-engine";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="grp-howto">
      <h2>How to play</h2>
      <p>The Group is a cooperative trick-taking game for {MIN_PLAYERS} to {MAX_PLAYERS} players. The deck has four colours (pink, blue, green, yellow; each with its own symbol) numbered 1 to 9, plus four <b>summit</b> cards 1 to 4 that beat every colour. Everyone is on one team: you win a mission only if <b>every task</b> is completed.</p>
      <h3>A mission</h3>
      <ol>
        <li><b>Tasks.</b> A set of task cards is laid out. The captain (the holder of summit 4, marked with a flag) takes one first, then the others in turn to the left, until all are taken. Players can end up with different numbers of tasks. Drag a task to your area or tap it. With <b>fewer tasks than players</b> you may pass instead, but every task must be taken once everyone has had a turn. The captain cannot take the captain-comparison tasks.</li>
        <li><b>Distress signal (optional).</b> Before the first trick the group may decide together to call it, in turn order starting with the captain. Everybody has to agree on it and on the direction: then each player passes one card (not a summit) to the neighbour on the left, or everyone to the right. It costs one extra attempt in the logbook entry of the mission, once only. It then stays active until the mission is won, and at the start of each new try you may pass cards again, free of charge.</li>
        <li><b>Predictions.</b> If a task asks for an exact number of tricks, its owner enters the number now: openly (everyone sees it) or in secret (revealed at the end).</li>
        <li><b>Tricks.</b> The captain plays any card first. Everyone else must follow the colour if they can. The highest summit wins the trick, otherwise the highest card of the colour led. The winner leads next. Play until every task is done, or one can no longer be done.</li>
      </ol>
      <h3>Talking is limited</h3>
      <p>You may not discuss your hand. Once per attempt, after the tasks are taken and before a trick starts, you can <b>communicate</b>: show one card (not a summit) and say whether it is your highest, lowest or only card of its colour. The statement stays as it was said, even when it stops being true later. Tap Communicate and pick a card, or drag a card to your communication slot; only true statements are offered.</p>
      <p><b>Reveal window.</b> You may reveal before any trick, so before each trick everybody who still can is asked to reveal or press <b>No reveal</b>; the leader plays once all have decided. Seats that have already communicated are skipped, so the pause disappears as tokens are used. “Don't ask me again this mission” answers it for you.</p>
      <h3>Task symbols</h3>
      <p>Every task card shows its goal as symbols (tap or hover a card for the full text). Everything is about the cards and tricks <b>you win</b>.</p>
      <ul class="grp-legend" data-testid="symbol-legend">{LEGEND.map((e, i) => <li key={i}><GlyphRow glyphs={e.g} /><span>{e.text}</span></li>)}</ul>
      <h3>Tasks</h3>
      <p>Tap any task card to read it in full, see its progress and how it is judged. Counting tasks look at the cards inside the tricks you win. "Colour cards" never include summit cards. If a mission cannot be won because of the way the cards fell for a summit task, the cards are simply dealt again without costing an attempt. After a lost attempt you can keep the same tasks or draw new ones.</p>
      <p>While you play, the <b>Cards</b> button shows which cards are still out and the <b>Tricks</b> button shows the last trick and the earlier ones.</p>
      <h3>Three players</h3>
      <p>The 40 cards do not split three ways: one player holds 14 cards, and only 13 tricks are played, so that player keeps one card unplayed at the end. A small "+1 card, unplayed" tag shows who it is.</p>
      <h3>Special missions</h3>
      <p>Later missions can forbid communication, force some tasks to be done in order (numbered tokens), or let the captain take two tasks. The campaign has {CAMPAIGN_MISSIONS} missions; free play lets you choose how hard the task set is. Bots come in four levels; "Inhuman" thinks for about a second per move by simulating whole missions, still without peeking at hidden cards.</p>
      <p class="grp-fine">The Group is an unofficial fan recreation of the rules of the card game The Crew: Mission Deep Sea (Thomas Sing, KOSMOS). Not affiliated with or endorsed by its publisher. All art is original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
