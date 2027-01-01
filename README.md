# Tic Tac Toe

Tic-tac-toe with a memory: each player keeps only three marks, so every move
costs one. Play the computer at five levels, a friend on the same screen, or
someone online.

**Play the preview:** https://tic-tac-toe-1ou.pages.dev. No account.

[Privacy policy](https://tic-tac-toe-1ou.pages.dev/privacy/) lives in `public/privacy/index.html`.

## Docs

- [PRODUCT-SPEC.md](PRODUCT-SPEC.md): who it is for, the player journeys, and the release bar
- [AGENTS.md](AGENTS.md): how to work in this repo: commands, layout, tests, gates
- [ARCHITECTURE.md](ARCHITECTURE.md): how it works: protocol, engine, storage, measurements
- [DESIGN.md](DESIGN.md): the visual contract: direction, references, tokens, motion
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Pages release runbook and the Worker's contract

## Run it

```bash
pnpm install
pnpm dev          # http://127.0.0.1:3110
pnpm lint && pnpm exec tsc -b && pnpm test
pnpm test:e2e     # browser checks on the built app
```

Online play, in development and in the browser checks, needs the
`fuurma-matchmaking` Worker on `127.0.0.1:8787`.

## How online play works

- The player who opens the room is the host and decides what counts as a move.
  The guest asks; the host answers.
- Who plays X is random, and is drawn again for each rematch. X moves first.
- Friends join with a room code or an invite link. Quick match pairs strangers
  and never shows a code.
- A dropped player has 30 seconds to come back.

[ARCHITECTURE.md](ARCHITECTURE.md) has the protocol.

## Game rules and controls

- Three rule sets, picked in the lobby. The room creator picks online; quick
  match is always Vanish.
  - **Vanish**: three marks each. A fourth removes your oldest.
  - **Slide**: place as in Vanish, or slide one of your marks one step in any
    direction.
  - **Move**: place three marks, then each turn move one of them to any empty
    cell.
- The turn timer is configurable: 5, 10 (default) or 20 seconds, or Off for
  local games. Run out of time and a random legal move is played for you.
- Use number keys `1`–`9` to play the matching board cell (1 = top-left,
  9 = bottom-right). In Move rules the keys also pick up one of your own
  marks when you must relocate; `Escape` drops a picked-up mark. Shortcuts
  stay out of text inputs and dialogs.
- Display names persist after starting a game, and invalid room codes explain
  the required format inline.

Private.
