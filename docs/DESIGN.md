# Card Games Online — design

Card Games Online is a small hub of browser card games. Each game has an online mode
(WebSocket rooms on Cloudflare Durable Objects), and where it makes sense quick play with
drop-in/drop-out bots and a solo mode against bots in the browser. The web client is a static
Vite + Preact site on GitHub Pages; the server is one Cloudflare Worker. All art is original.

Games so far: **Pick & Play** (3 to 5 players; 2 via a variant). It is an unofficial
re-implementation of the rules of the card game *Scout*; that name appears only in the
README and the Pick & Play footer credit. Everywhere else (UI, code, comments) it is
"Pick & Play". The rest of this document is mostly about Pick & Play; "Adding a new game"
describes the hub structure.

## Repository layout

```
packages/engine      Pick & Play: pure TypeScript rules engine + bots + protocol types (no DOM, no Node APIs)
packages/<game>-engine   (future games) same idea, one package per game
apps/worker          Cloudflare Worker + Durable Objects (Pick & Play: Room, Lobby), WebSockets
apps/web             Vite + Preact static client (hub + all games), deployed to GitHub Pages
  src/hub/             hub page (game grid, live badges), registry types
  src/games/registry.ts  the list of games: one GameEntry per game
  src/games/<id>/      everything specific to one game (UI, controllers, anim, CSS), lazy-loaded
  src/shared/          generic helpers: net (api, reconnecting WebSocket), storage, playerId, nav, Seg, base.css
docs/                this file
```

Contracts: `packages/engine/src/types.ts` (game) and `packages/engine/src/protocol.ts`
(network). Do not change them without a strong reason; if you must, say so in your report.

## Routing and hub

Hash routing (Pages needs no rewrites). `#/` is the hub. `#/<gameId>/...` is handed to the game
named in `apps/web/src/games/registry.ts`: `app.tsx` finds the `GameEntry`, calls its `load()`
(a dynamic `import()`, so every game is its own chunk and the hub stays small) and renders the
module's default export with `{ path, query }` (the segments after the game id). The game owns
its sub-routes. Pick & Play: `#/pick-and-play`, `#/pick-and-play/room/CODE`,
`#/pick-and-play/solo?n=3&level=normal`. Legacy `#/room/CODE` and `#/solo...` are redirected
(`location.replace`) to the Pick & Play URLs. `document.title` is "Card Games Online" on the hub
and "<Game> — Card Games Online" in a game.

The hub shows one card per entry: name, tagline, player range (built from the game's own
constants), a thumbnail component, and a live badge ("N playing now" / "Be the first to play")
from `GET /api/stats` (fetched on load and every 10 s while the tab is visible; the badge is
hidden if the request fails or the game's key is missing). Footer: AI disclosure and GitHub link only.

## Adding a new game

1. **Engine:** `packages/<game>-engine` (workspace package `@<scope>/<game>-engine`): pure rules,
   bots, protocol types, with its own tests (`npm test` should run them: add it to the root `test` script).
2. **Web:** `apps/web/src/games/<id>/` with `index.tsx` whose default export is a component taking
   `{ path: string[]; query: URLSearchParams }` (it does its own sub-routing and `import "./style.css"`),
   a light `Thumb.tsx` for the hub card, a `routes.ts` for hash helpers. All links must start with
   `#/<id>`. Use `../../shared/*` (net, playerId, storage, Seg, nav, hooks); do not import from other games.
3. **Registry:** add one `GameEntry` (`id`, `name`, `tagline`, `players`, `route`, `Thumb`,
   `statsKey`, `load: () => import("./<id>")`) to `apps/web/src/games/registry.ts`.
4. **Worker:** the game gets its own Durable Object classes (declare them in `wrangler.toml`
   with a migration, export them from `src/index.ts`, add them to `Env`) and routes under
   `/api/<id>/...` (HTTP and `/api/<id>/rooms/:code/ws`). Expose live numbers from a cheap lobby/registry DO
   method and add its entry to `GET /api/stats` in `src/index.ts` as `games["<id>"] = { playersOnline, joinable }`.
   Pick & Play keeps its original unprefixed routes for compatibility.
5. **Tests and docs:** engine tests, extend `apps/worker/scripts/smoke.mjs` (or add a smoke script)
   for the new routes, add a README section for the game (with any credits), and keep the AI disclosure.

## Rules (authoritative for the engine)

**Deck.** 45 cards, one for every unordered pair of distinct values from 1–10
(`{a,b}`, a<b). Each card shows two values, one at each end; whichever is at the top
is the card's value. "Flipping" a card rotates it 180°, swapping which value is on top.

**Setup by player count** (all player-count rules live in `packages/engine/src/playerCounts.ts`; the 2-player variant is described below).
- 2 players: see "2-player variant" below.
- 3 players: remove every card containing a 10 → 36 cards, 12 each.
- 4 players: remove only the 9/10 card → 44 cards, 11 each.
- 5 players: all 45 cards, 9 each.
Shuffle; deal; every card gets a random orientation.

**Hand order is fixed.** A player can never reorder their hand. Only Scout inserts
cards into it.

**Flip phase (start of each round).** Every player privately chooses whether to flip
their whole hand (rotate every card, which also reverses the order: new hand =
old hand reversed with each card flipped). Play begins once all have decided.

**Rounds.** Number of rounds = number of players. Round r's start seat is
`r % numPlayers` (rotates). Turns go clockwise: `seat+1 mod n`.

**On your turn do exactly one of:**

1. **Show** — play one or more *adjacent* cards from your hand that form a valid
   combination which beats the active show (any valid combination if there is none).
   - *Set*: all cards share the same top value (a single card is a set of 1).
   - *Run*: top values are consecutive in hand order, ascending or descending
     (e.g. 3-4-5 or 7-6-5). Length ≥ 2. A 2-card combo of equal values is a set.
   - *Strength*: more cards beats fewer. With equal counts, a set beats a run.
     Same count and same kind: higher minimum top value wins. Must be strictly
     stronger; ties do not beat.
   - If there was an active show, the shower **captures** all of its remaining
     cards (+1 point each, face down). The new show becomes active, owned by the shower.
2. **Scout** — take one card from either end (left or right) of the active show,
   optionally flip it, and insert it anywhere in your hand (index 0..hand.length).
   The owner of the active show receives one scout token (+1 point). The active show
   keeps its owner even if it becomes empty. You cannot scout if there's no active show or
   it is your own show. (When it's your turn there is never an active show of
   your own, because that ends the round.)
3. **Pick & Play** — once per round per player: Scout as above, then
   immediately Show (the show indices refer to the hand after the insertion). The
   show must beat what's left of the active show (if it became empty, any valid show beats it).
   If you cannot complete the show the whole action is illegal.

If there is no active show, or the active show is empty, the player must Show
(scouting is impossible).

**Round end** — immediately when either:
- a player's hand becomes empty after a Show (`reason: "emptyHand"`, ender = that player), or
- the turn would pass back to the owner of the active show (every other player
  scouted instead of showing) (`reason: "unbeaten"`, ender = the owner).

**Round scoring per player:** `captured + scoutTokens − cardsInHand`, except the
ender does not subtract cards in hand. Captured cards and tokens reset each round.
Totals are the sum of round scores. Highest total after the last round wins (ties share).

### 2-player variant

Follows the 2-player rules of the original game (an unofficial re-implementation; rules paraphrased).
Configured entirely by optional fields in `PLAYER_COUNT_RULES[2]` (`handSize`, `scoutShowUses`, `scoutChips`).
- Deck: 44 cards (the 9/10 card removed). The game has **2 rounds**. Round 1 deals 11 cards each; the
  other 22 cards are set aside and dealt (11 each) in round 2. The engine reproduces the round-2 deal
  from the game seed, so no hidden deck is stored in the state. Start seat alternates (seat 0, then 1).
- **Pick & Play is not used** (`scoutShowUses = 0`; `scoutShowAvailable` is always false).
- Each player gets **3 scout chips** per round. Every Scout spends one chip; the show owner
  does **not** receive a token. After a Scout the same player moves again, and keeps moving until they
  Show (they may not pass). The first move of a round must be a Show.
- Round ends when (a) a Show empties a hand (ender = that player), or (b) a player on their turn cannot
  Show and has no chips left (`reason: "unbeaten"`, ender = the owner of the active show).
- Scoring: as 3-5 players (captured + tokens - cards in hand, ender exempt) plus **1 point per unspent
  chip** (max 3), reported in `breakdown.chips`.

## Engine API (`packages/engine/src/index.ts` must export)

```ts
export * from "./types"; export * from "./protocol";
export function makeDeck(): Card[];                                   // all 45
export function createGame(config: GameConfig): ApplyResult;          // deals round 0, phase "flip"
export function applyAction(state: GameState, seat: number, action: Action): ApplyResult; // throws RuleError on illegal
export function startNextRound(state: GameState): ApplyResult;        // roundEnd -> flip of next round
export function legalActions(state: GameState, seat: number): Action[]; // full enumeration (may be large; used by bots/tests)
export function isLegal(state: GameState, seat: number, action: Action): boolean;
export function classifyShow(cards: HeldCard[]): ShowKind | null;
export function beats(next: HeldCard[], current: HeldCard[] | null): boolean;
export function viewFor(state: GameState, seat: number | null): PlayerView;
export function totals(state: GameState): number[];
export class RuleError extends Error { code: string }
// bots
export type BotLevel = "easy" | "normal" | "hard";
export function chooseBotAction(view: PlayerView, level: BotLevel, rng?: () => number): Action;
export function mulberry32(seed: number): () => number;
```

The engine is **pure and immutable**: `applyAction` returns a new state (structuredClone is fine),
never mutates the input. Deterministic given the seed. No `Math.random` inside the engine
(the bot may take an `rng` argument, defaulting to Math.random).

**Bots only see a `PlayerView`** — never the full state — so they can't cheat.
Bot design guidance:
- Evaluate a hand by how cheaply it can be emptied: greedily/DP-partition the hand into
  contiguous valid shows; fewer groups and bigger groups are better; long sets/runs are valuable.
- Flip phase: evaluate both orientations, choose the better.
- On a turn, score every legal show (cards captured, how good the remaining hand is,
  whether it empties the hand = big bonus, risk of leaving a weak show) and every scout
  (best insertion/flip for the taken card, i.e. hand-quality improvement, minus the
  point given away). Pick & Play is considered when the scouted card enables a strong show.
- Consider round-end: if every other player likely can't beat your show, holding is fine;
  near the end, shed cards to reduce the hand penalty.
- `easy`: picks among the top few options with randomness, sometimes suboptimal.
  `normal`: greedy best by heuristic. `hard`: heuristic + small lookahead or
  sampling opponents' hidden hands (consistent with public info) to estimate whether
  the show survives.
- **CPU budget:** the Cloudflare free plan allows ~10 ms CPU per request. Unbudgeted `hard`
  (median ~7 ms, worst ~60 ms) runs only in solo mode (in the browser). `chooseBotAction(view, level,
  rng, { budgetMs })` caps hard's sampling/lookahead (by time where the clock advances, and by a
  simulated-move count, ~8/ms, because Workers freeze the clock during CPU work); the server
  passes `budgetMs: 5` (hard(5 ms) beats normal ~56% of games). `normal` is ~0.1 ms median.
  Bot pacing (`botDelayMs`, shared by worker and solo) waits for the client animation of the
  previous move plus a short beat: ~250-400 ms for flip decisions, ~anim + 120-220 ms otherwise.

## Server (Cloudflare Worker, free plan)

- Multi-game rule: each game has its own Durable Object classes and `/api/<gameId>/...` routes
  (Pick & Play's `/api/quickplay`, `/api/lobby`, `/api/rooms...` predate this and stay as is);
  `GET /api/stats` returns `{ games: { "<id>": { playersOnline, joinable } } }`, built from each
  game's lobby DO in one call each (Pick & Play: `Lobby.stats()`, no per-room calls).
- `Lobby` Durable Object (single instance, `idFromName("lobby")`): tracks public rooms
  and their seat availability. Rooms report to it on change. `/api/quickplay` asks the lobby
  for a public room that is either in "lobby" status with an open seat or "playing" with a
  bot-occupied seat; otherwise creates a new public room, fills it with bots and starts
  it immediately (default 4 players) so the human plays right away.
- `Room` Durable Object (one per room code, `idFromName(code)`): owns the `GameState`,
  seats, connections (WebSocket Hibernation API: `ctx.acceptWebSocket`,
  `webSocketMessage`, attachments to remember playerId), persists state with
  `ctx.storage` so it survives eviction, and drives bots with `ctx.storage.setAlarm`
  (bot delay ~900–1600 ms per action so humans can follow; flip decisions quicker).
- **Drop in:** a human joining a playing public room immediately takes over a bot seat
  (keeps its hand and score). In private rooms, the host may allow the same thing; new people
  join as spectators and can `sit` on a bot seat.
- **Drop out:** when a seated human disconnects, the seat is held for 45 s (shown as
  disconnected); then a bot takes over. Reconnecting with the same `playerId` within that
  time (or later, if a bot still holds a seat they left) reclaims it. Explicit `stand` hands
  the seat to a bot right away.
- After `roundEnd` the room auto-advances after 8 s, or earlier when every connected
  human sends `nextRound`. After `gameOver`, `rematch` starts a new game in the same room.
- Each client gets `state` messages with `viewFor(seat)` plus the events, so the client
  can animate. Spectators get `viewFor(null)`.
- Rooms with no humans for 10 minutes delete their storage and unregister from the lobby.
- Validate everything; reject stale `version` with an error and resend state.
- CORS: allow origins from `ALLOWED_ORIGINS` (comma-separated) env var.
- Player identity: random `playerId` (UUID) generated by the client and kept in localStorage.
  It is not an account. Names are limited to 20 chars and sanitized.

### Frame-0 rules note: empty deck

When the deck runs out, the discard pile (except its top card, which stays face up) is turned over, not shuffled: the
oldest discard is drawn first. Every card of such a deck was seen face up, so its order is public knowledge for a
player with perfect memory. `PlayerView.flippedDeck` exposes it (remaining deck, next card first; absent while the
original hidden deck is in use); `GameState.deckFlipped` marks it. Bots use it; the human UI does not show it.
`PlayerState.shown` / `SeatView.known` list the opponent slots holding a card that was taken face up from the pile.

### Frame-0 inhuman bot

`botInhuman.ts` (`CLIENT_BOT_BUDGET_MS.inhuman`, browser only). Honest: it sees a `PlayerView` only. Each decision samples
determinizations of the hidden cards (the unseen set dealt to opponents' hidden slots and the deck order; slots in
`SeatView.known` are fixed, opponents are replayed for the turns they have already taken so their frames are not random,
and a `flippedDeck` is used as the exact deck order). Every candidate move is played forward with all seats simulated until
somebody calls, scoring the real points at that moment (so round-end timing, discards given to opponents and call-or-chase
come out of the simulation). The bot's own moves in the rollouts follow `botProb.ts`: the expected number of draws still
needed to complete the frame, computed from exact counts of the unseen values that fit each gap. It leaves the baseline
(probability-model) choice only when the paired advantage is statistically clear. `scripts/bench.ts` is the head-to-head
benchmark (not part of CI); `botInhumanV1.ts` is a frozen copy of the previous bot used only as its baseline.

### Frame-0 server

- Own Durable Objects `Frame0Room` / `Frame0Lobby` (bindings `FRAME0_ROOM` / `FRAME0_LOBBY`,
  migration `v2`) in `apps/worker/src/frame-0/`, adapted from Pick & Play's Room/Lobby: same
  seats, drop-in, AFK/disconnect takeover, reclaim, bot levels, auto-advance, rematch, chat.
- Routes: `POST /api/frame-0/quickplay`, `GET /api/frame-0/lobby`, `POST /api/frame-0/rooms`,
  `GET /api/frame-0/rooms/:code`, `GET /api/frame-0/rooms/:code/ws`; `GET /api/stats` also
  returns `games["frame-0"]` (omitted if the Frame-0 lobby call fails).
- A turn is two actions (draw, then place/discard) by the same seat. The bot timer fires once
  per action (keyed on the state version); the AFK timer restarts after each action, and a
  takeover between the two actions simply lets the bot continue from its view. Bots are cheap,
  so there is no CPU budget and no flip phase. Same env overrides as Pick & Play (AFK_FLIP_MS is unused).
- `apps/worker/scripts/smoke-frame0.mjs` is the smoke test (`BASE` env var).

### Bazaar Run server

- Own Durable Objects `BazaarRoom` / `BazaarLobby` (bindings `BAZAAR_ROOM` / `BAZAAR_LOBBY`,
  migration `v3`) in `apps/worker/src/bazaar-run/`, copied from the Frame-0 server with the
  same seats, drop-in, AFK/disconnect takeover, reclaim, bot levels, auto-advance, rematch, chat.
- Routes: `POST /api/bazaar-run/quickplay`, `GET /api/bazaar-run/lobby`, `POST /api/bazaar-run/rooms`,
  `GET /api/bazaar-run/rooms/:code`, `GET /api/bazaar-run/rooms/:code/ws`; `GET /api/stats` also
  returns `games["bazaar-run"]` (omitted if the call fails). `numPlayers` is always 2 (omitted = 2, anything else is a 400).
- One action per turn (takeGood / takeCamels / exchange / sell), parsed strictly (integer indices
  in range, no duplicates, known goods). Games are best of 3 by seals: a round end waits for
  `nextRound` votes or auto-advances, and `holdForDeal()` delays the first bot move of a round
  with `turnsThisRound === 0` by `ANIM_MS.deal` after a human joins.
- `apps/worker/scripts/smoke-bazaar.mjs` is the smoke test (`BASE` env var).

### The Wolf in the Woods

- Engine `packages/wolf-in-the-forest-engine` (`@cgo/wolf-in-the-forest-engine`): 2 players only
  (`playerCounts.ts`), 33 cards (suits pine/moon/ember x 1-11), 13 each, decree card = trump,
  6-card draw pile. A turn is `play {card}`; powers add a pending step by the same player:
  Magpie 3 -> `swap {card|null}` with the decree (the old decree becomes a publicly known card in
  that hand), Mole 5 -> draws the top card automatically, then `bury {card}` to the pile bottom.
  Moth 1 (loser leads), Squirrel 7 (points to the winner), Owl 9 (a lone 9 counts as trump),
  Stag 11 (follower must play the 1 or highest of the suit) are applied in `rules.ts` / `game.ts`.
  Round points: tricks 0-3 -> 6, 4 -> 1, 5 -> 2, 6 -> 3, 7-9 -> 6, 10+ -> 0, plus Squirrel
  points; game over at >= 21 at the end of a round (tie at the target plays on). Dealer
  alternates, the non-dealer leads.
- Bots: normal = band-aware position estimate; hard = determinized Monte Carlo (cheap band
  targeting rollouts, time AND move cap: the worker passes `budgetMs: 5, maxMoves: 1500`); easy =
  noisy normal.
- Worker: `apps/worker/src/wolf-in-the-forest/` (`WolfRoom` / `WolfLobby`, bindings
  `WOLF_ROOM` / `WOLF_LOBBY`, migration `v5`), routes under `/api/wolf-in-the-forest/`, stats key
  `wolf-in-the-forest`, smoke test `apps/worker/scripts/smoke-wolf.mjs`.
- Web: `apps/web/src/games/wolf-in-the-forest/` (CSS scoped `.wf` / `wf-`, debug hook
  `window.__wf`). Flights are keyed by `data-k` (`c:SEAT:ID` hand cards, `o:SEAT:J` hidden backs,
  `k:SEAT:ID` known cards, `trick:0/1`, `won:SEAT`, `decree`, `deck`).
## Prediction rules (authoritative for `packages/prediction-engine`)

Prediction is an unofficial recreation of the rules of the trick-taking card game Prophecy
(IELLO, 2022; the designer is not named on the sources used, so no designer credit is given).
Rules were taken from a published rulebook transcription plus a review; places where the sources
were silent or ambiguous are marked **Assumption**. Card names and art are original: the four
suits are Pebble, Leaf, Wave and Flame; the four special cards are Wisp, Echo, Titan and Drifter.
"Prophecy" appears only in credit lines.

**Deck.** 60 cards: four suits numbered 1-14 (56 cards) plus four special cards. A suit is worth
a number when set aside as a prediction: Pebble 0, Leaf 1, Wave 2, Flame 3. Card ids 0..55 are
`suit*14 + rank-1`, 56 Wisp, 57 Echo, 58 Titan, 59 Drifter.

**Players and deal** (`playerCounts.ts`): 2-6 players. Cards dealt each / cards set aside as the
prediction / bonus: 2: 17/4/6, 3: 17/3/5, 4: 15/3/5, 5: 12/2/4, 6: 10/2/3. Undealt cards (2, 3
players) are out of the game for the round. A round therefore has `deal - betCards` tricks.
The 2-player count follows the same table (the sources give no special 2-player rules, and say
only that the game is better with more; it is included but is the weakest count).

**Rounds.** A game is 8 rounds. The trump suit follows the trump wheel: Pebble, Leaf, Wave,
Flame, Flame, Wave, Leaf, Pebble. The dealer rotates clockwise (random first dealer); the player
left of the dealer leads the first trick of every round. (The 5-round short variant is not
implemented.)

**Predicting.** Everyone sets aside exactly `betCards` **suited** cards (never specials) face down;
the prediction is the sum of their suit values and the cards stay out of play. A prediction cannot
be changed. Visibility: rounds 1 and 8 are fully concealed. In rounds 2-7 the player(s) with the
highest total score (all tied leaders) predict first and their prediction value (not the cards) is
then shown to everyone; the others predict afterwards and stay hidden until the round's scoring.
Nobody ever sees another player's hand or set-aside cards before scoring. **Assumption:** the
sources say leaders "reveal first" and the others "may wait"; the engine makes the leaders bet
first (seat order from the dealer's left), reveals all leaders' values together once the last
leader has bet, then everyone else bets in seat order. Betting order has no hidden-information
effect because only the leaders' values are ever shown.

**Tricks.** The leader plays any card (not the Echo); each other player in clockwise order plays
one card. You must follow the lead suit (play a card of that suit) if you can, but a special card
may be played instead at any time; with no card of the lead suit you may play anything. The
highest trump wins; with no trump, the highest card of the lead suit wins; the winner leads the
next trick. A player who cannot follow (played a different suited card) is recorded as void in the
lead suit (public information, used by bots).

**Special cards.**
- **Titan** (15): the highest trump. If it leads, the lead suit is the trump suit.
- **Drifter** (15): the highest non-trump card, but any trump beats it. When led, the leader names
  the lead suit, which cannot be trump. As a follower it is just a 15 of the lead suit.
- **Wisp** (0): the lowest card of the lead suit (it loses to every other card of that suit, but
  beats cards of other, non-trump suits). When led, the leader names any lead suit, trump included.
- **Echo** (+0.5): counts as the card played immediately before it (same suit class, trump or lead
  suit) at half a rank higher, so it beats that card, including a special (Echo after Titan = trump
  15.5, after Drifter = 15.5 non-trump, after Wisp = lead suit 0.5). Behind a card that cannot win
  (an off-suit, non-trump card) it cannot win either. It can never lead. If a player must lead
  and holds only the Echo (only possible on the last trick), the Echo is forfeited, the lead
  passes to the left, the others play the trick, and that player scores **0 for the round**
  (**Assumption:** the source text for this penalty is ambiguous; "score 0 for the round" is the
  closest reading).

**Scoring.** Each trick won is 1 point. If tricks won equal the prediction exactly, add the bonus
for the player count. Scores accumulate over the 8 rounds. Highest total wins; ties are broken by
the most exactly-correct predictions, otherwise the victory is shared.

### Prediction implementation notes

- Engine `@cgo/prediction-engine`: `newGame`, `apply(state, seat, action)` (throws `RuleError`),
  `nextRound`, `legalActions`, `isLegal`, `viewFor`, `chooseBotAction(view, level, rng?, { budgetMs? })`,
  `botDelayMs`/`ANIM_MS`. Actions: `{type:"bet", cards:number[]}` and `{type:"play", card, suit?}`
  (`suit` only when leading a Wisp or Drifter). `PlayerView` hides every other hand and set-aside
  cards, and bets that are not public; `turn` is always one seat (betting is sequential, with the
  leaders first and their values revealed together).
- Bots: normal estimates each card's chance to win from the unseen cards and shown voids, sets
  aside the combination whose suit value best matches the estimate, and plays to hit the
  prediction (win cheaply when it needs tricks, duck and dump winners when it has enough, spoil
  an opponent with a shown prediction that is on target). Hard shortlists normal's moves and
  decides by determinized rollouts with a time AND simulated-move cap (the server passes
  `budgetMs: 5`). Easy is normal with noise and random slips.
- Server: `PredictionRoom` / `PredictionLobby` (bindings `PREDICTION_ROOM` / `PREDICTION_LOBBY`,
  migration `v6`) in `apps/worker/src/prediction/`, copied from the Bazaar Run server (multi-seat:
  2-6 players, `config { numPlayers }` in the lobby). Routes under `/api/prediction/`, stats key
  `prediction`. A round end waits 14 s for `nextRound` votes. `holdForDeal()` delays the first bot
  action of a round (still in the betting phase with no action yet) while a newly arrived human
  watches the deal. Smoke test: `apps/worker/scripts/smoke-prediction.mjs`.
- Web: `apps/web/src/games/prediction/` (debug hook `window.__pr`, CSS scoped `.pr`/`pr-`).
  Betting: drag suited cards to the prediction area (or tap them), then "Set aside". Playing:
  drag a card to the middle, or tap to select and tap again / press Play; Wisp and Drifter leads
  show suit buttons. Opponents are in one top row. Every deal, bet, play and trick sweep is a
  flight (translate + uniform scale only), with the real element hidden until it lands.

## Beetle Craps rules (authoritative for `packages/beetle-craps-engine`)

- 2-6 players (the public rules summary says 2-6 and gives no separate 2-player rule: with 2 players
  every offer simply has to be called, since nobody else can have the card). 64 cards: 8 beetle kinds
  (Rhino Beetle, Stag Beetle, Ladybird, Firefly, Scarab, Weevil, Tiger Beetle, Longhorn) x 8. A card is
  just its kind (integer 0..7). All cards are dealt one by one from a random seat, so with 3/5/6
  players a block of seats gets one more card. Hands are hidden, counts are public.
- A random seat starts. Turn ("offer" phase, actor = the offerer): pick a card from your hand, give it
  face down to any other player and claim one kind (true or a lie).
- Then the phase is "respond" and the actor is the **receiver** (`state.turn`):
  - **call** `{verdict: true|false}` ("the claim is true" / "it is a lie"): the card is revealed. If the
    receiver was right the last passer (the one who made the latest claim) takes it face up into their
    row, otherwise the receiver does.
  - **peek**, then **pass** `{to, claim}`: the receiver secretly looks, then must pass to a seat that
    has not seen the card (the original offerer and every earlier peeker have), with a new claim.
    When every other seat has seen it, peek is illegal and the receiver must call.
- The taker starts the next turn. A player loses when a row has 4 of one kind (checked on taking)
  or when it is their turn to offer and their hand is empty. The game ends at once; that seat is the
  only loser. `rematch(state)` deals a new game.
- Hidden info: the card in transit is visible only to seats in `transit.seen` (the offerer and
  peekers); all claims and the chain are public, as is `history` (every revealed card with its chain,
  used by bots to read how often a player's claims are true).

### Beetle Craps implementation notes

- Engine `@cgo/beetle-craps-engine`: `newGame`, `apply` (throws `RuleError`), `rematch`,
  `legalActions`, `isLegal`, `passTargets`, `viewFor`, `chooseBotAction(view, level, rng?)`,
  `botDelayMs`/`ANIM_MS`. Actions `offer {card,to,claim}`, `call {verdict}`, `peek`, `pass {to,claim}`.
  Events carry no hidden card (`offer`/`pass` do not name it; `reveal` does).
- Bots share one expected-cost model (danger of taking a kind rises with the row count; instant loss
  at 4 or with an empty hand). Receiving: belief the claim is true from the claimant's honesty and
  card counting (kinds not yet face up or in my hand), then compare true / false / peek-and-pass.
  Offering and passing: pick (card, target, claim) by how the target will likely react. Normal uses a
  flat honesty prior and a simple target model. Hard adds the public `history` lying statistics, models
  the target as a cost-minimising receiver (including its own danger) and picks by soft-max, which
  mixes bluffs. Easy is normal with noisy beliefs and random slips. All are cheap (< 1 ms), so no budget.
- Server: `BeetleRoom` / `BeetleLobby` (bindings `BEETLE_ROOM` / `BEETLE_LOBBY`, migration `v7`) in
  `apps/worker/src/beetle-craps/`, adapted from Prediction. No rounds, so no `nextRound`. The seat on
  the clock (AFK timer, bot scheduling, away handling) is always `state.turn`, which is the receiver
  while a card is in transit. `holdForDeal()` delays the first bot move of a game (no move yet).
  Routes under `/api/beetle-craps/`, stats key `beetle-craps`. Smoke: `scripts/smoke-beetle.mjs`.
- Web: `apps/web/src/games/beetle-craps/` (debug hook `window.__bc`, CSS scoped `.bc`/`bc-`).
  Opponents in one top row with their face-up rows as small tokens with counts (glow at 3 of a kind),
  the card in transit in the middle with the chain of claims, my row and hand at the bottom. Offer:
  drag a card onto a player (or tap card, tap player); the card flies to the middle and the beetle
  picker appears. Receive: True / False / Peek & pass; after peeking the card turns face up for you,
  pick a player who has not seen it and a claim. Deal, offer, peek flip, pass, reveal flip and the
  card landing in the taker's row are flights (translate + uniform scale only, real element hidden
  until landing).
## Insurrection rules (authoritative for `packages/insurrection-engine`)

Unofficial recreation of the rules of the bluffing card game Coup. 2-6 players; 15-card court deck,
3 each of 5 roles: Treasurer, Infiltrator, Corsair, Envoy, Sentinel. Each player starts with 2 face-down
influence cards and 2 coins (standard setup also for 2 players: the public rules summary gives no
special 2-player setup, so none is implemented; the setup lives in `playerCounts.ts`). Random first player.

- One action per turn: Income (+1); Foreign Aid (+2, blockable by anyone as Treasurer, not challengeable);
  Overthrow (pay 7, target loses influence, unblockable; mandatory at 10+ coins); Tax (Treasurer, +3);
  Assassinate (Infiltrator, pay 3 up front, target loses influence, target may block as Sentinel);
  Steal (Corsair, up to 2 coins, target may block as Corsair or Envoy); Exchange (Envoy: draw 2,
  keep as many as held, return the rest, deck reshuffled).
- Challenge: any other living player may challenge a role claim (action or block), first received wins.
  If the claimer holds the role the challenger loses an influence and the shown card is shuffled into
  the deck and replaced by a draw (same slot); otherwise the claimer loses an influence and the action
  or block fails. A failed challenge of the assassin still lets the target block; a bluffed block that
  is caught lets the action through (an assassination then takes the target's last card). Assassination
  coins are kept when blocked but refunded when the assassin is caught bluffing.
- Losing influence: the player picks which card to turn face up (automatic with one card). Zero cards =
  eliminated (coins return to the treasury, which is unlimited). Last living player wins; rematch supported.
- Phases: `action` -> `window` (stages `challengeAction`, `block`, `challengeBlock`; actions `allow`,
  `challenge`, `block`; closes when all eligible seats allowed, or via the `windowTimeout` action) ->
  `lose` (choose a card) / `exchange` (choose cards to keep) -> next turn; `gameOver`.
- Hidden information: own face-down cards only. Counts, revealed cards, coins and the public event log are
  visible; exchange draws are visible only to the actor.

### Insurrection implementation notes

- Engine `@cgo/insurrection-engine`: `newGame`, `apply(state, seat, action)` (throws `RuleError`),
  `legalActions`/`legalFromView`, `isLegal`, `viewFor`, `chooseBotAction(view, level, rng?, { budgetMs? })`,
  `botDelayMs`/`ANIM_MS`, `WINDOW_MS` (8000). Bots (PlayerView only): normal weighs economy, bluff risk and
  target threat and rarely challenges; hard tracks claims/reveals/exchanges (likelihood-ratio card beliefs),
  mixes bluffs by how believable they are and challenges calibrated; easy is noisy. Self-play: hard beats
  normal (~63% in 2v2 at 4p), normal beats easy (~62-68%).
- Server: `InsurrectionRoom` / `InsurrectionLobby` (`INSURRECTION_ROOM` / `INSURRECTION_LOBBY`, migration
  `v8`) in `apps/worker/src/insurrection/`, routes `/api/insurrection/`, stats key `insurrection`. One
  multiplexed alarm; each open window gets one `window` timer keyed by `GameState.stageVersion` (not re-created per
  commit), and bots answer one action per alarm (quickly after an `allow`). Window answers stay valid for the
  stage they were made in (version between `stageVersion` and `version`); other actions need an exact version.
  State messages carry `windowInMs` for the countdown. No round end: only `rematch` after game over.
  Smoke test: `apps/worker/scripts/smoke-insurrection.mjs`.
- Web: `apps/web/src/games/insurrection/` (debug hook `window.__ins`, CSS scoped `.ins`/`ins-`). Fixed-height
  regions (opponent row, timeline, countdown bar, prompt, action area, own cards) so nothing shifts. Actions:
  tap (targeted: then tap an opponent) or drag onto an opponent; bluffs are marked. Coin, reveal, replacement,
  lose and exchange flights use translate + uniform scale only, with real elements hidden until they land.

## Quantum Cats rules (authoritative for `packages/quantum-cats-engine`)

- Cards: five copies of each number; no printed colour. Colours are declared on play: red (trump), blue,
  yellow, green. Board: 4 colour rows × 9 number columns, one space per colour/number.
- By player count (`playerCounts.ts`): 5p numbers 1–9, deal 9, 7 tricks; 4p 1–8, deal 10, 8 tricks (the 9
  column is blocked); 3p 1–6, deal 10, 8 tricks; 2p 1–5, deal 10 each + 5 to a centre pile, 8 tricks (columns
  6–9 blocked). Rounds = number of players; the start player is random in round 1 and then moves one seat on.
- Round: everyone sets one card aside at the same time (out of the round). Then predictions in seat order
  from the start player (3p: 1, 3 or 4; 4–5p: 0–4; 2p: none). The start player leads the first trick.
- Declaring (card n, colour c) is legal iff space (c, n) is empty and the player still has marker c. The leader
  may not declare red until a token is in the red row, unless no other colour is possible with any card in hand.
  A follower who declares a colour other than the led one loses the led-colour marker (if still held). Follow
  suit is not compulsory. The highest red wins, else the highest of the led colour; the winner leads next.
  Play stops when everyone has one card left (that card is unused).
- Paradox: when the player to act has no legal (card, colour), the engine ends the round at once (event
  `paradox` with the revealed hand); the current trick has no winner and its tokens stay.
- Scoring: +1 per trick; bonus = largest orthogonally connected group of own tokens if tricks == prediction
  (2p: tricks <= 4). The paradox causer scores −1 per trick and no bonus. Highest total wins; ties go to the
  best final-round score; still tied = shared win (`winners` array).
- 2 players: 3 of the 5 centre cards are revealed; each number puts a neutral token in green, a duplicate also
  in yellow, a third copy in blue. One space stays empty at round end (expected).
- ASSUMPTIONS (not printed in the rules text): 4 and 5 players may predict 0–4; the board's number columns are
  in plain 1–9 order and the colour rows are red, blue, yellow, green from top to bottom (adjacency for the
  group bonus follows this layout).

### Quantum Cats implementation notes

- Engine `@cgo/quantum-cats-engine`: `newGame`, `apply(state, seat, action)` (throws `RuleError`),
  `nextRound`, `legalActions`, `seatsToAct` (all seats still choosing during the simultaneous set-aside step),
  `legalMoves`/`whyIllegal` (shared with the UI), `viewFor`, `chooseBotAction(view, level, rng?, { budgetMs?, maxMoves? })`,
  `botDelayMs`/`ANIM_MS`. Actions: `discard {card}`, `predict {n}`, `play {card, colour}` (colour index 0–3).
- Bots (PlayerView only): normal scores each (card, colour) by trick intent (short of the prediction, exactly
  on it, or past it), the (card, colour) options the rest of the hand keeps (paradox avoidance, marker loss)
  and adjacency to own tokens. Hard plays the best six candidates out to round end on sampled deals of the
  unseen cards (heuristic rollouts), capped by time and simulated moves (`SERVER_HARD_BUDGET_MS` = 3 on the
  server, 40 in solo). Easy is noisy. Self-play (4p): hard ~9.3 vs normal ~4.8 points per game; normal beats easy.
  Paradoxes are frequent by design (4p fills all 32 spaces exactly).
- Server: `QuantumRoom` / `QuantumLobby` (`QUANTUM_ROOM` / `QUANTUM_LOBBY`, migration `v10`) in
  `apps/worker/src/quantum-cats/`, routes `/api/quantum-cats/`, stats key `quantum-cats`. All bot levels are
  computed server-side. A `discard` action skips the stale-version check (simultaneous step, own seat only).
  Smoke test: `apps/worker/scripts/smoke-quantum-cats.mjs`.
- Web: `apps/web/src/games/quantum-cats/` (debug hook `window.__qc`, CSS scoped `.qc`/`qc-`). Pick a card,
  then a colour button (illegal ones disabled with the reason), or tap a glowing board space.
## Ninety-Nine Up rules (authoritative for `packages/ninety-nine-up-engine`)

Recreates the 2022 card set with the 1980s rules, as decided by the owner. 2-8 players.

- Deck, 112 cards (codes in `playerCounts.ts`): 0 x8; 1-9 x6 each; 10 x10; Minus ten x10; Reverse x10;
  Play two x10; "99" x10. Deal 4 each (one at a time, starting left of the dealer). The running total
  starts at 0 every round; play starts left of the dealer and goes clockwise (seat + 1).
- Turn: play one card, the total updates, draw back to 4. When the draw pile is empty the discard pile
  except its top card is shuffled into a new draw pile (if that is still empty the hand stays short).
- Numbers add their value. Minus ten subtracts 10 and the total may go below zero. Reverse: total
  unchanged, direction flips. Play two: total unchanged; the next player must play two cards, drawing
  after each. A Reverse or Play two played as either of those two cards passes a fresh two-card
  obligation on (to the next player in the, possibly new, direction); Play twos never stack beyond two.
  The 99 card can never be played.
- Bust: the player to move has no card that keeps the total at 99 or below (only 99s, or numbers that
  overflow). The engine detects this itself right after the previous move (there is no "bust"
  action); it can chain in Sudden death.
- **Tokens** (default; quick play and every public room): 3 tokens each. A bust costs a token and ends
  the round (phase `roundEnd`, then `nextRound`: fresh shuffle and deal for the living players, total 0,
  direction clockwise). Busting with 0 tokens eliminates. **Sudden death** (private rooms and solo
  only): a bust eliminates at once, the busted hand goes to the bottom of the discard pile, play goes
  on with the next living player in the current direction at the same total. Only in this mode a
  player whose hand is exactly four 99s may `swap` them for four new cards instead of playing. The
  last living player wins.

### Ninety-Nine Up assumptions

Ambiguities resolved for the engine (change them in `game.ts` if the owner decides otherwise):

1. **Who starts after a bust (Tokens):** the player who busted leads the next round (the dealer is
   shown as the living player before them). If they were eliminated, the next living player clockwise
   leads. The very first dealer is random.
2. **Reverse with two players** is a plain 0, also under a Play two obligation (it does not pass the
   obligation back). With more than two players alive it reverses (in Sudden death "two players"
   counts the living ones).
3. **Reverse as the first of two forced cards** ends the turn and passes the two-card obligation; the
   player does not play their second card. Same for Play two.
4. **Busting under a Play two obligation** (either card) is a normal bust; in Sudden death the next
   player owes only one card.
5. **Swap (Sudden death):** allowed only when the hand is exactly four 99s. It does not count as a
   played card (a pending Play two obligation remains); the 99s go to the bottom of the discard pile
   and four new cards are drawn. Holding four 99s in Tokens mode is simply a bust.
6. **Sudden death bust:** the busted player's cards go to the bottom of the discard pile (so the top
   card stays the last one played). Direction and total are unchanged.
7. Hands are shown sorted; card identity is all that matters.
8. With 8 players the deck still has 80 cards after the deal, so there is no shortage.

### Ninety-Nine Up implementation notes

- Engine `@cgo/ninety-nine-up-engine`: `newGame({numPlayers, mode, seed})`, `apply` (throws `RuleError`),
  `nextRound`, `legalActions`, `isLegal`, `viewFor`, `chooseBotAction(view, level, rng?)`, `botDelayMs`/`ANIM_MS`.
  Actions `play {card}` and `swap`. Events: `start`, `play`, `draw` (count only), `reshuffle`, `swap`,
  `bust`, `roundEnd`, `gameOver`. The view shows only the viewer's hand, counts for others, and the
  public discard composition (`discardCounts`) for card counting.
- Bots (levels easy/normal/hard only, all computed by the server): normal plays its highest fitting
  number and spends escape cards (0, Reverse, Play two, Minus ten, kept in that order) only when no
  number fits. Easy plays randomly 60% of the time. Hard, once the total is 60+, runs 40 short rollouts
  per decision (hidden cards dealt at random from the unseen pool, round played on with the normal
  policy) and deviates from the normal choice only when the rollouts clearly prefer another card (for
  example a Play two aimed at a likely stuck neighbour, or keeping an escape). About 0.6 ms worst case
  locally. Simple static variants (other escape orders, early Play two attacks, playing low numbers)
  all tested worse than or equal to normal over thousands of games; the game is largely luck.
- Server: `NinetyNineRoom` / `NinetyNineLobby` (bindings `NN_ROOM` / `NN_LOBBY`, migration `v9`) in
  `apps/worker/src/ninety-nine-up/`, adapted from Frame-0 (rounds with `nextRound` votes and the
  `ADVANCE_MS` auto-advance) without browser bot delegation. HTTP routes live in
  `apps/worker/src/ninety-nine-up/routes.ts` (one call from `src/index.ts`). `RoomInfo.mode`; the host
  may change `mode` in the lobby of a private room (`config {mode}`); public rooms are always Tokens.
  Stats key `ninety-nine-up`. Smoke: `scripts/smoke-ninety-nine-up.mjs`.
- Web: `apps/web/src/games/ninety-nine-up/` (debug hook `window.__nn`, CSS scoped `.nn`/`nn-`). Opponents
  in a top row (card backs, tokens), a pressure gauge with the total, discard and draw piles and the
  direction in the middle, a short log, my hand at the bottom (tap or keys 1-4; unplayable cards are
  greyed out). Round-over and game-over dialogs.

## Star Traders rules (authoritative for `packages/star-traders-engine`)

Unofficial recreation of the rules of CATAN – Starfarers Duel, 2 players. All names are our own
(factions Lumen / Verdani / Vey / Orrin, target planets Halcyon / Vesper / Ondra / Kethis, currency
"credits"). **Every number and card lives in one file: `packages/star-traders-engine/src/data.ts`**
(cards, missions, modules, build costs, dice, start values). Card numbers and effects follow the
published card list; only names and art differ.

- Resources ore, fuel, carbon, food, goods (cargo cap 2 each, 3/4 with Cargo Hold L1/L2) and tech
  (lab cap 4). Start: 22 credits for the starting player, 25 for the other; 1 goods, 1 tech, boosters
  [1,1], cannons [1,1], one colony ship and one trade ship, one starting colony (Cinder Reach fuel on 1
  / Pale Harbor carbon on 1, 1 VP each).
- Setup: each player secretly picks 2 of the 6 modules at level 1 (revealed together).
- Turn: (1) the orange die (1,1,2,2,3,3) is rolled. Both players' colonies with that number produce
  (one colony per player; the active player chooses if two useful ones apply). Lab Wing / Fabricator
  give tech / goods on their numbers. (2) Flight: choose one of 4 sectors (9 cards each). Speed =
  boosters + die; actions = 2 (Bridge 3/4). Cards are revealed one at a time up to the speed; on each
  card at most one action (trade, trade station, colony, missions — several missions on one target
  planet count as one action). Pirates (toll 3 credits) are paid or fought: cannons + blue die vs
  pirate cannons + blue die, the flyer wins ties; a win takes the pirate (fame) and one resource of
  choice, a loss ends the flight and may destroy a booster/cannon/module. (3) Trade phase: up to 2
  trade stations visited, Freight Bay purchases from the opponent, builds, end turn.
- Trade planets buy and sell their item at one price, as much as fits; outposts trade a fixed number
  of times. Trade stations cost a trade ship and give 1 friendship; colonies cost a colony ship and
  give 1 VP. A card taken into a player's area is replaced on the path by the top reserve card.
- VP: colonies, level 2 modules (one of each module type can be level 2 in the whole game), mission
  VP, Envoy card (most friendship, at least 3) and Hero card (most fame, at least 3), ties = nobody.
  10 VP during your own turn wins.

### Star Traders assumptions

1. **Blue die is 1–6** (the real die faces were not available).
2. **Embassy card ("Harmony", the "Median" planet)** gives 2 friendship icons when a trade station is
   built there, instead of VP. It cannot be traded with.
3. Both players get the **same level 1 module set**; level 2 upgrades are one per module type.
4. **Opponent's colony production** is chosen automatically (the resource they hold least of with
   room); the active player picks only when two different useful resources are possible.
5. The **server rolls and reveals** everything; pirate identity is hidden from the flyer (and
   spectators) until pay/fight is chosen, but the opponent sees it.
6. **Sector knowledge:** cards that were seen in a sector are shown as a public, unordered "known"
   set; stack order is never sent. After a flight all flown cards go back, the sector is refilled to
   9 from the reserve and shuffled.
7. **Star Charts** (navigation): before the flight the flyer looks at the top 2/3 cards and chooses
   their order on top or sends them to the bottom (the first listed bottom card goes deepest).
8. **Freight Bay** price (3 credits) goes to the opponent.
9. **Mission rewards** of "1 resource of choice" use the same `reward` step as pirate wins.
10. **Flight auto-ends** when actions run out, or the speed is used up / the stack is empty and the
    current card offers nothing more.
11. **Safety valve:** after 300 turns the game ends; more VP wins, then more credits, else a draw.

### Star Traders implementation notes

- Engine `@cgo/star-traders-engine`: `newGame`, `apply(state, seat, action)` (throws `RuleError`),
  `legalActions`, `isLegal`, `viewFor`, `chooseBotAction(view, level, rng?)`, `botDelayMs`/`ANIM_MS`,
  plus rule helpers (`quoteTrade`, `buildError`, `missionPayable`, ...) that the UI uses to show prices
  and greyed-out builds. Steps: `setup → produce → explore → navigate → card/pirate/reward/damage →
  trade`, then `endTurn`.
- Bots (easy/normal/hard, all server-side, well under 2 ms): ranked goal list (builds and missions by
  value/cost), need vector from the top goals, trade utility, sector scoring from the known cards and
  pirate win probability; hard also infers the possible pirates from public information. Over 300
  games hard beats normal ~2:1 and normal beats easy ~3:1.
- Server: `StarRoom` / `StarLobby` (bindings `STAR_ROOM` / `STAR_LOBBY`, migration `v11`) in
  `apps/worker/src/star-traders/`, routes `/api/star-traders/...` in `routes.ts`, stats key
  `star-traders`. Smoke: `scripts/smoke-star-traders.mjs` (default port 8795).
- Web: `apps/web/src/games/star-traders/` (debug hook `window.__st`, CSS scoped `.st`/`st-`). Opponent
  ship panel, the four sector stacks with known-card dots, the open missions, the flight path (scrolls
  sideways), the step-specific action panel with a trade box, and my ship panel. On phones the
  panels stack in one column.

## Web client (Vite + Preact, GitHub Pages)

- `VITE_SERVER_URL` env var for the worker base URL (default `http://localhost:8787`).
  Vite `base` must be configurable (`VITE_BASE`, default `/`) because Pages serves under `/<repo>/`.
- Hash-based routing, see "Routing and hub". Pick & Play lives under `#/pick-and-play`.
- `GET /api/stats` (worker) aggregates per-game live stats for the hub; `/api/lobby` still works.
- Pick & Play screens: Home (name entry, Quick Play, Create private room, Join by code, Play solo vs bots,
  How to play), Room lobby (seats, bot fill, share link, host controls), Game table, Round
  results, Game over.
- **Solo mode** runs the engine + bots entirely in the browser (no server).
- **Table:** your hand at the bottom, large; opponents around the table, each showing a
  fan of card **backs** with exactly their hand size. Active show in the centre with
  owner highlighted. Score chips per player (captured, tokens, Pick & Play available).
- **Where cards come from (core feature):** animate every event from the exact
  slots involved: a show lifts the specific back positions `start..end` out of that
  opponent's fan and flies them to the centre; a scout flies the card from the left/right
  end of the show into the exact `insertAt` gap in the receiver's fan (with a flip
  animation if flipped). Hand flips animate the whole fan rotating. Keep a short action
  log ("Mara showed a 3-card run from positions 4–6", "Bot Pip scouted the left 7, flipped,
  into slot 2"). Option (default on): opponents' public cards (`known`) are drawn on
  their backs as a faint value — the "memory aid" a careful player would have.
- Your turn: select contiguous cards (click first and last, or drag) → valid
  combinations highlight and the Show button shows whether it beats the active show.
  Scout: click an end card of the active show, toggle flip, then click a gap in your
  hand to insert. Pick & Play: toggle mode, do the scout, then the show.
  Disable illegal choices; use `isLegal` from the engine.
- Original visual identity: card faces with the top value large and the bottom value
  small and upright at the bottom edge; each value 1–10 gets its own colour and simple
  geometric motif (pure CSS/SVG). Pick & Play wordmark in SVG. Card back: original pattern.
  Responsive down to phone width (hand scrolls horizontally / overlaps on narrow screens).
  Light and dark themes.
- Accessibility: keyboard selection, aria labels with card values.

## Deployment

- Worker: `wrangler deploy` from `apps/worker` (user's Cloudflare account; free plan works
  with SQLite-backed Durable Objects). Set `ALLOWED_ORIGINS` to the Pages origin.
- Web: GitHub Actions workflow builds `apps/web` with `VITE_SERVER_URL` from a repo variable
  and `VITE_BASE=/cardgamesonline/`, and deploys to Pages.

## Bot level, AFK and away handling

- **Levels**: easy, normal, hard, inhuman (shown as Weak, Medium, Strong, Inhuman; the internal ids stay). Inhuman is an honest (PlayerView-only) search bot with a large
  time budget (about 0.4–1.5 s per decision): the hard search plus an exact cooperative solver (`solve.ts`) run on every sampled deal
  (a card also wins a deal when some line completes all tasks) and eager communication (every seat reveals at the first window); it is offered in solo and private rooms, never in public rooms.
- **Endgame and reveals (bots)**: with 3 or fewer tricks left the normal bot samples a few consistent deals and lets the exact solver vote (capped at 150 solver nodes, no clock);
  hard adds the solver to its search at 4 or fewer tricks. A teammate that could decline to take a trick (voluntary ruff/overtake) is assumed to do so when taking it hurts the
  table. A card announced in the reveal window is not played in the very next trick (communication scoring avoids likely-led cards, play scoring and search carry a small penalty);
  `Communication.at` records the trick count at announcement.
- **Where bots run**: easy/normal run on the server. Hard and inhuman never run on the server (Workers CPU
  limits): the room sends `botTurn { seat, level, view, delayMs }` to one connected, seated human whose
  `hello` had `canBot: true` (sticky "driver"), the browser computes the move in a Web Worker
  (`shared/botRunner.ts` + each game's `game/bot.worker.ts`) and answers `botAction { seat, action, version }`
  after `delayMs`. The server accepts it only from that driver for the pending seat/version and applies it
  like any move. A fallback timer (delay + `CLIENT_BOT_BUDGET_MS[level]` + a few seconds) plays a cheap
  normal-level move if no answer arrives, so nothing stalls without a capable browser. Trade-off (accepted):
  the driver's browser sees that bot's hand. Solo games run hard/inhuman in the same Web Worker.
- **Per-bot levels**: every bot seat has its own level. Private-room hosts set one with
  `seatLevel { seat, level }` (lobby or mid-game) or all at once with `config { botLevel }`; solo setup has
  an "All bots" control plus one per bot (`levels=` in the solo URL, `level=` still applies to all).
- **Private rooms** have a visible default `botLevel` (default normal) used for new bot seats,
  including bots that take over. It is set at creation (`POST /api/rooms { botLevel? }`) and the host can
  change it with `config { botLevel }` in the lobby and also mid-game (never `numPlayers` mid-game).
  **Public rooms** have no difficulty option: every bot seat gets a random level (re-rolled for each new
  bot and on rematch), and it is hidden: the worker omits `botLevel` from `RoomInfo`/`SeatInfo` for public
  rooms and rejects `config { botLevel }`. `POST /api/quickplay { fresh: true }` ignores any `botLevel`.
  Solo mode has its own picker, changeable mid-game.
- **Disconnected**: socket closed. **AFK**: connected, but on the clock (play turn or undecided flip) for
  `AFK_MS` / `AFK_FLIP_MS` (both 90 s), only while at least two humans are present (a lone human among bots never gets an AFK countdown). The seat on the clock gets `afkInMs`, and its player sees a
  countdown for the last 20 s ("A bot will take over in N s" / private: "Others can continue without you in N s") with a "Keep playing" button that sends `stillHere` (any move also resets it); the server rebroadcasts room info whenever a timer starts, stops or resets. Timers (`afk`, `takeover`) live in the Room's persisted timer list and the
  single alarm, so they survive hibernation.
- **Public rooms**: after `TAKEOVER_MS` (disconnect) or AFK, a bot takes the seat automatically. The
  player can take it back (`reclaim`, or by reconnecting).
- **Private rooms**: nothing automatic. After the timeout the seat is flagged `absent` (status `away` or
  `disconnected`) and every other seated human sees "X seems to be away - Continue without them"
  (`continueWithout { seat }`); the first press gives the seat to a bot. If the absent player acts or
  returns first, the flag clears. A replaced player can `reclaim` the seat.
- `GET /api/lobby` -> `{ joinable, playersOnline }` (served by the Lobby DO, no per-room calls) drives the
  Home page's Quick play label.

## The Group rules (authoritative for `packages/the-group-engine`)

Cooperative trick-taking for 3-5 players: the whole table wins a mission or loses it. This is an unofficial
recreation of the rules of a published cooperative trick-taking game; every task text, the task catalog's
difficulty numbers and the 30-mission campaign are our own.

**Cards.** 40 cards: four colours (pink, blue, green, yellow) numbered 1-9 and four *summit* cards (trumps)
numbered 1-4. A summit card always beats a colour card; the highest summit in a trick wins it, otherwise the
highest card of the colour led wins. A card led must be followed by every player who can (summit cards are a
suit like any other: a led summit must be followed). A player without the led suit may play anything. Only
following cards can win, apart from summit cards. A trick winner leads the next trick; the captain leads
the first one. A player is never forced to win.

**Deal.** All cards are dealt, 10 each for 4 players, 8 each for 5. With 3 players one random player gets 14
cards, the others 13; only 13 tricks are played, so that player ends the mission with one unplayed card
(any of their choice; if it is the summit 4, it simply never wins anything). The UI tags the seat. The holder
of summit 4 is the **captain** for the attempt. If the dealt cards make a summit task unplayable for every
possible owner (see "Redeal"), the cards are shuffled and dealt again; the tasks stay and no attempt is counted.

**Tasks and the offer.** A mission has a *target difficulty* (campaign: table in `missions.ts`, free play: chosen).
Tasks are drawn at random until their difficulty values (1-6, per player count) add up exactly to it. No task
repeats. The offer must be playable (see "Conflicts"). Task cards apply only to the player who takes them.

**Task draft** (phase `draft`). Starting with the captain and going clockwise, each player takes one task; the
captain keeps going round again if tasks remain, so players may hold different numbers of tasks. The captain
may not take a *captain-comparison* task (more/fewer/same tricks as the captain) nor "win no summit cards"
(he holds the 4): if only such tasks are left he must still take one. **Passing:** only when the offer has
*fewer tasks than players* may a player pass (the captain too), and only while enough players remain behind
him in this round to take all remaining tasks: after one round every task must be taken. With as many tasks as
players or more nobody may pass. (Rulebook p.9-10.) The `captainExtra` modifier makes the captain pick twice in
a row and disables passing for that draft.

**Distress signal** (phase `signal`, after the draft, before any communication). It is a joint decision:
players vote in turn order starting with the captain, each choosing *no*, *left* or *right*. A single *no* ends
the vote, no signal. Later voters can only join the direction already voted. If every seat votes the same
direction, everybody passes one non-summit card from their hand to the neighbour on that side (simultaneously and
hidden; "left" is the next seat clockwise). Cost (rulebook p.14-15): the first time it is agreed in a mission,
the token becomes *active* and the mission's logbook entry gets one extra attempt (`result.attempts = tries
used + 1`). The token stays active for the whole mission, over failed attempts; at the start of each later
attempt the vote is repeated (all pass or nobody), and then it costs nothing more. It is cleared when the
mission is won.

**Predictions** (phase `predict`, only when a *predict* task is in play, after the signal so a passed card
counts). Each owner enters a whole number 0..number of tricks. An *open* prediction is announced to everybody, a
*hidden* one only shows that it has been made (the number is revealed at mission end). The task succeeds only
with exactly that many tricks. Communication is already allowed in this phase.

**Communication** (rulebook p.5-7). Once per player and attempt, after the task draft and the signal, only
while no card is in the current trick: show a colour card from the hand (never a summit) and say it is the
*highest*, the *lowest* or the *only* card of its colour in the hand. The statement must be true when made. The
token's meaning is fixed: later play may make it untrue (the "highest" card becomes the only one) and it is not
moved. The card stays in the hand and is played normally; a reminder shows that it is "told". The `noComm`
modifier switches it off for a mission.

**Reveal window.** Because one may reveal before any trick, play does not start at once: whenever a trick is
about to begin (after the predict step, and after every trick that does not end the mission) the engine sets
`revealPending` to every seat whose token is unused, with at least two cards and a non-summit card (never with
`noComm`). Those seats act in parallel (`seatsToAct`): `communicate` or `{ type: "passReveal" }` removes the seat;
the leader cannot play (`reveal_window`) until the list is empty. Seats that already communicated are skipped, so
there is no window at all once everybody has revealed. A seat that passed may still communicate while the trick is
empty. Old saves without the field have no window. Bots decide at once inside `pendingBotCommunication` (heuristic
communication, else pass), computed server-side for every level; `passReveal` skips the stale-version check.
The UI shows "Reveal a card or continue" with a "No reveal" button (plus Communicate and a client-side "Don't ask
me again this mission" auto-pass), and others see "Waiting for X, Y to decide on revealing...".

**Task symbols (web).** `ui/Symbols.tsx` maps every task spec to a short glyph row (card chips, colour symbols,
number chips, a trick icon, `<=` for "won with", a cross for none/never, `=`/`>=`/`<=` counts, `#1`/`last` positions).
Opponents' task cards are symbol chips (wrapping in a fixed-height row), own and offer cards show symbols above the
full text, the full text is the tooltip/aria-label, and the help sheet has a legend (`LEGEND`).

**Playing and ending.** After each trick every pending task is evaluated by `evalTask` (generic over the
task's spec, from public information only). A task is *done* as soon as it can no longer fail and *failed* as
soon as it can no longer succeed (early failure). A single failed task loses the mission at once; when every
task is done the mission is won at once, even with cards left. Order tokens (`ordered` modifier) make a task
fail if it finishes while a lower-numbered task is still open (done together in the same trick is fine).

**After a loss.** The same tasks are kept for the next attempt (rulebook p.11: players choose to keep or redraw)
by default; the players may press *New tasks* to draw a fresh offer of the same difficulty instead (server
auto-advance keeps the tasks). The cards are always dealt again and the draft starts over.

**Conflicts in an offer** (rulebook p.13-14). `conflictFlags(a, b)` reports whether two tasks can never both
be satisfied by different owners (`diff`: the same card, the same trick position, more tricks demanded than
exist, two "most tricks" tasks, more summit cards demanded than exist) or by one owner (`same`: win a card and
win none of its colour, win the first trick and win none of the first three, incompatible trick counts). An
offer is *playable* if no pair has both flags, and a pair that only conflicts across owners is allowed only
when there are more tasks than players (somebody must hold both). The builder retries until the offer is
playable and the captain has enough tasks he may take. Bots avoid taking a task that conflicts with one of
their own or with a task a teammate already holds.

**Redeal conditions** (`dealIsDead`). Summit tasks can be impossible for any owner because of the way the
summit cards are spread. For each way of grouping the four summit plays into tricks (a seat plays at most one
card per trick, the holder of the highest summit in a trick takes all of them) we compute what a seat can win;
a deal where no seat could win exactly the set the task asks for ("exactly n summit cards", "this summit and no
other", "n tricks with a summit") is redealt. "Win a card with summit k" is also dead when one hand holds both the
card and the summit k, and "win a card with any summit" when no other hand holds a summit.

**Task kinds** (spec in `types.ts`, text in `catalog.ts`, evaluator in `tasks.ts`; "colour cards" never include
summit cards; every win/avoid is about cards in tricks the owner wins):
specific cards (win a card, several, a card with a card, with any summit, a value with a value, a trick with a
winning card of a value, a card in the last trick); counts (at least / exactly n colour cards of a value, all four
of a value, at least / exactly n of a colour, one of each colour, a whole colour, none of a colour or two, none of a value or several,
more of one colour than another, equal counts of two colours overall or within one trick); summit cards (exactly n,
exactly these and no other, n tricks won with a summit); trick counts (exactly, at least, at most, predictions, more /
fewer / equal to the captain, more than every other, fewer than every other, more than all others together);
timing (first, first k, last, first and last, only first, only last, trick k, none of the first k, a run of
at least n, a streak of exactly n, never twice in a row, never lead with given colours); trick contents (only odd,
only even, total above, below or within a range, every card above or below a number, all four colours, never win with
a high card). Totals depend on the player count, so those tasks exist once per count with their own thresholds.

**Difficulty calibration.** `src/difficulty.ts` is generated by `scripts/calibrate.ts`: each task is played alone
(owner = the seat whose hand suits it best, normal bots, signal and communication enabled) a few hundred times per
player count; the success rate p maps to 1 (p >= 0.90), 2 (>= 0.75), 3 (>= 0.55), 4 (>= 0.35), 5 (>= 0.18), 6 (>= 0.05);
tasks below 5 % are not used at that count. The values are therefore estimates of what our bots achieve, not
copied numbers. Rerun the script (see its header) after changing the bots or the task list.

**Modifiers.** `noComm`, `ordered { count }` (first count tasks carry order tokens) and `captainExtra`, set by the
campaign table. Not implemented from the original: the real-time, currents, shared-token and volunteer variants,
and the 2-player ghost-crew variant.

## The Group server

Cooperative trick-taking, 3-5 players. Durable Objects `GroupRoom` / `GroupLobby` (bindings `GROUP_ROOM` /
`GROUP_LOBBY`, migration `v4`), code in `apps/worker/src/the-group/`, routes under `/api/the-group/`
(`quickplay`, `lobby`, `rooms`, `rooms/:code`, `rooms/:code/ws`), and `games["the-group"]` in `/api/stats`.
Same structure as Bazaar Run (hibernation, one multiplexed alarm, AFK/takeover/reclaim, chat, spectators)
with these differences:

- **Turn driver.** Phases: `draft` (seat `turn` takes a task or passes), `signal` (vote seat by seat; if it is
  unanimous a pass step follows with `turn` = -1 where every seat must pass a card), `predict` (`turn` = -1; every
  owner of an open prediction task must enter a number), `play`, `missionEnd`. The engine's `seatsToAct(state)` lists
  who must act; the room uses it for bots and AFK timers. Every human who still has to act has its own AFK timer;
  bots act one per alarm after a short delay; a seat taken over by a bot acts as well. A game saved by an older
  engine version (other task ids / state shape) cannot be resumed and returns to the lobby. Communication is accepted from any human while the trick is empty; bots decide in the reveal window
  (communicate or `passReveal`) server-side, one action per alarm with a short delay.
- **Bots.** One action per alarm, hard bot with `budgetMs: 3` (the engine turns it into a simulated-move cap).
- **Missions.** After `missionEnd` the server calls `nextMission` after `ADVANCE_MS` (default 10 s; any seated
  human can send `nextMission` earlier, optionally with `newTasks: true` after a loss): a win moves to the next
campaign mission, a loss retries with the same tasks (auto-advance always keeps them). It stops
  auto-advancing once the campaign is complete. There is no rematch.
- **Host config (private rooms).** `numPlayers` 3-5 and `mode` only in the lobby; `mission` (campaign) and
  `targetDifficulty` (free) in the lobby or between missions (applied at the next deal); `botLevel` any time.
  Creation body: `{playerId, isPublic, numPlayers, botLevel?, mode?, mission?, targetDifficulty?}`.
- **Public quick play.** Settings are fixed and bot levels are random and hidden. Unless the request names
  mission settings, a new room is campaign starting at a random mission 1-8 (75 %) or free play with target
  `round(1.5 * players)` (25 %).
- Actions are validated strictly in `parseAction`; stale `version` is rejected with `stale`.
