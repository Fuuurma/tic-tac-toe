import { describe, expect, it } from "vitest";
import {
  applySharePreview,
  sharePreviewForSearch,
  sharePreviewOnRequest,
  type SharePreview,
} from "@/lib/sharePreview";
import { en } from "@/i18n/en";
import { readChallengeLink } from "@/lib/challengeLink";
import { dailyPuzzleCode } from "@/lib/dailyPuzzleLink";
import { encodeMoveLink, moveLinkFromSearch } from "@/lib/moveLink";
import { decodeReplayCode, encodeReplayCode } from "@/lib/matchHistory";
import {
  encodeAnalysisPosition,
  readPositionLink,
} from "@/lib/positionLink";
import { decodePuzzle } from "@/game/puzzleCode";
import {
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "@/game/constants";
import type { Move } from "@/game/logic";

const place = (to: number): Move => ({ from: null, to });

const VANISH_OPENING: Move[] = [
  place(0),
  place(4),
  place(8),
  place(2),
  place(6),
];

const X_WINS_DIAGONAL: Move[] = [
  place(0),
  place(1),
  place(4),
  place(2),
  place(8),
];

const MOVE_RELOCATIONS: Move[] = [
  place(5),
  place(0),
  place(7),
  place(8),
  place(2),
  place(6),
  { from: 5, to: 4 },
  { from: 0, to: 1 },
];

const SLIDE_RELOCATION: Move[] = [
  place(4),
  place(0),
  place(2),
  place(6),
  place(8),
  place(5),
  { from: 4, to: 3 },
];

const positionCode = (
  variant: GameVariant,
  xQueue: readonly number[],
  oQueue: readonly number[],
  sideToMove: PlayerSymbol,
): string =>
  encodeAnalysisPosition({ variant, xQueue, oQueue, sideToMove }) as string;

const puzzleCode = (): string => {
  const code = dailyPuzzleCode("2026-03-01");
  expect(code).not.toBeNull();
  return code as string;
};

const crc8 = (bytes: readonly number[]): number => {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
};

const crcValidReplayCode = (body: readonly number[]): string => {
  const withCrc = [...body, crc8(body)];
  return Buffer.from(withCrc).toString("base64url");
};

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta property="og:title" content="Tic Tac Toe Disappear" />
    <meta property="og:description" content="Play the strategic three-piece variant against AI, a local friend, or an online opponent." />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="Tic Tac Toe Disappear" />
    <meta name="twitter:description" content="Play the strategic three-piece variant against AI, a local friend, or an online opponent." />
    <title>Tic Tac Toe Disappear</title>
  </head>
  <body><div id="root"></div></body>
</html>`;

const htmlAsset = (
  body: string = HTML,
  headers: Record<string, string> = {},
): Response =>
  new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache",
      ...headers,
    },
  });

const contextFor = (request: Request, asset: Response) => ({
  request,
  next: async () => asset,
});

describe("sharePreviewForSearch ?position=", () => {
  it("names the variant and side to move", () => {
    const code = positionCode(
      GameVariants.VANISH,
      [0, 2, 6],
      [1, 3, 5],
      PlayerSymbol.X,
    );
    const preview = sharePreviewForSearch(`?position=${code}`);
    expect(preview?.title).toBe("Vanish position — X to move");
    expect(preview?.description).toContain("Vanish");
    expect(preview?.description).toContain("X to move");
  });

  it("covers every variant tag the codec accepts", () => {
    const cases: Array<{
      variant: GameVariant;
      xQueue: number[];
      oQueue: number[];
      side: PlayerSymbol;
    }> = [
      {
        variant: GameVariants.VANISH,
        xQueue: [],
        oQueue: [],
        side: PlayerSymbol.X,
      },
      {
        variant: GameVariants.MOVE,
        xQueue: [0],
        oQueue: [],
        side: PlayerSymbol.O,
      },
      {
        variant: GameVariants.SLIDE,
        xQueue: [4],
        oQueue: [2],
        side: PlayerSymbol.X,
      },
    ];
    for (const { variant, xQueue, oQueue, side } of cases) {
      const code = positionCode(variant, xQueue, oQueue, side);
      const preview = sharePreviewForSearch(`?position=${code}`);
      const label = en[`variant.${variant.toLowerCase()}` as keyof typeof en];
      expect(preview?.title).toBe(`${label} position — ${side} to move`);
    }
  });
});

describe("sharePreviewForSearch ?play=", () => {
  it("names an in-progress game with its move count", () => {
    const code = encodeMoveLink(GameVariants.VANISH, VANISH_OPENING);
    const preview = sharePreviewForSearch(`?play=${code}`);
    expect(preview?.title).toBe("Vanish game — O to move");
    expect(preview?.description).toContain("5 moves");
  });

  it("uses the singular for a one-move game", () => {
    const code = encodeMoveLink(GameVariants.MOVE, [place(4)]);
    const preview = sharePreviewForSearch(`?play=${code}`);
    expect(preview?.title).toBe("Move game — O to move");
    expect(preview?.description).toContain("1 move");
    expect(preview?.description).not.toContain("1 moves");
  });

  it("rejects finished games exactly like moveLinkFromSearch", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: X_WINS_DIAGONAL,
    });
    expect(moveLinkFromSearch(`?play=${code}`)).toBeNull();
    expect(sharePreviewForSearch(`?play=${code}`)).toBeNull();
  });
});

describe("sharePreviewForSearch ?replay=", () => {
  it("reports the solved outcome for a won replay", () => {
    const code = encodeReplayCode({
      variant: GameVariants.VANISH,
      moves: X_WINS_DIAGONAL,
    });
    const preview = sharePreviewForSearch(`?replay=${code}`);
    expect(preview?.title).toBe("Vanish replay — X wins");
    expect(preview?.description).toContain("X wins");
    expect(preview?.description).toContain("5 moves");
  });

  it("reports the side to move for an unfinished replay", () => {
    const code = encodeReplayCode({
      variant: GameVariants.SLIDE,
      moves: SLIDE_RELOCATION,
    });
    const preview = sharePreviewForSearch(`?replay=${code}`);
    expect(preview?.title).toBe("Slide replay — O to move");
  });
});

describe("sharePreviewForSearch ?puzzle=", () => {
  it("names the puzzle and the side to move", () => {
    const preview = sharePreviewForSearch(`?puzzle=${puzzleCode()}`);
    expect(preview?.title).toBe("Vanish puzzle — X to move");
    expect(preview?.description).toContain("puzzle");
  });
});

describe("sharePreviewForSearch pass-through", () => {
  it("returns null for absent, unknown and variant params", () => {
    expect(sharePreviewForSearch("")).toBeNull();
    expect(sharePreviewForSearch("?")).toBeNull();
    expect(sharePreviewForSearch("?room=abc123")).toBeNull();
    expect(sharePreviewForSearch("?variant=vanish")).toBeNull();
    expect(sharePreviewForSearch("?foo=bar")).toBeNull();
  });

  it("returns null for undecodable share params", () => {
    for (const search of [
      "?position=garbage",
      "?play=!!!",
      "?replay=",
      "?puzzle=v!!!",
      "?position=" + "x".repeat(300),
      "?play=" + "A".repeat(400),
      "?puzzle=" + "A".repeat(100),
    ]) {
      expect(sharePreviewForSearch(search), search).toBeNull();
    }
  });

  it("never reflects the raw parameter into the preview", () => {
    const hostile = `<script>alert(1)</script>`;
    for (const param of ["position", "play", "replay", "puzzle"]) {
      const preview = sharePreviewForSearch(`?${param}=${hostile}`);
      expect(preview, param).toBeNull();
    }
    const preview = sharePreviewForSearch(`?puzzle=${puzzleCode()}`);
    expect(preview).not.toBeNull();
    expect(preview?.title).not.toContain("script");
    expect(preview?.description).not.toContain("script");
  });

  it("lets a decodable param win over an earlier undecodable one", () => {
    const code = positionCode(GameVariants.VANISH, [], [], PlayerSymbol.X);
    const preview = sharePreviewForSearch(
      `?play=garbage&position=${code}&replay=!!!`,
    );
    expect(preview?.title).toBe("Vanish position — X to move");
  });
});

describe("sharePreviewForSearch codec parity", () => {
  it("agrees with readPositionLink on accept and reject", () => {
    const codes = [
      positionCode(GameVariants.VANISH, [0, 2, 6], [1, 3, 5], PlayerSymbol.X),
      positionCode(GameVariants.MOVE, [0, 4], [2], PlayerSymbol.O),
      positionCode(GameVariants.SLIDE, [], [], PlayerSymbol.X),
      "v1.V.0.1.X",
      "v2.V.0.1.X",
      "v1.X.0.1.X",
      "v1.V.0.1.Y",
      "v1.V.0.1",
      "garbage",
      "",
      "x".repeat(250),
    ];
    for (const code of codes) {
      const search = `?position=${encodeURIComponent(code)}`;
      const expected = readPositionLink(search).kind === "ready";
      expect(sharePreviewForSearch(search) !== null, code).toBe(expected);
    }
  });

  it("agrees with moveLinkFromSearch on accept and reject", () => {
    const codes = [
      encodeMoveLink(GameVariants.VANISH, VANISH_OPENING),
      encodeMoveLink(GameVariants.MOVE, MOVE_RELOCATIONS),
      encodeMoveLink(GameVariants.SLIDE, SLIDE_RELOCATION),
      encodeReplayCode({
        variant: GameVariants.VANISH,
        moves: X_WINS_DIAGONAL,
      }),
      "!!!",
      "",
      "A".repeat(400),
    ];
    for (const code of codes) {
      const search = `?play=${encodeURIComponent(code)}`;
      const expected = moveLinkFromSearch(search) !== null;
      expect(sharePreviewForSearch(search) !== null, code).toBe(expected);
    }
  });

  it("agrees with decodeReplayCode on structurally valid codes", () => {
    const codes = [
      encodeReplayCode({
        variant: GameVariants.VANISH,
        moves: X_WINS_DIAGONAL,
      }),
      encodeReplayCode({
        variant: GameVariants.MOVE,
        moves: MOVE_RELOCATIONS,
      }),
      encodeReplayCode({ variant: GameVariants.SLIDE, moves: [] }),
      "!!!",
      "",
      "A".repeat(400),
    ];
    for (const code of codes) {
      const structurallyValid = decodeReplayCode(code) !== null;
      const replayable =
        structurallyValid &&
        sharePreviewForSearch(`?replay=${encodeURIComponent(code)}`) !== null;
      expect(replayable).toBe(structurallyValid);
    }
  });

  it("rejects a crc-valid replay whose moves are not legal", () => {
    const illegal = crcValidReplayCode([
      1,
      0,
      2,
      (15 << 4) | 0,
      (15 << 4) | 0,
    ]);
    expect(decodeReplayCode(illegal)).not.toBeNull();
    expect(sharePreviewForSearch(`?replay=${illegal}`)).toBeNull();
  });

  it("agrees with decodePuzzle on accept and reject", () => {
    const codes = [
      puzzleCode(),
      puzzleCode() + "x",
      "v!!!",
      "",
      "A".repeat(40),
      "z".repeat(33),
    ];
    for (const code of codes) {
      const expected = decodePuzzle(code) !== null;
      expect(
        sharePreviewForSearch(`?puzzle=${encodeURIComponent(code)}`) !== null,
        code,
      ).toBe(expected);
      expect(readChallengeLink(`?puzzle=${code}`).kind === "ready").toBe(
        expected,
      );
    }
  });
});

describe("applySharePreview", () => {
  const preview: SharePreview = {
    title: "Vanish puzzle — X to move",
    description: "A Vanish puzzle someone shared.",
  };

  it("rewrites og and twitter meta while leaving the rest untouched", () => {
    const out = applySharePreview(HTML, preview);
    expect(out).not.toBeNull();
    expect(out).toContain(
      '<meta property="og:title" content="Vanish puzzle — X to move" />',
    );
    expect(out).toContain(
      '<meta property="og:description" content="A Vanish puzzle someone shared." />',
    );
    expect(out).toContain(
      '<meta name="twitter:title" content="Vanish puzzle — X to move" />',
    );
    expect(out).toContain(
      '<meta name="twitter:description" content="A Vanish puzzle someone shared." />',
    );
    expect(out).toContain('<meta name="twitter:card" content="summary" />');
    expect(out).toContain("<title>Tic Tac Toe Disappear</title>");
    expect(out).not.toContain('property="og:title" content="Tic Tac Toe Disappear"');
    expect(out).not.toContain('name="twitter:title" content="Tic Tac Toe Disappear"');
  });

  it("escapes preview text inside the content attribute", () => {
    const evil: SharePreview = {
      title: 'x"><script>alert(1)</script>',
      description: 'a "quoted" & <tagged>',
    };
    const out = applySharePreview(HTML, evil);
    expect(out).not.toBeNull();
    expect(out).not.toContain('"><script>');
    expect(out).toContain("&quot;&gt;&lt;script&gt;");
    expect(out).toContain("&amp;");
    expect(out).toContain("&lt;tagged&gt;");
  });

  it("returns null when the document has no share meta tags", () => {
    expect(
      applySharePreview("<html><body>plain</body></html>", preview),
    ).toBeNull();
    expect(applySharePreview("", preview)).toBeNull();
  });
});

describe("sharePreviewOnRequest", () => {
  it("rewrites the asset HTML for a decodable share link", async () => {
    const asset = htmlAsset();
    const request = new Request("https://ttt.example/?puzzle=" + puzzleCode());
    const res = await sharePreviewOnRequest(contextFor(request, asset));
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Vanish puzzle — X to move");
    expect(body).not.toContain('property="og:title" content="Tic Tac Toe Disappear"');
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-cache");
  });

  it("passes root and unknown paths through untouched", async () => {
    for (const url of [
      "https://ttt.example/",
      "https://ttt.example/play",
      "https://ttt.example/?room=abc",
      "https://ttt.example/?variant=vanish",
      "https://ttt.example/?puzzle=garbage",
    ]) {
      const asset = htmlAsset();
      const res = await sharePreviewOnRequest(
        contextFor(new Request(url), asset),
      );
      expect(res, url).toBe(asset);
    }
  });

  it("passes non-HTML assets through untouched even with a share param", async () => {
    const asset = new Response("console.log(1)", {
      status: 200,
      headers: { "content-type": "application/javascript" },
    });
    const request = new Request(
      "https://ttt.example/assets/app.js?play=" +
        encodeMoveLink(GameVariants.VANISH, VANISH_OPENING),
    );
    const res = await sharePreviewOnRequest(contextFor(request, asset));
    expect(res).toBe(asset);
  });

  it("passes non-GET requests through untouched", async () => {
    const asset = htmlAsset();
    const request = new Request(
      "https://ttt.example/?puzzle=" + puzzleCode(),
      { method: "POST" },
    );
    const res = await sharePreviewOnRequest(contextFor(request, asset));
    expect(res).toBe(asset);
  });
});
