import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { onRequest } from "../../functions/_middleware";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  type GameVariant,
} from "@/game/constants";
import {
  applyMove,
  createInitialGameState,
  type GameState,
  type Move,
} from "@/game/logic";
import { decodePuzzle, encodePuzzle } from "@/game/puzzleCode";
import { buildTables } from "@/game/solver";
import { en } from "@/i18n/en";
import { encodeMoveLink, decodeMoveLink } from "@/lib/moveLink";
import { encodeAnalysisPosition } from "@/lib/positionLink";
import {
  ogVanishBitIsWin,
  ogWinBitIndex,
  rewriteSharePreviewHtml,
  sharePreviewFor,
} from "@/lib/sharePreview";

const FIXTURE_HTML = [
  "<!doctype html>",
  '<html lang="en"><head>',
  '<meta property="og:title" content="Tic Tac Toe Disappear" />',
  '<meta property="og:description" content="Static description" />',
  '<meta name="twitter:card" content="summary" />',
  '<meta name="twitter:title" content="Tic Tac Toe Disappear" />',
  '<meta name="twitter:description" content="Static description" />',
  "<title>Tic Tac Toe Disappear</title>",
  "</head><body><div id=\"root\"></div></body></html>",
].join("\n");

const ogTitleOf = (html: string): string | null =>
  html.match(/property="og:title" content="([^"]*)"/)?.[1] ?? null;

const ogDescriptionOf = (html: string): string | null =>
  html.match(/property="og:description" content="([^"]*)"/)?.[1] ?? null;

const titleOf = (html: string): string | null =>
  html.match(/<title>([^<]*)<\/title>/)?.[1] ?? null;

const canonicalHrefOf = (html: string): string | null => {
  const canonical = html
    .match(/<link\b[^>]*>/g)
    ?.find((tag) => tag.includes('rel="canonical"'));
  return canonical?.match(/\bhref="([^"]*)"/)?.[1] ?? null;
};

const repoRoot = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");

const readRepoFile = (relative: string): string | null => {
  const path = join(repoRoot, relative);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

const metaContentOf = (
  html: string,
  attribute: "property" | "name",
  key: string,
): string | null =>
  html.match(
    new RegExp(`<meta\\b[^>]*\\b${attribute}="${key}"[^>]*\\bcontent="([^"]*)"`),
  )?.[1] ?? null;

const SHARE_IMAGE = "https://tic-tac-toe-1ou.pages.dev/icon-512.png";
const PRODUCTION_ROOT = "https://tic-tac-toe-1ou.pages.dev/";
const ROOT_PROMISE =
  "Tic-tac-toe with a memory: each player keeps only three marks, so every move costs one. Play in seconds as a guest.";

interface HandlerRun {
  response: Response;
  asset: Response;
  nextSpy: ReturnType<typeof vi.spyOn>;
}

const runHandler = async (
  url: string,
  body = FIXTURE_HTML,
  headers: Record<string, string> = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-cache, no-store, must-revalidate",
  },
): Promise<HandlerRun> => {
  const asset = new Response(body, { headers });
  const context = {
    request: new Request(url),
    next: async () => asset,
  };
  const nextSpy = vi.spyOn(context, "next");
  const response = await onRequest(context);
  return { response, asset, nextSpy };
};

const place = (to: number): Move => ({ from: null, to });

const playCells = (
  cells: readonly number[],
  challenge = false,
): GameState => {
  let state = createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      challenge: challenge ? true : undefined,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );
  for (const cell of cells) {
    const next = applyMove(state, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    state = next;
  }
  return state;
};

const puzzleCodeFor = (
  cells: readonly number[],
  challenge = false,
): string => {
  const code = encodePuzzle(playCells(cells, challenge));
  if (code === null) throw new Error("fixture puzzle did not encode");
  return code;
};

const WINNING_MOVES: Move[] = [place(0), place(3), place(1), place(4), place(2)];
const OPENING_MOVES: Move[] = [place(0), place(4), place(8), place(2), place(6)];

describe("ogPreview handler pass-through", () => {
  it("returns the untouched asset for the root URL without params", async () => {
    const { response, asset, nextSpy } = await runHandler("https://example.test/");
    expect(response).toBe(asset);
    expect(nextSpy).toHaveBeenCalledTimes(1);
    expect(await response.text()).toBe(FIXTURE_HTML);
    expect(response.headers.get("cache-control")).toBe(
      "no-cache, no-store, must-revalidate",
    );
  });

  it("returns the untouched asset for unknown paths even with valid params", async () => {
    const { response, asset } = await runHandler(
      "https://example.test/some/route?variant=MOVE",
    );
    expect(response).toBe(asset);
    expect(await response.text()).toBe(FIXTURE_HTML);
  });

  it("returns the untouched asset for non-HTML responses", async () => {
    const { response, asset } = await runHandler(
      "https://example.test/?variant=MOVE",
      '{"ok":true}',
      { "content-type": "application/json" },
    );
    expect(response).toBe(asset);
  });
});

describe("ogPreview per-link rewrites", () => {
  it("names the side to move without predicting the result for a puzzle link", async () => {
    const code = puzzleCodeFor([1, 0, 3, 2]);
    const { response } = await runHandler(
      `https://example.test/?puzzle=${encodeURIComponent(code)}`,
    );
    const body = await response.text();
    expect(ogTitleOf(body)).toBe("Puzzle: X to move");
    expect(titleOf(body)).toBe("Puzzle: X to move");
    expect(ogDescriptionOf(body)).not.toContain("forced win");
    expect(body).toContain('name="twitter:title" content="Puzzle: X to move"');
    expect(canonicalHrefOf(body)).toBe(PRODUCTION_ROOT);
    expect(metaContentOf(body, "property", "og:url")).toBe(PRODUCTION_ROOT);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=3600",
    );
    expect(response.headers.get("content-length")).toBeNull();
  });

  it("names the side to move for an O-to-move puzzle link", async () => {
    const code = puzzleCodeFor([1, 0, 3]);
    const { response } = await runHandler(
      `https://example.test/?puzzle=${encodeURIComponent(code)}`,
    );
    expect(ogTitleOf(await response.text())).toBe(
      "Puzzle: O to move",
    );
  });

  it("leaves a structurally valid but undecided puzzle code untouched", async () => {
    expect(decodePuzzle("vgA___1I")).toBeNull();
    const { response, asset } = await runHandler(
      "https://example.test/?puzzle=vgA___1I",
    );
    expect(response).toBe(asset);
    expect(await response.text()).toBe(FIXTURE_HTML);
  });

  it("names variant and side to move for an analysis position link", async () => {
    const labels: Record<GameVariant, string> = {
      [GameVariants.VANISH]: en["variant.vanish"],
      [GameVariants.MOVE]: en["variant.move"],
      [GameVariants.SLIDE]: en["variant.slide"],
    };
    for (const variant of Object.values(GameVariants)) {
      const code = encodeAnalysisPosition({
        variant,
        xQueue: [0, 2, 6],
        oQueue: [1, 3, 5],
        sideToMove: PlayerSymbol.X,
      })!;
      const { response } = await runHandler(
        `https://example.test/?position=${encodeURIComponent(code)}`,
      );
      const body = await response.text();
      expect(ogTitleOf(body), variant).toBe(
        `Shared position: ${labels[variant]} variant, X to move`,
      );
      expect(ogDescriptionOf(body), variant).toContain(labels[variant]);
    }
  });

  it("names variant and side to move for a correspondence play link", async () => {
    const code = encodeMoveLink(GameVariants.MOVE, OPENING_MOVES);
    const { response } = await runHandler(
      `https://example.test/?play=${encodeURIComponent(code)}`,
    );
    const body = await response.text();
    expect(ogTitleOf(body)).toBe(
      `Correspondence game: ${en["variant.move"]} variant, O to move`,
    );
    expect(ogDescriptionOf(body)).toContain("5 moves played");
  });

  it("leaves a finished game untouched for play links", async () => {
    const code = encodeMoveLink(GameVariants.VANISH, WINNING_MOVES);
    expect(decodeMoveLink(code)).toBeNull();
    const { response, asset } = await runHandler(
      `https://example.test/?play=${encodeURIComponent(code)}`,
    );
    expect(response).toBe(asset);
  });

  it("names the winner for a replay link of a finished game", async () => {
    const code = encodeMoveLink(GameVariants.VANISH, WINNING_MOVES);
    const { response } = await runHandler(
      `https://example.test/?replay=${encodeURIComponent(code)}`,
    );
    const body = await response.text();
    expect(ogTitleOf(body)).toBe(`Replay: ${en["variant.vanish"]} game, X won`);
    expect(titleOf(body)).toBe(`Replay: ${en["variant.vanish"]} game, X won`);
    expect(ogDescriptionOf(body)).toContain("X won");
    expect(canonicalHrefOf(body)).toBe(PRODUCTION_ROOT);
    expect(metaContentOf(body, "property", "og:url")).toBe(PRODUCTION_ROOT);
  });

  it("names an unfinished replay link without a winner", async () => {
    const code = encodeMoveLink(GameVariants.SLIDE, OPENING_MOVES);
    const { response } = await runHandler(
      `https://example.test/?replay=${encodeURIComponent(code)}`,
    );
    const body = await response.text();
    expect(ogTitleOf(body)).toBe(`Replay: ${en["variant.slide"]} game`);
    expect(ogDescriptionOf(body)).toContain("unfinished");
  });

  it("names the variant for a variant link on /index.html", async () => {
    const { response } = await runHandler(
      "https://example.test/index.html?variant=SLIDE",
    );
    const body = await response.text();
    expect(ogTitleOf(body)).toBe(
      `${en["variant.slide"]} variant — Tic Tac Toe Disappear`,
    );
    expect(titleOf(body)).toBe(
      `${en["variant.slide"]} variant — Tic Tac Toe Disappear`,
    );
    expect(ogDescriptionOf(body)).toContain(en["variant.slide.desc"]);
    expect(canonicalHrefOf(body)).toBe(
      "https://tic-tac-toe-1ou.pages.dev/?variant=SLIDE",
    );
    expect(metaContentOf(body, "property", "og:url")).toBe(
      "https://tic-tac-toe-1ou.pages.dev/?variant=SLIDE",
    );
  });

  it("invites the recipient into a private room as a guest", async () => {
    const { response } = await runHandler(
      "https://example.test/?room=friday-game",
    );
    const body = await response.text();
    expect(ogTitleOf(body)).toBe("A friend is waiting — Tic Tac Toe Disappear");
    expect(titleOf(body)).toBe("A friend is waiting — Tic Tac Toe Disappear");
    expect(ogDescriptionOf(body)).toContain("friend");
    expect(ogDescriptionOf(body)).toContain("guest");
    expect(body).not.toContain("friday-game");
    expect(metaContentOf(body, "name", "twitter:title")).toBe(ogTitleOf(body));
    expect(metaContentOf(body, "name", "twitter:description")).toBe(
      ogDescriptionOf(body),
    );
    expect(canonicalHrefOf(body)).toBe(PRODUCTION_ROOT);
    expect(metaContentOf(body, "property", "og:url")).toBe(PRODUCTION_ROOT);
  });

  it("gives a room invite precedence over sibling share params", async () => {
    const position = encodeAnalysisPosition({
      variant: GameVariants.VANISH,
      xQueue: [0, 2, 6],
      oQueue: [1, 3, 5],
      sideToMove: PlayerSymbol.X,
    })!;
    const code = encodeMoveLink(GameVariants.MOVE, OPENING_MOVES);
    const url =
      `https://example.test/?position=${encodeURIComponent(position)}` +
      `&play=${encodeURIComponent(code)}` +
      "&room=friday-game&variant=SLIDE";
    const { response } = await runHandler(url);
    const body = await response.text();
    expect(ogTitleOf(body)).toContain("friend");
    expect(ogTitleOf(body)).not.toContain("Shared position");
  });

  it("leaves invalid room values untouched", async () => {
    for (const room of ["abc", "bad code", "../admin"]) {
      const { response, asset } = await runHandler(
        `https://example.test/?room=${encodeURIComponent(room)}`,
      );
      expect(response, room).toBe(asset);
      expect(await response.text(), room).toBe(FIXTURE_HTML);
    }
  });

  it("inserts og meta when the served HTML has none", async () => {
    const bare = "<!doctype html><html><head><title>x</title></head><body></body></html>";
    const { response } = await runHandler(
      "https://example.test/?variant=MOVE",
      bare,
    );
    const body = await response.text();
    expect(ogTitleOf(body)).toBe(
      `${en["variant.move"]} variant — Tic Tac Toe Disappear`,
    );
  });

  it("caches a preview response when the rewrite leaves the html unchanged", async () => {
    const code = puzzleCodeFor([1, 0, 3, 2]);
    const url = `https://example.test/?puzzle=${encodeURIComponent(code)}`;
    const first = await runHandler(url);
    const rewritten = await first.response.text();
    const second = await runHandler(url, rewritten);
    expect(second.response.headers.get("cache-control")).toBe(
      "public, max-age=3600",
    );
    expect(await second.response.text()).toBe(rewritten);
  });
});

describe("ogPreview hostile and oversized params", () => {
  const HOSTILE = '"><script>alert(1)</script>';
  const OVERSIZED = "A".repeat(5000);

  it("passes hostile values through untouched for every family", async () => {
    for (const param of ["puzzle", "position", "play", "replay", "variant", "room"]) {
      const url = `https://example.test/?${param}=${encodeURIComponent(HOSTILE)}`;
      const { response, asset } = await runHandler(url);
      expect(response, param).toBe(asset);
      const body = await response.text();
      expect(body, param).not.toContain("alert(1)");
      expect(body, param).toBe(FIXTURE_HTML);
    }
  });

  it("ignores oversized values instead of echoing them", async () => {
    for (const param of ["puzzle", "position", "play", "replay", "variant", "room"]) {
      const { response, asset } = await runHandler(
        `https://example.test/?${param}=${OVERSIZED}`,
      );
      expect(response, param).toBe(asset);
    }
  });

  it("never reflects a hostile sibling param into a rewritten page", async () => {
    const code = encodeAnalysisPosition({
      variant: GameVariants.VANISH,
      xQueue: [0, 2, 6],
      oQueue: [1, 3, 5],
      sideToMove: PlayerSymbol.X,
    })!;
    const url = `https://example.test/?position=${encodeURIComponent(code)}&variant=${encodeURIComponent(HOSTILE)}`;
    const { response } = await runHandler(url);
    const body = await response.text();
    expect(ogTitleOf(body)).toContain("Shared position");
    expect(body).not.toContain("alert(1)");
    expect(body).not.toContain(HOSTILE);
  });

  it("escapes attribute-breaking content in rewritten meta", () => {
    const rewritten = rewriteSharePreviewHtml(FIXTURE_HTML, {
      title: '"><script>alert(1)</script>',
      description: "a & b 'c'",
    });
    expect(rewritten).not.toContain('"><script>');
    expect(rewritten).toContain("&quot;&gt;&lt;script&gt;");
    expect(rewritten).toContain("a &amp; b &#39;c&#39;");
    expect(rewritten).toContain(
      "<title>&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>",
    );
  });

  it("gives a present-but-undecodable puzzle precedence over other params", async () => {
    const { response, asset } = await runHandler(
      "https://example.test/?puzzle=vgA___1I&variant=MOVE",
    );
    expect(response).toBe(asset);
  });

  it("gives a decodable puzzle precedence over a position link", () => {
    const puzzle = puzzleCodeFor([1, 0, 3, 2]);
    const position = encodeAnalysisPosition({
      variant: GameVariants.SLIDE,
      xQueue: [0, 2, 6],
      oQueue: [1, 3, 5],
      sideToMove: PlayerSymbol.X,
    })!;
    const preview = sharePreviewFor(
      new URL(
        `https://example.test/?puzzle=${encodeURIComponent(puzzle)}&position=${encodeURIComponent(position)}`,
      ),
    );
    expect(preview?.title).toBe("Puzzle: X to move");
  });
});

describe("ogPreview puzzle codec equivalence", () => {
  it("matches decodePuzzle acceptance on mutated puzzle codes", () => {
    const validCodes = [
      puzzleCodeFor([1, 0, 3, 2]),
      puzzleCodeFor([1, 0, 3]),
      puzzleCodeFor([1, 0, 3, 2], true),
    ];
    const alphabet = ["A", "z", "0", "-", "_", "9"];
    let accepted = 0;
    for (const valid of validCodes) {
      const validPreview = sharePreviewFor(
        new URL(`https://example.test/?puzzle=${encodeURIComponent(valid)}`),
      );
      expect(validPreview !== null, valid).toBe(true);
      expect(decodePuzzle(valid), valid).not.toBeNull();
      accepted += 1;
      for (let i = 0; i < valid.length; i += 1) {
        for (const replacement of alphabet) {
          if (valid[i] === replacement) continue;
          const mutated = valid.slice(0, i) + replacement + valid.slice(i + 1);
          const preview = sharePreviewFor(
            new URL(`https://example.test/?puzzle=${encodeURIComponent(mutated)}`),
          );
          const codecAccepts = decodePuzzle(mutated) !== null;
          expect(preview !== null, mutated).toBe(codecAccepts);
        }
      }
    }
    expect(accepted).toBe(validCodes.length);
  });

  it("precomputed win bits match the VANISH solver tables on every state", () => {
    const built = buildTables(GameVariants.VANISH);
    let mismatches = 0;
    for (let i = 0; i < built.stateCount; i += 1) {
      const state = built.states[i];
      const bitIndex = ogWinBitIndex(
        state.sideToMove,
        state.xLedger,
        state.oLedger,
      );
      const expectedWin = built.tables.outcome[i] === 1;
      if (ogVanishBitIsWin(bitIndex) !== expectedWin) mismatches += 1;
    }
    expect(mismatches).toBe(0);
  });
});

describe("ogPreview share image and crawl surface", () => {
  it("sets og:image and twitter:image on every rewritten preview family", async () => {
    const position = encodeAnalysisPosition({
      variant: GameVariants.VANISH,
      xQueue: [0, 2, 6],
      oQueue: [1, 3, 5],
      sideToMove: PlayerSymbol.X,
    })!;
    const urls: Record<string, string> = {
      puzzle: `https://example.test/?puzzle=${encodeURIComponent(puzzleCodeFor([1, 0, 3, 2]))}`,
      position: `https://example.test/?position=${encodeURIComponent(position)}`,
      play: `https://example.test/?play=${encodeURIComponent(encodeMoveLink(GameVariants.MOVE, OPENING_MOVES))}`,
      replay: `https://example.test/?replay=${encodeURIComponent(encodeMoveLink(GameVariants.VANISH, WINNING_MOVES))}`,
      variant: "https://example.test/?variant=MOVE",
      room: "https://example.test/?room=friday-game",
    };
    for (const [family, url] of Object.entries(urls)) {
      const { response } = await runHandler(url);
      const body = await response.text();
      expect(metaContentOf(body, "property", "og:image"), family).toBe(SHARE_IMAGE);
      expect(metaContentOf(body, "name", "twitter:image"), family).toBe(SHARE_IMAGE);
    }
  });

  it("inserts og:image and twitter:image when the served HTML has no image meta", async () => {
    const bare = "<!doctype html><html><head><title>x</title></head><body></body></html>";
    const { response } = await runHandler(
      "https://example.test/?variant=MOVE",
      bare,
    );
    const body = await response.text();
    expect(metaContentOf(body, "property", "og:image")).toBe(SHARE_IMAGE);
    expect(metaContentOf(body, "name", "twitter:image")).toBe(SHARE_IMAGE);
  });

  it("ships og:image and twitter:image with matching twitter text in index.html", () => {
    const html = readRepoFile("index.html");
    expect(html, "index.html is missing").not.toBeNull();
    const indexHtml = html!;
    expect(metaContentOf(indexHtml, "property", "og:title")).not.toBeNull();
    expect(metaContentOf(indexHtml, "property", "og:image")).toBe(SHARE_IMAGE);
    expect(metaContentOf(indexHtml, "name", "twitter:image")).toBe(SHARE_IMAGE);
    expect(metaContentOf(indexHtml, "name", "twitter:title")).toBe(
      metaContentOf(indexHtml, "property", "og:title"),
    );
    expect(metaContentOf(indexHtml, "name", "twitter:description")).toBe(
      metaContentOf(indexHtml, "property", "og:description"),
    );
  });

  it("ships the plain-language root promise and absolute crawl URLs in index.html", () => {
    const html = readRepoFile("index.html");
    expect(html, "index.html is missing").not.toBeNull();
    const indexHtml = html!;
    expect(metaContentOf(indexHtml, "name", "description")).toBe(ROOT_PROMISE);
    expect(metaContentOf(indexHtml, "property", "og:description")).toBe(
      ROOT_PROMISE,
    );
    expect(metaContentOf(indexHtml, "name", "twitter:description")).toBe(
      ROOT_PROMISE,
    );
    expect(metaContentOf(indexHtml, "property", "og:url")).toBe(PRODUCTION_ROOT);
    const canonical = indexHtml
      .match(/<link\b[^>]*>/g)
      ?.find((tag) => tag.includes('rel="canonical"'));
    expect(canonical, "canonical link is missing").toBeDefined();
    expect(canonical).toContain(`href="${PRODUCTION_ROOT}"`);
  });

  it("allows crawling of the root in robots.txt", () => {
    const robots = readRepoFile("public/robots.txt");
    expect(robots, "public/robots.txt is missing").not.toBeNull();
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
  });

  it("lists the deployed origin pages in sitemap.xml", () => {
    const sitemap = readRepoFile("public/sitemap.xml");
    expect(sitemap, "public/sitemap.xml is missing").not.toBeNull();
    expect(sitemap).toContain(
      "<loc>https://tic-tac-toe-1ou.pages.dev/</loc>",
    );
    expect(sitemap).toContain(
      "<loc>https://tic-tac-toe-1ou.pages.dev/privacy/</loc>",
    );
    expect(sitemap).toContain(
      "<loc>https://tic-tac-toe-1ou.pages.dev/?variant=VANISH</loc>",
    );
    expect(sitemap).toContain(
      "<loc>https://tic-tac-toe-1ou.pages.dev/?variant=MOVE</loc>",
    );
    expect(sitemap).toContain(
      "<loc>https://tic-tac-toe-1ou.pages.dev/?variant=SLIDE</loc>",
    );
  });
});
