import { describe, expect, it } from "vitest";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  type GameVariant,
} from "@/game/constants";
import { applyMove, createInitialGameState, type GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { encodeMoveLink } from "@/lib/moveLink";
import { encodeAnalysisPosition } from "@/lib/positionLink";
import { encodeReplayCode } from "@/lib/replayCode";
import { sharePreviewFor } from "@/lib/sharePreview";
import {
  landingVariantFromSearch,
  parseVariantParam,
} from "@/lib/variantLanding";

const MOVE_PREVIEW_TITLE = "Move variant — Tic Tac Toe Disappear";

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

const OPENING_MOVES = [0, 4, 8, 2, 6].map((to) => ({ from: null, to }));

const puzzleCode = encodePuzzle(playCells(vanishState(), [1, 0, 3, 2]));
const positionCode = encodeAnalysisPosition({
  variant: GameVariants.SLIDE,
  xQueue: [0, 2, 6],
  oQueue: [1, 3, 5],
  sideToMove: PlayerSymbol.X,
});
const playCode = encodeMoveLink(GameVariants.VANISH, OPENING_MOVES);
const replayCode = encodeReplayCode({
  variant: GameVariants.VANISH,
  moves: OPENING_MOVES,
});

const FOCUSED_PARAMS: readonly (readonly [string, string])[] = [
  ["room", "friday-game"],
  ["puzzle", puzzleCode ?? "not-a-code"],
  ["position", positionCode ?? "not-a-code"],
  ["play", playCode],
  ["replay", replayCode],
];

describe("parseVariantParam", () => {
  it("returns the variant for each exact id", () => {
    expect(parseVariantParam(GameVariants.VANISH)).toBe(GameVariants.VANISH);
    expect(parseVariantParam(GameVariants.MOVE)).toBe(GameVariants.MOVE);
    expect(parseVariantParam(GameVariants.SLIDE)).toBe(GameVariants.SLIDE);
  });

  it("returns null for empty, lowercase, unknown, and null values", () => {
    expect(parseVariantParam("")).toBeNull();
    expect(parseVariantParam("vanish")).toBeNull();
    expect(parseVariantParam("move")).toBeNull();
    expect(parseVariantParam("slide")).toBeNull();
    expect(parseVariantParam("Vanish")).toBeNull();
    expect(parseVariantParam("chess")).toBeNull();
    expect(parseVariantParam(null)).toBeNull();
  });
});

describe("landingVariantFromSearch", () => {
  it("returns the variant each accepted id names", () => {
    for (const variant of Object.values(GameVariants) as GameVariant[]) {
      expect(landingVariantFromSearch(`?variant=${variant}`)).toBe(variant);
    }
  });

  it("returns null for missing, empty, lower-case and unknown values", () => {
    for (const search of [
      "",
      "?",
      "?foo=bar",
      "?variant",
      "?variant=",
      "?variant=move",
      "?variant=slide",
      "?variant=vanish",
      "?variant=chess",
      "?variant=MOVE%20",
      "?variant= MOVE",
    ]) {
      expect(landingVariantFromSearch(search), search).toBeNull();
    }
  });

  it("returns null when any focused share param is present, whatever its value", () => {
    for (const key of ["room", "puzzle", "position", "play", "replay"]) {
      for (const search of [
        `?variant=MOVE&${key}=x`,
        `?${key}=x&variant=MOVE`,
        `?variant=MOVE&${key}=`,
        `?variant=SLIDE&${key}`,
      ]) {
        expect(landingVariantFromSearch(search), search).toBeNull();
      }
    }
  });

  it("keeps the shared preview's precedence: a focused param never lands as the Move variant", () => {
    for (const [key, value] of FOCUSED_PARAMS) {
      const url = new URL(
        `https://example.test/?variant=MOVE&${key}=${encodeURIComponent(value)}`,
      );
      const preview = sharePreviewFor(url);
      expect(preview, `${key} preview`).not.toBeNull();
      expect(preview?.title, key).not.toBe(MOVE_PREVIEW_TITLE);
      expect(landingVariantFromSearch(url.search), key).toBeNull();
    }
  });
});
