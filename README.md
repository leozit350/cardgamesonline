# Pick & Play

**Play now: https://leozit350.github.io/cardgamesonline/**

A web card game for 3–5 players. Build the strongest run or set from cards you can't
reorder, or grab a card from someone else's show to improve your hand. You can play
online with friends, use quick play and drop into a game in progress (you take over a
bot's seat), or play solo against bots in your browser.

> Pick & Play is an unofficial fan re-implementation of the rules of the card game
> **SCOUT** (designed by Kei Kajino, published by Oink Games). It is not affiliated with or
> endorsed by them. All art, names and visual design in this project are original.

> **AI disclosure:** This repository is AI generated. AI coding tools were used extensively to design and build it.

## Features

- Online rooms (public or private, shareable code) over WebSockets
- Quick play: join a game already in progress and take over a bot's seat. When a player
  leaves, a bot takes their seat.
- CPU players at three difficulty levels (easy, normal, hard)
- You can see which slots in an opponent's hand their cards come from and go into.
  Every show and scout is animated from the exact hand positions involved.
- Solo mode that runs entirely in the browser

## Layout

| Path | What |
| --- | --- |
| `packages/engine` | Rules engine, bots, shared protocol types (pure TypeScript) |
| `apps/worker` | Cloudflare Worker + Durable Objects (rooms, quick-play lobby) |
| `apps/web` | Vite + Preact client, deployed to GitHub Pages |
| `docs/DESIGN.md` | Rules and architecture |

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
