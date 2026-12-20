import { beforeAll, describe, expect, it } from "vitest";
import {
  dailyPuzzleCode,
  dailyPuzzlePosition,
  dailyPuzzleShareUrl,
} from "@/lib/dailyPuzzleLink";
import { readChallengeLink } from "@/lib/challengeLink";
import { dailyPuzzleMoves } from "@/game/dailyPuzzle";
import { decodePuzzle } from "@/game/puzzleCode";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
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
import { lookup, solve } from "@/game/solver";

const ISO_DATE = "2026-03-01";
const ORIGIN = "https://example.com";
const PATHNAME = "/tic-tac-toe/";

const freshVanishGame = (): GameState =>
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

const replay = (state: GameState, moves: readonly Move[]): GameState => {
  let current = state;
  for (const move of moves) {
    const next = applyMove(current, move);
    if (!next) throw new Error(`replay move to ${move.to} was rejected`);
    current = next;
  }
  return current;
};

let dailyMoves: Move[] | null = null;

beforeAll(() => {
  solve(GameVariants.VANISH);
  dailyMoves = dailyPuzzleMoves(ISO_DATE);
}, 180_000);

describe("dailyPuzzlePosition", () => {
  it("builds the active X-to-move position replaying the daily moves", () => {
    expect(dailyMoves).not.toBeNull();
    const position = dailyPuzzlePosition(ISO_DATE);
    expect(position).not.toBeNull();
    const expected = replay(freshVanishGame(), dailyMoves as Move[]);
    expect(position?.board).toEqual(expected.board);
    expect(position?.moves).toEqual(expected.moves);
    expect(position?.currentPlayer).toBe(PlayerSymbol.X);
    expect(position !== null && isGameActive(position)).toBe(true);
  });
});

describe("dailyPuzzleCode", () => {
  it("round-trips through decodePuzzle to the same winning position", () => {
    const code = dailyPuzzleCode(ISO_DATE);
    expect(code).not.toBeNull();
    const decoded = decodePuzzle(code as string);
    expect(decoded).not.toBeNull();
    const position = dailyPuzzlePosition(ISO_DATE);
    expect(decoded?.board).toEqual(position?.board);
    expect(decoded?.moves).toEqual(position?.moves);
    expect(decoded?.currentPlayer).toBe(PlayerSymbol.X);
    expect(decoded !== null && lookup(decoded)?.outcome).toBe("win");
  });
});

describe("dailyPuzzleShareUrl", () => {
  it("embeds the encoded code and reads back as a ready challenge link", () => {
    const code = dailyPuzzleCode(ISO_DATE);
    expect(code).not.toBeNull();
    const url = dailyPuzzleShareUrl(ISO_DATE, ORIGIN, PATHNAME);
    expect(url).toBe(
      `${ORIGIN}${PATHNAME}?puzzle=${encodeURIComponent(code as string)}`,
    );
    const parsed = new URL(url);
    expect(parsed.origin).toBe(ORIGIN);
    expect(parsed.pathname).toBe(PATHNAME);
    expect(parsed.searchParams.get("puzzle")).toBe(code);
    const link = readChallengeLink(parsed.search);
    expect(link).toMatchObject({ kind: "ready" });
    if (link.kind !== "ready") return;
    const position = dailyPuzzlePosition(ISO_DATE);
    expect(link.state.board).toEqual(position?.board);
    expect(link.state.moves).toEqual(position?.moves);
    expect(link.state.currentPlayer).toBe(PlayerSymbol.X);
  });
});

describe("malformed dates", () => {
  it("return null position and code and the bare base URL fallback", () => {
    for (const bad of [
      "",
      "not-a-date",
      "2026-3-01",
      "2026-13-01",
      "2026-02-30",
      "01/03/2026",
    ]) {
      expect(dailyPuzzlePosition(bad), bad).toBeNull();
      expect(dailyPuzzleCode(bad), bad).toBeNull();
      expect(dailyPuzzleShareUrl(bad, ORIGIN, PATHNAME), bad).toBe(
        `${ORIGIN}${PATHNAME}`,
      );
    }
  });
});
