# Card Games Online

**Play now: https://leozit350.github.io/cardgamesonline/**

Free card games you can play in your browser: online with friends, in public games, or solo
against bots. No download and no account needed. All games are fan-made recreations of the
rules of popular tabletop card games, with original names and art.

| Game | Players | Unofficial recreation of |
| --- | --- | --- |
| [Pick & Play](#pick--play-25-players) | 2–5 | SCOUT |
| [Frame-0](#frame-0-24-players) | 2–4 | Rack-O |
| [Bazaar Run](#bazaar-run-2-players) | 2 | Jaipur |
| [The Group](#the-group-3-5-players-cooperative) | 3–5, co-op | The Crew: Mission Deep Sea |
| [The Wolf in the Woods](#the-wolf-in-the-woods-2-players) | 2 | The Fox in the Forest |
| [Prediction](#prediction-26-players) | 2–6 | Prophecy |
| [Beetle Craps](#beetle-craps-26-players) | 2–6 | Cockroach Poker |
| [Insurrection](#insurrection-26-players) | 2–6 | Coup |
| [Quantum Cats](#quantum-cats-25-players) | 2–5 | Cat in the Box |
| [Ninety-Nine Up](#ninety-nine-up-28-players) | 2–8 | O'NO 99 |
| [Star Traders](#star-traders-2-players) | 2 | CATAN – Starfarers Duel |

Every game has private rooms with a shareable code, quick play (join a public game and take a
bot's seat), bot opponents with a choice of difficulty, and a solo mode that runs entirely in the browser.
It works on phones and desktops. The home page shows how many people are playing each game right
now.

This project is not affiliated with or endorsed by the designers or publishers of the original
games.

> **AI disclosure:** This repository is AI generated. AI coding tools were used extensively to design and build it.

## Games

### Pick & Play (2–5 players)

A quick card game. Build the strongest run or set from cards you can't reorder, or grab a card
from someone else's show to improve your hand. Play online with friends, use quick play and
drop into a game in progress (you take over a bot's seat), or play solo against bots.

> Pick & Play is an unofficial fan re-implementation of the rules of the card game
> **SCOUT** (designed by Kei Kajino, published by Oink Games). It is not affiliated with or
> endorsed by them. All art, names and visual design in this project are original.

- Online rooms (public or private, shareable code) over WebSockets
- Quick play: join a game already in progress and take over a bot's seat. When a player
  leaves, a bot takes their seat.
- CPU players at three difficulty levels (easy, normal, hard)
- You can see which slots in an opponent's hand their cards come from and go into.
  Every show and scout is animated from the exact hand positions involved.
- Solo mode that runs entirely in the browser

### Frame-0 (2–4 players)

Hold a rack of ten overlapping numbered cards and get them in rising order, lowest at the
bottom. Opponents' racks stay hidden (you see which slot they replace, but have to remember it). On your turn draw from the deck or the discard pile, then swap the card into any slot
(the old card goes face up on the discard pile). Complete all ten in order and you may call
**Frame-0!** for 75 points, or keep playing if you prefer (calling is optional); everyone else
scores 5 per card in their rising run from slot 1. The caller also earns a **run bonus** for their
longest run of consecutive numbers in adjacent slots (3 in a row = 50, 4 = 100, 5 = 200, 6 or more = 400),
which is a reason to keep playing before you call. If the deck runs out, the discard pile is turned over (not shuffled) to form a new deck.
First to 500 wins. Online rooms, quick play with bots, and a solo mode; every draw and swap is
animated from the exact piles and slots involved, and you drag cards straight from a pile into
your rack (or a deck card onto the discard pile); a drawn card rests lifted on its pile.

> Frame-0 is an unofficial fan recreation of the rules of the card game **Rack-O**. It is not
> affiliated with or endorsed by its publisher. All art, names and visual design are original.

### Bazaar Run (2 players)

A fast trading duel at a market stall. Five cards lie in the market: on your turn take one good
into your hand (up to seven), take every camel into your herd, exchange two or more market
goods for cards from your hand and/or camels from your herd, or sell a set of one good for its
coins (and a face-down bonus token for sets of three or more). The round ends when three goods
stacks run out or the deck can't refill the market; the higher total (coins, bonus tokens and
the camel token for the bigger herd) wins a seal, and two seals win the game.

You play by dragging: a market good into your hand, camels into your herd, hand cards onto the
matching coin stack to sell (or onto market goods to line up an exchange), with tap-to-select and
buttons as an alternative. Every take, exchange, sale, coin and refill is animated from the exact
positions involved. Online rooms (public or private), quick play with bots (a bot takes over for
an absent player), bot difficulty choice in private rooms and solo mode.

> Bazaar Run is an unofficial fan recreation of the rules of the card game **Jaipur**
> (designed by Sébastien Pauchon). It is not affiliated with or endorsed by its publisher. All
> art, names and visual design are original.

### The Group (3-5 players, cooperative)

A cooperative trick-taking game for an expedition team. Everyone takes task cards ("win the pink 9",
"win exactly two tricks", ...) and the team wins the mission only if every task ends up done. Colours
(pink, blue, green, yellow) have distinct symbols, four summit cards beat every colour, and the
holder of summit 4 leads with a flag. Over 190 tasks (specific cards, counts, trick counts, streaks,
predictions, comparisons with the captain or the others, trick totals, and more). Optionally agree on the
distress signal (everyone passes a card to the same side, at the cost of one logbook attempt), and once
per attempt communicate whether a card is your highest, lowest or only one of its colour. A trick
history, a played-cards tracker and in-table help are one tap away. Campaign of 30
missions (with solo progress saved per player count) or free play with a chosen difficulty.

You play by dragging: a task to yourself, a card onto the trick area, onto your communication slot
or onto the neighbour you pass to, with tap-and-confirm as an alternative. Dealing,
every card played, the trick sweeping to its winner, task cards flying to their owners and
communication cards are animated from the exact positions involved. Online rooms, quick play with
bots, bot difficulty in private rooms and solo mode.

> The Group is an unofficial fan recreation of the rules of the card game **The Crew: Mission Deep
> Sea** (Thomas Sing, KOSMOS). It is not affiliated with or endorsed by its publisher. All art,
> names and visual design are original.

### The Wolf in the Woods (2 players)

A trick-taking duel with 33 cards (three suits, ranks 1-11). Each round both players get 13
cards and the next card is the decree: its suit is trump. Follow suit if you can; the highest
trump, else the highest card of the led suit, wins. How many tricks you take matters: 0-3 tricks
or 7-9 tricks score 6, while 4, 5, 6 score 1, 2, 3 and 10 or more score nothing. Odd ranks have
powers (Moth 1, Magpie 3, Mole 5, Squirrel 7, Owl 9, Stag 11), and the first player to 21 points
wins.

You play by dragging a card to the table (or tapping it twice); the powers are chosen by dragging
a card onto the decree (Magpie) or the draw pile (Mole). Every deal, play, swap, draw and trick
collection is animated. Online rooms (public or private), quick play with bots (a bot takes over
for an absent player), bot difficulty choice in private rooms and solo mode.

> The Wolf in the Woods is an unofficial fan recreation of the rules of the card game **The Fox
> in the Forest** (designed by Joshua Buergel, published by Foxtrot Games / Renegade Game
> Studios). It is not affiliated with or endorsed by its publisher. All art, names and visual
> design are original.

### Prediction (2–6 players)

Predict your own tricks. Before each round you secretly set suited cards aside, face down: their
suit values add up to how many tricks you promise to win. Then play the round as a trick-taking
game (follow suit, trump changes every round, four special cards bend the rules) and score a point
per trick plus a bonus if you hit your prediction exactly. Eight rounds; in the middle rounds the
players in the lead have to show their prediction before the others choose theirs.

You drag cards to your prediction area and into the middle, with tap-to-select as an alternative.
Every deal, prediction, card and trick is animated from the exact positions involved. Online rooms
(public or private), quick play with bots (a bot takes over for an absent player), bot difficulty
choice in private rooms and solo mode.

> Prediction is an unofficial fan recreation of the rules of the card game **Prophecy** (IELLO).
> It is not affiliated with or endorsed by its publisher. All art, names and visual design are
> original.

### Beetle Craps (2–6 players)

A bluffing game of passing beetles. Eight kinds of beetle, eight cards each, all dealt out. On your
turn you hand a card face down to another player and say what it is: true or a lie. They either call
it ("true" or "false"; if they are right you take the card, if wrong they do) or peek at it and pass
it on to someone who has not seen it, with a new claim. The player who takes the card puts it face up
in their row and starts the next turn. Four of a kind in your row, or running out of cards on your
turn, loses the game for you alone.

You drag a card onto a player (or tap the card, then the player) and pick the claimed beetle from a
picker. Every deal, hand-over, flip and card landing in a row is animated. Online rooms (public or
private), quick play with bots (a bot takes over for an absent player), bot difficulty choice in
private rooms and solo mode.

> Beetle Craps is an unofficial fan recreation of the rules of the card game **Cockroach Poker**
> (Jacques Zeimet, Drei Magier Spiele). It is not affiliated with or endorsed by its publisher. All
> art, names and visual design are original.

### Insurrection (2–6 players)

A bluffing game in a restless city-state. You hold two hidden influence cards and a few coins;
on your turn you take one action, and the powerful ones need a role you may or may not actually
hold. Anyone can challenge a claim, and the loser of a challenge gives up a card. Last faction
with influence wins. Five original roles (Treasurer, Infiltrator, Corsair, Envoy, Sentinel), an
8-second response window online (closes early once everyone has answered), and a live timeline of
every claim, challenge and block.

Tap an action (targeted ones: then tap an opponent) or drag it onto an opponent; actions that you
would be bluffing are marked. Coins, revealed cards, replacements and exchanges are all animated.
Online rooms (public or private), quick play with bots, bot difficulty choice and solo mode.

> Insurrection is an unofficial fan recreation of the rules of the card game **Coup** (Rikki
> Tahta, Indie Boards & Cards / La Mame Games). It is not affiliated with or endorsed by its
> publisher. All art, names and visual design are original.

### Quantum Cats (2–5 players)

A trick-taking game where the cards have numbers but no colour. When you play a card you declare
its colour (red is trump) and put your token on that colour/number space of a shared board, and
every space can be claimed only once. Declare off the led colour and you lose that colour for the
rest of the round. Predict your tricks, grow a connected group of tokens for a bonus, and don't be
the player who has nothing left to declare: that's a paradox, and it costs you.

Tap a card, then one of the colour buttons (illegal colours are greyed out with the reason), or
tap a glowing space on the board directly. Online rooms (public or private), quick play with bots,
bot difficulty choice, AFK/bot takeover and solo mode for 2–5 players.

> Quantum Cats is an unofficial fan recreation of the rules of the card game **Cat in the Box**
> (Muneyuki Yokouchi; Hobby Japan / Bezier Games). It is not affiliated with or endorsed by its
> publishers. All art, names and visual design are original.

### Ninety-Nine Up (2–8 players)

Push a shared running total up one card at a time and never be the player who takes it past 99.
Hold four cards, play one, draw back up. Number cards 0 to 10 add, Minus ten subtracts (the total
may go below zero), Reverse turns play around, Play two forces the next player to play two cards in
a row, and the 99 card can never be played: it just clogs your hand. If none of your cards fits, you
bust. **Tokens** mode (default and quick play): three tokens each, a bust costs one and deals a new
round, busting with none left knocks you out. **Sudden death**: a bust knocks you out at once and
play carries on; four 99s in hand may be swapped. Last player standing wins. Original boiler-room
art with a pressure gauge for the total. Online rooms (public or private, mode chosen by the host),
quick play with bots, three bot levels and solo mode.

> Ninety-Nine Up is an unofficial fan recreation of the rules of the card game **O'NO 99**
> (Mattel). It is not affiliated with or endorsed by its publisher. All art, names and visual
> design are original.

### Star Traders (2 players)

A two-captain space duel. Each turn the orange die decides which colonies produce and how fast
your starship flies; then you fly into one of four face-down sectors and reveal cards one by one:
trade at trade planets and outposts, build trade stations, found colonies, complete missions at
target planets, and pay or fight the pirates that block your way. Back home you trade at your
stations and build colony and trade ships, boosters, cannons and six kinds of ship module. Colonies,
level 2 modules, missions and the Envoy (friendship) and Hero (fame) cards give victory points: the
first to 10 on their own turn wins. Original deep-space art. Online rooms (public or private),
quick play against a bot, three bot levels and solo mode.

> Star Traders is an unofficial fan recreation of the rules of the card game **CATAN – Starfarers
> Duel** (Klaus and Benjamin Teuber, CATAN Studio). It is not affiliated with or endorsed by its
> publisher. All art, names and visual design are original.

## Layout

| Path | What |
| --- | --- |
| `packages/engine` | Pick & Play rules engine, bots, shared protocol types (pure TypeScript) |
| `apps/worker` | Cloudflare Worker + Durable Objects (Pick & Play rooms and quick-play lobby, `/api/stats`) |
| `apps/web` | Vite + Preact client, deployed to GitHub Pages |
| `apps/web/src/hub` | Hub page and game registry types |
| `apps/web/src/games/<id>` | One folder per game (Pick & Play: `pick-and-play`), lazy-loaded; listed in `games/registry.ts` |
| `apps/web/src/shared` | Helpers shared by all games (network, storage, player id, common UI) |
| `docs/DESIGN.md` | Architecture, Pick & Play rules, and how to add a game |

## Development

```sh
npm install
npm test                 # engine tests
npm run dev:worker       # wrangler dev on http://localhost:8787
npm run dev:web          # vite on http://localhost:5173
```

## Deployment

**Server (Cloudflare Workers, free plan works):**

```sh
cd apps/worker
npx wrangler login
npx wrangler deploy
npx wrangler deploy --var ALLOWED_ORIGINS:https://<user>.github.io   # or edit wrangler.toml
```

**Client (GitHub Pages):** in the repo settings, set Pages → Source to "GitHub Actions" and add
a repository variable `PNP_SERVER_URL` with the worker URL (e.g.
`https://pick-and-play.<subdomain>.workers.dev`). Each push to `main` deploys the site.

## License

See [LICENSE](LICENSE).
