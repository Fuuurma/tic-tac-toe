import { describe, expect, it, vi } from "vitest";
import { encodePuzzle, decodePuzzle } from "@/game/puzzleCode";
import {
  applyMove,
  createInitialGameState,
  type GameState,
  type Move,
} from "@/game/logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import { encodeAnalysisPosition } from "@/lib/positionLink";
import { encodeMoveLink } from "@/lib/moveLink";
import {
  applySharePreview,
  sharePreviewForSearch,
  sharePreviewOnRequest,
} from "../src/lib/sharePreview";
import { onRequest } from "./_middleware";

const vanishState = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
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

const playCells = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const X_TO_MOVE_CODE = encodePuzzle(playCells(vanishState(), [1, 0, 3, 2]))!;
const O_TO_MOVE_CODE = encodePuzzle(playCells(vanishState(), [1, 0, 3]))!;

const POSITION_CODE = encodeAnalysisPosition({
  variant: GameVariants.SLIDE,
  xQueue: [0, 4],
  oQueue: [1, 5],
  sideToMove: PlayerSymbol.X,
})!;

const place = (to: number): Move => ({ from: null, to });

const PLAY_CODE = encodeMoveLink(GameVariants.MOVE, [
  place(5),
  place(0),
  place(7),
  place(8),
  place(2),
  place(6),
]);

const REPLAY_CODE = encodeMoveLink(GameVariants.SLIDE, [
  place(4),
  place(0),
  place(2),
  place(6),
  place(8),
  place(5),
  { from: 4, to: 3 },
]);

const PAGE_HTML = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '<meta charset="UTF-8" />',
  '<meta property="og:title" content="Tic Tac Toe Disappear" />',
  '<meta property="og:description" content="Play the strategic three-piece variant against AI, a local friend, or an online opponent." />',
  '<meta property="og:type" content="website" />',
  '<meta name="twitter:card" content="summary" />',
  '<meta name="twitter:title" content="Tic Tac Toe Disappear" />',
  '<meta name="twitter:description" content="Play the strategic three-piece variant against AI, a local friend, or an online opponent." />',
  "<title>Tic Tac Toe Disappear</title>",
  "</head>",
  "<body></body>",
  "</html>",
].join("\n");

const pageResponse = (): Response =>
  new Response(PAGE_HTML, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
      etag: '"page-etag"',
      "content-length": String(PAGE_HTML.length),
    },
  });

describe("sharePreviewForSearch", () => {
  it("names the side to move for a valid puzzle code, matching the codec", () => {
    for (const code of [X_TO_MOVE_CODE, O_TO_MOVE_CODE]) {
      const preview = sharePreviewForSearch(`?puzzle=${code}`);
      expect(preview, code).not.toBeNull();
      const side = decodePuzzle(code)!.currentPlayer;
      expect(preview!.title).toContain(`${side} to move`);
      expect(preview!.title).toContain("puzzle");
      expect(preview!.description).toContain("Vanish");
    }
  });

  it("answers puzzle previews without building the retrograde solver tables", async () => {
    vi.resetModules();
    const fresh = await import("../src/lib/sharePreview");
    const solver = await import("@/game/solver");
    const preview = fresh.sharePreviewForSearch(`?puzzle=${X_TO_MOVE_CODE}`);
    expect(preview?.title).toContain("X to move");
    expect(solver.readySolution(GameVariants.VANISH)).toBeNull();
  });

  it("falls through for undecodable puzzle codes", () => {
    for (const search of [
      "?puzzle=",
      "?puzzle=not-a-code",
      "?puzzle=v",
      `?puzzle=${X_TO_MOVE_CODE.slice(0, -1)}x`,
      `?puzzle=${X_TO_MOVE_CODE}extra`,
    ]) {
      expect(sharePreviewForSearch(search), search).toBeNull();
    }
  });

  it("names variant and side to move for a valid position code", () => {
    const preview = sharePreviewForSearch(`?position=${POSITION_CODE}`);
    expect(preview).not.toBeNull();
    expect(preview!.title).toContain("Analysis Lab");
    expect(preview!.title).toContain("Slide");
    expect(preview!.title).toContain("X to move");
  });

  it("falls through for undecodable position codes", () => {
    for (const search of [
      "?position=",
      "?position=garbage",
      "?position=v1.V.012.12.O",
    ]) {
      expect(sharePreviewForSearch(search), search).toBeNull();
    }
  });

  it("names variant, move count and side to move for a play code", () => {
    const preview = sharePreviewForSearch(`?play=${PLAY_CODE}`);
    expect(preview).not.toBeNull();
    expect(preview!.title).toContain("Move");
    expect(preview!.title).toContain("6 moves played");
    expect(preview!.description).toContain("X to move");
  });

  it("falls through for a play code whose moves are illegal in sequence", () => {
    const illegal = encodeMoveLink(GameVariants.VANISH, [place(0), place(0)]);
    expect(sharePreviewForSearch(`?play=${illegal}`)).toBeNull();
  });

  it("names variant and move count for a replay code", () => {
    const preview = sharePreviewForSearch(`?replay=${REPLAY_CODE}`);
    expect(preview).not.toBeNull();
    expect(preview!.title).toContain("replay");
    expect(preview!.title).toContain("Slide");
    expect(preview!.title).toContain("7 moves");
  });

  it("falls through for a tampered replay code", () => {
    const tampered = `${REPLAY_CODE.slice(0, -2)}xx`;
    expect(sharePreviewForSearch(`?replay=${tampered}`)).toBeNull();
  });

  it("names the variant for a variant param, case-insensitively", () => {
    for (const [raw, label] of [
      ["VANISH", "Vanish"],
      ["move", "Move"],
      ["Slide", "Slide"],
    ] as const) {
      const preview = sharePreviewForSearch(`?variant=${raw}`);
      expect(preview, raw).not.toBeNull();
      expect(preview!.title).toContain(label);
    }
  });

  it("falls through for an unknown variant value", () => {
    expect(sharePreviewForSearch("?variant=bogus")).toBeNull();
    expect(sharePreviewForSearch("?variant=")).toBeNull();
  });

  it("returns null when no share param is present", () => {
    for (const search of ["", "?", "?room=friday-game", "?unknown=1"]) {
      expect(sharePreviewForSearch(search), search).toBeNull();
    }
  });

  it("ignores oversized params instead of decoding or echoing them", () => {
    const oversized = "a".repeat(4096);
    expect(sharePreviewForSearch(`?play=${oversized}`)).toBeNull();
    expect(sharePreviewForSearch(`?variant=${oversized}`)).toBeNull();
    expect(sharePreviewForSearch(`?puzzle=${oversized}`)).toBeNull();
  });
});

describe("applySharePreview", () => {
  it("rewrites og, twitter and title tags with the preview", () => {
    const out = applySharePreview(PAGE_HTML, {
      title: "Puzzle — O to move",
      description: "A Vanish puzzle is waiting.",
    });
    expect(out).toContain(
      '<meta property="og:title" content="Puzzle — O to move" />',
    );
    expect(out).toContain(
      '<meta property="og:description" content="A Vanish puzzle is waiting." />',
    );
    expect(out).toContain(
      '<meta name="twitter:title" content="Puzzle — O to move" />',
    );
    expect(out).toContain('<meta name="twitter:card" content="summary" />');
    expect(out).toContain("<title>Puzzle — O to move</title>");
    expect(out).not.toContain('content="Tic Tac Toe Disappear"');
  });

  it("escapes hostile preview values so they cannot break out of attributes", () => {
    const hostile = '"><script>alert(1)</script>';
    const out = applySharePreview(PAGE_HTML, {
      title: hostile,
      description: hostile,
    });
    expect(out).not.toContain("<script>alert(1)</script>");
    expect(out).not.toContain('content=""><');
    expect(out).toContain("&quot;&gt;&lt;script&gt;");
  });

  it("leaves a document with no meta tags and no head untouched", () => {
    const html = "<p>plain</p>";
    expect(
      applySharePreview(html, { title: "T", description: "D" }),
    ).toBe(html);
  });
});

describe("sharePreviewOnRequest", () => {
  it("rewrites the page for a valid puzzle link and keeps cache headers", async () => {
    const response = await sharePreviewOnRequest({
      request: new Request(`https://ttt.example/?puzzle=${X_TO_MOVE_CODE}`),
      next: async () => pageResponse(),
    });
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(body).toContain("puzzle — X to move");
    expect(response.headers.get("cache-control")).toContain("max-age=0");
    expect(response.headers.get("etag")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
  });

  it("passes the untouched page through when no share param decodes", async () => {
    for (const url of [
      "https://ttt.example/",
      "https://ttt.example/?puzzle=not-a-code",
      "https://ttt.example/?variant=bogus",
    ]) {
      const response = await sharePreviewOnRequest({
        request: new Request(url),
        next: async () => pageResponse(),
      });
      expect(await response.text(), url).toBe(PAGE_HTML);
      expect(response.headers.get("etag")).toBe('"page-etag"');
    }
  });

  it("never echoes a hostile param value into the rewritten page", async () => {
    const hostile = '"><script>alert(1)</script>';
    const response = await sharePreviewOnRequest({
      request: new Request(
        `https://ttt.example/?puzzle=${encodeURIComponent(hostile)}&variant=${encodeURIComponent(hostile)}`,
      ),
      next: async () => pageResponse(),
    });
    const body = await response.text();
    expect(body).toBe(PAGE_HTML);
    expect(body).not.toContain("alert(1)");
  });

  it("passes non-HTML assets and non-GET requests through untouched", async () => {
    const asset = new Response("console.log(1)", {
      headers: { "content-type": "text/javascript" },
    });
    const assetResponse = await sharePreviewOnRequest({
      request: new Request(`https://ttt.example/?play=${PLAY_CODE}`),
      next: async () => asset,
    });
    expect(await assetResponse.text()).toBe("console.log(1)");

    const postResponse = await sharePreviewOnRequest({
      request: new Request(`https://ttt.example/?play=${PLAY_CODE}`, {
        method: "POST",
      }),
      next: async () => pageResponse(),
    });
    expect(await postResponse.text()).toBe(PAGE_HTML);
  });

  it("is wired as the Pages middleware entrypoint", async () => {
    const response = await onRequest({
      request: new Request(`https://ttt.example/?variant=MOVE`),
      next: async () => pageResponse(),
    });
    expect(await response.text()).toContain("Move variant");
  });
});
