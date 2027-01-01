# Tic Tac Toe Disappear

Tic-tac-toe with a memory: each player keeps only three marks, so every move
costs one. It is for a quick strategy round alone, on a shared phone, or with a
friend online, as a guest and in seconds.

The preview is live at https://tic-tac-toe-1ou.pages.dev (Cloudflare Pages). It
counts as a release once private rooms, quick match and reconnecting are checked
across two networks.

Stack: Vite, React 19, TypeScript, Tailwind v4, Vitest, Playwright. pnpm only.
There is no backend here: rooms and quick match use the shared
`fuurma-matchmaking` Worker (`~/Projects/fuurma-matchmaking`).

## Project Structure

- `src/game/`: pure rules, AI and clock. Must not import React.
- `src/lib/`: everything else that is not React: storage, identity, matchmaking,
  `src/lib/peer.wire.ts` (message types and validation) and
  `src/lib/peer.apply.ts` (state changes)
- `src/lib/room-protocol/`: the host and guest state machine for online play
- `src/hooks/`: React hooks only
- `src/components/`: UI. `src/components/onboarding/` is the first-run flow.
- `src/i18n/`: translations; the compiler checks that none is missing
- `src/__tests__/`: tests about the repository itself. Every other test sits
  beside its module, named `<module>.<angle>.test.ts`.
- `e2e/`: Playwright
- `public/`: static files and `_headers`

## Commands

- `pnpm dev`: http://127.0.0.1:3110
- `pnpm lint && pnpm exec tsc -b && pnpm test`: the merge gate. Lint includes a
  comment ratchet, so do not add code comments. Comments and docs describe the
  present: no history, dates or task ids.
- `pnpm test:e2e`: browser checks on the built app. Needs the matchmaking Worker
  on `127.0.0.1:8787`. Run it when online play changes, and say so if you could
  not.
- `E2E_BASE_URL=<url> pnpm test:e2e`: the same checks against a deployed site
- `pnpm run deploy`: checks, then publishes to Pages

## Rules

- **One home per fact, in the module that owns the concept.** Copied rules have
  drifted here every time. If a copy is unavoidable, a test pins both sides.
- **Let the compiler hold the invariant** (`Record<StringKey, string>`,
  exhaustive colour maps) before writing a convention.
- **Test below React.** Protocol modules take plain objects, so their state
  machine runs without a component. If something is testable only by rendering
  it, ask whether it belongs lower.
- **The host is the authority online.** Guests send intents. Validate everything
  that comes off the wire.
- **A helper used by one component stays beside it.** Shared ones go to
  `src/lib/`.
- **Selectable tiles** take their style from `src/lib/pickerClasses.ts`, never by
  hand.
- **A behaviour change starts with a failing test.** Put its output in the commit
  body.
- **Everything works as a guest.** No accounts.

## Landing

Work in a worktree from fetched `origin/main`; other agents land here constantly.
Run the gate, stage exact files, and land on `origin/main`. Tasks live in the
Software Factory queue, project `tic-tac-toe`; its milestone defines finished.

## Read when

- Planning or judging scope: [PRODUCT-SPEC.md](PRODUCT-SPEC.md)
- Changing rules, protocol, storage or performance:
  [ARCHITECTURE.md](ARCHITECTURE.md)
- Changing anything visible: [DESIGN.md](DESIGN.md), which wins on visuals
- Releasing: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- Interface edits trigger the vendored `impeccable` detector (`.agents/skills/impeccable`):
  fix what it reports, or say why not

## Principles and goals

Settle product trade-offs with the shared `design-principles` skill and this project's `owner-direction` pin, measure progress with `project-goals` (`pnpm goals` + active milestone), and test non-trivial changes with `empirical-research`.
