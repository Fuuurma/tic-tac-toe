# Deployment

The app is a static build on Cloudflare Pages, project `tic-tac-toe`. Online play
uses the separate `fuurma-matchmaking` Worker, deployed from its own repo.

## Release

1. Run the merge gate, then `pnpm test:e2e` with the matchmaking Worker on
   `127.0.0.1:8787`. The online specs need it.
2. Publish. This builds, checks the bundle and uploads `dist/`:

   ```bash
   pnpm run deploy
   ```

   Keep the `run`: plain `pnpm deploy` is a different pnpm command. Wrangler must
   be logged in to the account that owns the project.
3. Confirm a new production deployment. A Git push is not proof of one:

   ```bash
   pnpm exec wrangler pages deployment list --project-name tic-tac-toe
   ```

4. Check the live site:

   ```bash
   E2E_BASE_URL=https://tic-tac-toe-1ou.pages.dev pnpm test:e2e
   ```

## Before calling it released

With the current Worker and Pages build live, check across two networks: a
private room, a quick match, reconnecting within 30 seconds, and the room closing
when nobody comes back.

## The matchmaking Worker's address

`VITE_MATCHMAKING_URL` in `.env.production` is baked in at build time. It is
public. If it changes, edit `connect-src` in `public/_headers` in the same commit,
or the browser blocks the connection.

Do not set it in the Pages dashboard: with a `wrangler.jsonc`, Pages never passes
plain-text variables to the build. A production build without the variable still
works, with online play disabled. The dev server falls back to
`http://127.0.0.1:8787`.

The requests and answers the app expects are in `src/lib/matchmaking.ts`.

## Local preview

```bash
VITE_MATCHMAKING_URL=http://127.0.0.1:8787 pnpm build
pnpm preview     # http://127.0.0.1:3110
```

Leave the variable out to preview against the production Worker.

## When the relay does not connect

- Read the browser console for a blocked or failed WebSocket.
- Check the Worker: `GET /api/matchmaking/tictactoe/health`.
- Test from two different networks, not two tabs on one machine.
- A dropped player has 30 seconds to come back before the room closes.
