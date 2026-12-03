import { TARGET_SCORE } from "@cgo/wolf-in-the-forest-engine";

export function HowTo({ onClose }: { onClose?: () => void }) {
  return (
    <div class="wf-howto">
      <h2>How to play</h2>
      <p>The Wolf in the Forest is a trick-taking duel for two. The deck has 33 cards: three suits (Pine, Moon, Ember) numbered 1 to 11. Each round you are dealt 13 cards; the next card is turned up as the <b>decree</b>, and its suit is <b>trump</b>. The 6 cards left over form the draw pile.</p>
      <h3>Tricks</h3>
      <p>The player who is not the dealer leads the first trick with any card. The other player must follow the led suit if they can, otherwise any card. The highest trump wins the trick; with no trump, the highest card of the led suit wins. The winner leads next. To play, drag a card to the table or tap it twice.</p>
      <h3>Scoring a round</h3>
      <p>Each player scores by their own number of tricks: <b>0–3 tricks: 6 points, 4: 1, 5: 2, 6: 3, 7–9: 6, 10 or more: 0</b>. So winning almost everything is bad. Squirrel points are added on top. The game ends when someone has {TARGET_SCORE} or more at the end of a round; the higher score wins (a tie plays another round).</p>
      <h3>Odd cards have powers</h3>
      <ul>
        <li><b>1 Moth.</b> If you play it and lose the trick, you lead the next one.</li>
        <li><b>3 Magpie.</b> When you play it you may swap any card from your hand with the decree card. The new decree suit is trump at once. The card you take is known to your opponent.</li>
        <li><b>5 Mole.</b> Draw the top card of the draw pile, then put any card from your hand on the bottom of the pile.</li>
        <li><b>7 Squirrel.</b> Whoever wins the trick scores 1 point for each 7 in it.</li>
        <li><b>9 Owl.</b> If exactly one 9 is in the trick, it counts as trump when deciding the winner.</li>
        <li><b>11 Stag.</b> When you lead it, a follower holding that suit must play either their 1 of that suit or their highest card of it.</li>
      </ul>
      <p class="wf-fine">The Wolf in the Forest is an unofficial fan recreation of the rules of the card game The Fox in the Forest (Joshua Buergel, Foxtrot Games / Renegade Game Studios). Not affiliated with or endorsed by its publisher. All art is original.</p>
      {onClose && <button class="btn" onClick={onClose}>Got it</button>}
    </div>
  );
}
