import { GAMES } from "../games/registry";
import type { GameEntry, GameStats } from "./types";
import { HubLogo } from "./Logo";
import { useStats } from "./useStats";

function Badge({ s }: { s: GameStats | undefined }) {
  if (!s) return null;
  return s.playersOnline > 0
    ? <span class="live-badge on"><span class="live-dot" aria-hidden="true" />{s.playersOnline} playing now</span>
    : <span class="live-badge">Be the first to play</span>;
}

function GameCard({ g, s }: { g: GameEntry; s: GameStats | undefined }) {
  return (
    <article class="game-card">
      <a class="thumb" href={g.route} tabIndex={-1} aria-hidden="true"><g.Thumb /></a>
      <div class="gc-body">
        <h2><a href={g.route}>{g.name}</a></h2>
        <p class="gc-tag">{g.tagline}</p>
        {g.credit && <p class="gc-credit">{g.credit}</p>}
        <p class="gc-meta"><span class="players">{g.players}</span><Badge s={s} /></p>
        <a class="btn primary big gc-play" href={g.route}>Play</a>
      </div>
    </article>
  );
}

function SoonCard() {
  return (
    <article class="game-card soon" aria-label="More games coming soon">
      <div class="thumb"><svg viewBox="0 0 200 130" aria-hidden="true" class="thumb-svg"><rect x="70" y="22" width="60" height="86" rx="10" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="7 7" opacity=".5" /><text x="100" y="78" text-anchor="middle" font-size="36" font-weight="800" fill="currentColor" opacity=".5">?</text></svg></div>
      <div class="gc-body"><h2>More games</h2><p class="gc-tag">Coming soon.</p></div>
    </article>
  );
}

export function Hub() {
  const stats = useStats();
  return (
    <main class="screen hub">
      <div class="hero">
        <HubLogo height={72} />
        <p class="tag">Quick card games you can play right in your browser: online with friends, or against bots.</p>
      </div>
      <section class="game-grid" aria-label="Games">
        {GAMES.map((g) => <GameCard key={g.id} g={g} s={stats?.games[g.statsKey]} />)}
        <SoonCard />
      </section>
      <footer class="foot">
        <p>AI coding tools were used extensively in building this project.</p>
        <p><a href={`${import.meta.env.BASE_URL}about.html`}>About the site and games</a></p>
        <p><a class="gh-link" href="https://github.com/leozit350/cardgamesonline" target="_blank" rel="noopener noreferrer">Source code on GitHub</a></p>
      </footer>
    </main>
  );
}
