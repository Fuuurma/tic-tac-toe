# Tic Tac Toe

A strategic three-piece Tic Tac Toe with AI, local two-player, host-first
online rooms, and quick-match pairing.

## Current slice

The public URL is a preview, not a production launch:
https://tic-tac-toe-1ou.pages.dev

The web client uses the shared `fuurma-matchmaking` Cloudflare Worker for quick
matchmaking and a per-room Durable Object WebSocket relay. No account is required.

Privacy policy (required by app-store listings): served at
<https://tic-tac-toe-1ou.pages.dev/privacy.html> — `/privacy` redirects there;
source is `public/privacy.html`.

## Stack

- Vite 8 + React 19 + TypeScript
- Tailwind CSS v4
- Shared Cloudflare Worker + Durable Object WebSocket relay
- Client-side AI with three levels: Easy (weighted random with center/corner preference), Normal (depth-4 eviction-aware alpha-beta Minimax with varied equal-score choices), Hard (depth-8 cycle-safe alpha-beta Minimax), and Master (perfect play from an exhaustive retrograde solver over all three rule variants)
- Master Challenge (vs Computer): play X in Vanish against Master and find the 7-move forced win; a Hint button shows a fastest-winning cell, and unassisted solves keep a best score
- Vitest + Playwright
- Cloudflare Pages for the static build

## Docs

- [PRODUCT-SPEC.md](PRODUCT-SPEC.md) — who it is for, the player journeys, and the release bar
- [AGENTS.md](AGENTS.md) — how to work in this repo: commands, layout, tests, gates
- [ARCHITECTURE.md](ARCHITECTURE.md) — how it works: protocol, engine, storage, measurements
- [DESIGN.md](DESIGN.md) — the visual contract: direction, references, tokens, motion
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Pages release runbook and the Worker's contract

## Commands

```bash
pnpm install
pnpm dev          # dev server at 127.0.0.1:3110
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
pnpm check        # lint + test + e2e
```

`pnpm test:e2e` runs against a local preview. Online flows need the sibling
Worker at `~/Projects/fuurma-matchmaking` on `127.0.0.1:8787`.

## Online model

- The room creator is the host and owns the authoritative game state and timer.
- The host's symbol (X or O) is randomized at room creation and again on each
  rematch — use `hostSymbolRef` / `guestSymbolRef` to look up the actual symbol.
- X always moves first regardless of who is X.
- The guest sends move intents; the host validates and broadcasts state.
- Private rooms can use a generated code or a custom 4–64 character code, with
  copyable room codes and invite links.
- Before a connection is ready, the UI stays in a focused waiting/connecting
  state instead of showing a disabled board; connection errors offer a retry or
  a return to setup.
- A transient `peer-left` with reason `disconnect` enters reconnecting state;
  the room keeps the slot for 30 seconds.
- `peer-reconnected` restores the connection. `closed` and `expired` are final.
- Quick match uses the shared Worker at `GET /api/matchmaking/tictactoe/health`,
  `POST /api/matchmaking/tictactoe/join`,
  `GET /api/matchmaking/tictactoe/poll?ticket=<ticket>`, and
  `POST /api/matchmaking/tictactoe/leave`.

## Game rules and controls

- Three rule sets, picked in the lobby (the room creator picks for online
  create/join games; quick match is always Vanish). **Vanish**: each player
  can place three marks; on a fourth move, that player's oldest mark is
  removed automatically. **Slide** — place (oldest vanishes) or slide a mark one step in any direction; **Move**: each player places three marks, then every
  turn picks up one of their own marks and moves it to any empty cell.
- The turn timer is configurable: 5, 10 (default) or 20 seconds, or Off for
  local games. Run out of time and a random legal move is played for you.
- Use number keys `1`–`9` to play the matching board cell (1 = top-left,
  9 = bottom-right). In Move rules the keys also pick up one of your own
  marks when you must relocate; `Escape` drops a picked-up mark. Shortcuts
  stay out of text inputs and dialogs.
- Display names persist after starting a game, and invalid room codes explain
  the required format inline.

## Project layout

```text
src/game/               pure rules, state, and AI
src/hooks/              useLocalGame, usePeerRoom, useGameStats
src/lib/                peer protocol, RoomClient, identity, matchmaking, utils
src/components/         board, lobby, panels, selectors, online surface
  components/lobby/     lobby form, settings sheet, pickers
  components/game/      board, cells, panels, online surface, help
  components/ui/        button, card primitives
e2e/                    Playwright smoke tests
public/                 static assets and Cloudflare Pages config
```

## Before launch

Deploy the current Worker and Pages build, then verify private-room and
quick-match play across two networks, reconnect within 30 seconds, and final
expiry after the grace period. Keep guest play working when optional OAuth is
not configured.

Private.
