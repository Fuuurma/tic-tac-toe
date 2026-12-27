import { describe, expect, it } from "vitest";
import { challengeShareUrl, readChallengeLink } from "@/lib/challengeLink";
import { decodePuzzle, encodePuzzle } from "@/game/puzzleCode";
import {
  applyMove,
  createInitialGameState,
  type GameState,
} from "@/game/logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";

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

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const CODE = encodePuzzle(play(vanishState(), [1, 0, 3, 2]))!;
const ORIGIN = "https://play.example.com";

describe("readChallengeLink beat target", () => {
  it("reads a target from 1 to 99", () => {
    for (const beat of ["1", "4", "99"]) {
      const link = readChallengeLink(`?puzzle=${CODE}&beat=${beat}`);
      expect(link.kind, beat).toBe("ready");
      if (link.kind !== "ready") continue;
      expect(link.target, beat).toBe(Number(beat));
    }
  });

  it("ignores out-of-range and malformed beat values so the puzzle still opens", () => {
    for (const beat of ["0", "100", "4x", "", "-1", "1.5", "abc"]) {
      const link = readChallengeLink(`?puzzle=${CODE}&beat=${beat}`);
      expect(link.kind, beat).toBe("ready");
      if (link.kind !== "ready") continue;
      expect(link.target, beat).toBeUndefined();
    }
  });

  it("returns ready with no target when beat is missing", () => {
    const link = readChallengeLink(`?puzzle=${CODE}`);
    expect(link.kind).toBe("ready");
    if (link.kind !== "ready") return;
    expect(link.target).toBeUndefined();
    expect(link.state).toEqual(decodePuzzle(CODE));
  });

  it("keeps an invalid puzzle invalid even with a valid beat", () => {
    expect(readChallengeLink("?puzzle=not-a-code&beat=4")).toEqual({
      kind: "invalid",
    });
    expect(readChallengeLink("?puzzle=&beat=4")).toEqual({ kind: "invalid" });
  });
});

describe("challengeShareUrl", () => {
  it("keeps the existing link shape when no beat is given", () => {
    expect(challengeShareUrl(CODE, ORIGIN)).toBe(`${ORIGIN}?puzzle=${CODE}`);
  });

  it("round-trips through challengeShareUrl and readChallengeLink", () => {
    const url = challengeShareUrl(CODE, ORIGIN, 4);
    expect(url).toBe(`${ORIGIN}?puzzle=${CODE}&beat=4`);
    const link = readChallengeLink(url.slice(ORIGIN.length));
    expect(link.kind).toBe("ready");
    if (link.kind !== "ready") return;
    expect(link.target).toBe(4);
    expect(link.state).toEqual(decodePuzzle(CODE));
  });
});
