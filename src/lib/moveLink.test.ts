import { describe, expect, it } from "vitest";
import { decodeReplayCode } from "./replayCode";
import {
  NO_PLAY_LINK,
  buildPlayUrl,
  decodeMoveLink,
  encodeMoveLink,
  moveLinkFromSearch,
  readPlayLink,
  replayLinkState,
} from "./moveLink";
import {
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  type GameVariant,
} from "@/game/constants";
import { isGameActive, type GameState, type Move } from "@/game/logic";

const place = (to: number): Move => ({ from: null, to });

const VANISH_OPENING: Move[] = [
  place(0),
  place(4),
  place(8),
  place(2),
  place(6),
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

const ALL_VARIANTS: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];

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

const craftCode = (body: readonly number[]): string => {
  const withCrc = [...body, crc8(body)];
  return Buffer.from(withCrc).toString("base64url");
};

const boardWith = (
  entries: ReadonlyArray<readonly [number, PlayerSymbol]>,
): GameState["board"] => {
  const board: GameState["board"] = Array(9).fill(null);
  for (const [index, symbol] of entries) board[index] = symbol;
  return board;
};

describe("encodeMoveLink", () => {
  it("returns the replay codec string for the variant and moves", () => {
    for (const variant of ALL_VARIANTS) {
      const code = encodeMoveLink(variant, VANISH_OPENING);
      expect(decodeReplayCode(code)).toEqual({
        variant,
        moves: VANISH_OPENING,
      });
    }
  });
});

describe("buildPlayUrl", () => {
  const code = encodeMoveLink(GameVariants.VANISH, VANISH_OPENING);

  it("appends the play param to a bare base", () => {
    expect(buildPlayUrl("https://example.com/", code)).toBe(
      `https://example.com/?play=${code}`,
    );
    expect(buildPlayUrl("/play", code)).toBe(`/play?play=${code}`);
  });

  it("keeps existing params and the fragment untouched", () => {
    expect(buildPlayUrl("https://example.com/?room=abc&x=%20", code)).toBe(
      `https://example.com/?room=abc&x=%20&play=${code}`,
    );
    expect(buildPlayUrl("https://example.com/path#frag", code)).toBe(
      `https://example.com/path?play=${code}#frag`,
    );
    expect(
      buildPlayUrl("https://example.com/?room=abc#frag", code),
    ).toBe(`https://example.com/?room=abc&play=${code}#frag`);
  });

  it("produces a URL moveLinkFromSearch can read back", () => {
    const url = buildPlayUrl("https://example.com/?room=abc", code);
    const link = moveLinkFromSearch(new URL(url).search);
    expect(link?.variant).toBe(GameVariants.VANISH);
    expect(link?.moves).toEqual(VANISH_OPENING);
  });

  it("replaces a stale play param so the new code wins", () => {
    const stale = encodeMoveLink(GameVariants.SLIDE, SLIDE_RELOCATION);
    const fresh = encodeMoveLink(GameVariants.VANISH, VANISH_OPENING);
    const url = buildPlayUrl(
      `https://example.com/?play=${stale}&x=1&room=abc`,
      fresh,
    );
    const link = moveLinkFromSearch(new URL(url).search);
    expect(link?.variant).toBe(GameVariants.VANISH);
    expect(link?.moves).toEqual(VANISH_OPENING);
    const params = new URL(url).searchParams;
    expect(params.get("x")).toBe("1");
    expect(params.get("room")).toBe("abc");
  });

  it("replaces play params whose keys are percent-encoded", () => {
    const stale = encodeMoveLink(GameVariants.SLIDE, SLIDE_RELOCATION);
    const fresh = encodeMoveLink(GameVariants.VANISH, VANISH_OPENING);
    for (const key of ["%70lay", "p%6Cay", "pla%79", "%70%6C%61%79"]) {
      const url = buildPlayUrl(`https://example.com/?${key}=${stale}&x=1`, fresh);
      const link = moveLinkFromSearch(new URL(url).search);
      expect(link?.variant, key).toBe(GameVariants.VANISH);
      expect(link?.moves, key).toEqual(VANISH_OPENING);
      expect(new URL(url).searchParams.get("x"), key).toBe("1");
    }
  });

  it("replaces every stale play param however its key is encoded", () => {
    const stale = encodeMoveLink(GameVariants.SLIDE, SLIDE_RELOCATION);
    const fresh = encodeMoveLink(GameVariants.VANISH, VANISH_OPENING);
    const url = buildPlayUrl(
      `https://example.com/?play=${stale}&%70lay=${stale}&replay=keep#frag`,
      fresh,
    );
    const link = moveLinkFromSearch(new URL(url).search);
    expect(link?.variant).toBe(GameVariants.VANISH);
    expect(link?.moves).toEqual(VANISH_OPENING);
    const params = new URL(url).searchParams;
    expect(params.get("replay")).toBe("keep");
    expect(url.endsWith("#frag")).toBe(true);
  });
});

describe("replayLinkState projection", () => {
  it("projects a finished Vanish line to the terminal state", () => {
    const moves = [place(0), place(3), place(1), place(4), place(2)];
    const state = replayLinkState(GameVariants.VANISH, moves);
    expect(state).not.toBeNull();
    expect(state?.winner).toBe(PlayerSymbol.X);
  });

  it("rejects a move after a winning ply", () => {
    const moves = [place(0), place(3), place(1), place(4), place(2), place(5)];
    expect(replayLinkState(GameVariants.VANISH, moves)).toBeNull();
  });
});

describe("decodeMoveLink", () => {
  const ROUND_TRIPS: ReadonlyArray<{
    variant: GameVariant;
    moves: Move[];
    sideToMove: PlayerSymbol;
    xLedger: number[];
    oLedger: number[];
    board: GameState["board"];
  }> = [
    {
      variant: GameVariants.VANISH,
      moves: VANISH_OPENING,
      sideToMove: PlayerSymbol.O,
      xLedger: [0, 8, 6],
      oLedger: [4, 2],
      board: boardWith([
        [0, PlayerSymbol.X],
        [8, PlayerSymbol.X],
        [6, PlayerSymbol.X],
        [4, PlayerSymbol.O],
        [2, PlayerSymbol.O],
      ]),
    },
    {
      variant: GameVariants.VANISH,
      moves: VANISH_OPENING.slice(0, 4),
      sideToMove: PlayerSymbol.X,
      xLedger: [0, 8],
      oLedger: [4, 2],
      board: boardWith([
        [0, PlayerSymbol.X],
        [8, PlayerSymbol.X],
        [4, PlayerSymbol.O],
        [2, PlayerSymbol.O],
      ]),
    },
    {
      variant: GameVariants.MOVE,
      moves: MOVE_RELOCATIONS,
      sideToMove: PlayerSymbol.X,
      xLedger: [7, 2, 4],
      oLedger: [8, 6, 1],
      board: boardWith([
        [7, PlayerSymbol.X],
        [2, PlayerSymbol.X],
        [4, PlayerSymbol.X],
        [8, PlayerSymbol.O],
        [6, PlayerSymbol.O],
        [1, PlayerSymbol.O],
      ]),
    },
    {
      variant: GameVariants.SLIDE,
      moves: SLIDE_RELOCATION,
      sideToMove: PlayerSymbol.O,
      xLedger: [2, 8, 3],
      oLedger: [0, 6, 5],
      board: boardWith([
        [2, PlayerSymbol.X],
        [8, PlayerSymbol.X],
        [3, PlayerSymbol.X],
        [0, PlayerSymbol.O],
        [6, PlayerSymbol.O],
        [5, PlayerSymbol.O],
      ]),
    },
  ];

  it("replays every ply into a live two-human position for each variant", () => {
    for (const expected of ROUND_TRIPS) {
      const code = encodeMoveLink(expected.variant, expected.moves);
      const link = decodeMoveLink(code);
      expect(link, `${expected.variant} ${code}`).not.toBeNull();
      if (link === null) continue;
      expect(link.variant).toBe(expected.variant);
      expect(link.moves).toEqual(expected.moves);
      expect(link.state.variant).toBe(expected.variant);
      expect(link.state.gameMode).toBe(GameModes.VS_FRIEND);
      expect(link.state.currentPlayer).toBe(expected.sideToMove);
      expect(link.state.moveCount).toBe(expected.moves.length);
      expect(link.state.board).toEqual(expected.board);
      expect(link.state.moves[PlayerSymbol.X]).toEqual(expected.xLedger);
      expect(link.state.moves[PlayerSymbol.O]).toEqual(expected.oLedger);
      expect(isGameActive(link.state)).toBe(true);
      expect(link.state.players[PlayerSymbol.X].type).toBe(PlayerTypes.HUMAN);
      expect(link.state.players[PlayerSymbol.O].type).toBe(PlayerTypes.HUMAN);
      expect(link.state.turnDurationMs).toBeNull();
      expect(link.state.turnTimeRemaining).toBeUndefined();
      expect(link.state.turnDeadlineAt).toBeUndefined();
    }
  });

  it("seats either side to move on the same device for pass-and-play", () => {
    const even = decodeMoveLink(
      encodeMoveLink(GameVariants.VANISH, VANISH_OPENING.slice(0, 4)),
    );
    const odd = decodeMoveLink(
      encodeMoveLink(GameVariants.VANISH, VANISH_OPENING),
    );
    expect(even?.state.currentPlayer).toBe(PlayerSymbol.X);
    expect(odd?.state.currentPlayer).toBe(PlayerSymbol.O);
    for (const link of [even, odd]) {
      expect(link?.state.players[PlayerSymbol.X].type).toBe(
        PlayerTypes.HUMAN,
      );
      expect(link?.state.players[PlayerSymbol.O].type).toBe(
        PlayerTypes.HUMAN,
      );
    }
  });

  it("decodes an empty move list to the initial active position", () => {
    const link = decodeMoveLink(encodeMoveLink(GameVariants.SLIDE, []));
    expect(link).not.toBeNull();
    if (link === null) return;
    expect(link.moves).toEqual([]);
    expect(link.state.moveCount).toBe(0);
    expect(link.state.currentPlayer).toBe(PlayerSymbol.X);
    expect(link.state.board.every((cell) => cell === null)).toBe(true);
    expect(isGameActive(link.state)).toBe(true);
  });

  it("rejects a ply that is not in legalMoves at its turn", () => {
    const cases: ReadonlyArray<{
      variant: GameVariant;
      moves: Move[];
      why: string;
    }> = [
      {
        variant: GameVariants.VANISH,
        moves: [place(0), place(0)],
        why: "occupied cell",
      },
      {
        variant: GameVariants.VANISH,
        moves: [...VANISH_OPENING.slice(0, 4), { from: 0, to: 1 }],
        why: "Vanish never relocates",
      },
      {
        variant: GameVariants.MOVE,
        moves: [place(5), place(0), { from: 5, to: 1 }],
        why: "Move relocation before three marks",
      },
      {
        variant: GameVariants.MOVE,
        moves: [...MOVE_RELOCATIONS.slice(0, 6), place(1)],
        why: "Move placement once relocation phase begins",
      },
      {
        variant: GameVariants.MOVE,
        moves: [...MOVE_RELOCATIONS.slice(0, 6), { from: 0, to: 1 }],
        why: "Move slide from the opponent's mark",
      },
      {
        variant: GameVariants.SLIDE,
        moves: [place(0), place(8), place(2), place(6), place(4), { from: 0, to: 5 }],
        why: "Slide to a non-adjacent cell",
      },
      {
        variant: GameVariants.SLIDE,
        moves: [place(0), place(8), place(2), place(6), { from: 0, to: 4 }],
        why: "Slide before three marks",
      },
    ];
    for (const { variant, moves, why } of cases) {
      const code = encodeMoveLink(variant, moves);
      expect(decodeReplayCode(code), `${why}: codec must accept`).not.toBeNull();
      expect(decodeMoveLink(code), `${why}: ${code}`).toBeNull();
    }
  });

  it("rejects a move list that reaches a terminal position", () => {
    const winningLine: Move[] = [
      place(0),
      place(3),
      place(1),
      place(4),
      place(2),
    ];
    for (const variant of ALL_VARIANTS) {
      for (const moves of [winningLine, [...winningLine, place(7)]]) {
        const code = encodeMoveLink(variant, moves);
        expect(decodeReplayCode(code), variant).not.toBeNull();
        expect(decodeMoveLink(code), variant).toBeNull();
      }
    }
  });

  it("returns null without throwing for hostile inputs", () => {
    const valid = encodeMoveLink(GameVariants.VANISH, VANISH_OPENING);
    const flipped = `${valid[0] === "A" ? "B" : "A"}${valid.slice(1)}`;
    const cases: unknown[] = [
      "",
      "   ",
      "!!!",
      "not a code",
      "A".repeat(300),
      valid.slice(0, -1),
      valid.slice(0, 3),
      `${valid}A`,
      flipped,
      craftCode([2, 0, 0]),
      craftCode([1, 9, 0]),
      null,
      42,
    ];
    for (const hostile of cases) {
      expect(
        decodeMoveLink(hostile as string),
        String(hostile).slice(0, 24),
      ).toBeNull();
    }
  });
});

describe("moveLinkFromSearch", () => {
  const code = encodeMoveLink(GameVariants.SLIDE, SLIDE_RELOCATION);

  it("returns null when the play param is absent or invalid", () => {
    for (const search of [
      "",
      "?",
      "?room=friday-game",
      "?puzzlex=abc",
      "?PLAY=" + code,
      "?play=",
      "?play=%20%20",
      "?play=not-a-code",
      `?play=${code.slice(0, -1)}`,
    ]) {
      expect(moveLinkFromSearch(search), search).toBeNull();
    }
  });

  it("extracts and decodes the play param among other params", () => {
    const link = moveLinkFromSearch(
      `?room=abc&play=${encodeURIComponent(code)}&x=1`,
    );
    expect(link?.variant).toBe(GameVariants.SLIDE);
    expect(link?.moves).toEqual(SLIDE_RELOCATION);
    expect(link?.state.currentPlayer).toBe(PlayerSymbol.O);
  });
});

describe("readPlayLink", () => {
  const code = encodeMoveLink(GameVariants.VANISH, VANISH_OPENING);

  it("is absent when there is no play param", () => {
    for (const search of [
      "",
      "?",
      "?room=friday-game",
      "?puzzle=abc",
      "?PLAY=" + code,
    ]) {
      expect(readPlayLink(search), search).toEqual(NO_PLAY_LINK);
      expect(readPlayLink(search), search).toEqual({ kind: "absent" });
    }
  });

  it("is invalid for an empty, whitespace-only or undecodable code", () => {
    for (const search of [
      "?play=",
      "?play=%20%20",
      "?play=not-a-code",
      `?play=${code.slice(0, -1)}`,
      `?play=${code}extra`,
    ]) {
      expect(readPlayLink(search), search).toEqual({ kind: "invalid" });
    }
  });

  it("is invalid for a code whose moves cannot be played or are finished", () => {
    const illegal = encodeMoveLink(GameVariants.VANISH, [place(0), place(0)]);
    const finished: Move[] = [place(0), place(3), place(1), place(4), place(2)];
    const finishedCode = encodeMoveLink(GameVariants.VANISH, finished);
    const trailingCode = encodeMoveLink(GameVariants.VANISH, [
      ...finished,
      place(7),
    ]);
    for (const bad of [illegal, finishedCode, trailingCode]) {
      expect(readPlayLink(`?play=${bad}`), bad).toEqual({ kind: "invalid" });
    }
  });

  it("is ready with the decoded link for a valid active code", () => {
    const result = readPlayLink(
      `?room=abc&play=${encodeURIComponent(code)}&x=1`,
    );
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.link.variant).toBe(GameVariants.VANISH);
    expect(result.link.moves).toEqual(VANISH_OPENING);
    expect(result.link.state.currentPlayer).toBe(PlayerSymbol.O);
    expect(isGameActive(result.link.state)).toBe(true);
  });

  it("is ready for an empty move list and a whitespace-padded code", () => {
    const empty = encodeMoveLink(GameVariants.SLIDE, []);
    const emptyResult = readPlayLink(`?play=${empty}`);
    expect(emptyResult.kind).toBe("ready");
    if (emptyResult.kind === "ready") {
      expect(emptyResult.link.moves).toEqual([]);
    }
    expect(readPlayLink(`?play=%20${code}%20`).kind).toBe("ready");
  });
});
