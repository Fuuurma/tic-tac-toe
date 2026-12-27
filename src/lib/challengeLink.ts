import { decodePuzzle } from "@/game/puzzleCode";
import type { GameState } from "@/game/logic";
import {
  AI_Difficulty,
  PlayerTypes,
  oppositeSymbol,
  type Color,
  type SymbolShape,
} from "@/game/constants";

export type ChallengeLink =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "ready"; state: GameState; target?: number };

export const NO_CHALLENGE_LINK: ChallengeLink = { kind: "absent" };

const readBeatTarget = (raw: string | null): number | undefined => {
  if (raw === null || !/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return value >= 1 && value <= 99 ? value : undefined;
};

export const challengeShareUrl = (
  code: string,
  origin: string,
  beat?: number,
): string =>
  beat === undefined
    ? `${origin}?puzzle=${code}`
    : `${origin}?puzzle=${code}&beat=${beat}`;

export const readChallengeLink = (search: string): ChallengeLink => {
  const params = new URLSearchParams(search);
  const raw = params.get("puzzle");
  if (raw === null) return NO_CHALLENGE_LINK;
  const code = raw.trim();
  if (code.length === 0) return { kind: "invalid" };
  const state = decodePuzzle(code);
  if (state === null) return { kind: "invalid" };
  const target = readBeatTarget(params.get("beat"));
  return target === undefined
    ? { kind: "ready", state }
    : { kind: "ready", state, target };
};

export interface PuzzleIdentity {
  displayName: string;
  color: Color;
  playerShape: SymbolShape;
  opponentName: string;
  opponentColor: Color;
  opponentShape: SymbolShape;
}

export const puzzleGameState = (
  state: GameState,
  identity: PuzzleIdentity,
): GameState => {
  const human = state.currentPlayer;
  const computer = oppositeSymbol(human);
  return {
    ...state,
    challenge: undefined,
    turnDurationMs: null,
    turnTimeRemaining: undefined,
    turnDeadlineAt: undefined,
    aiDifficulty: AI_Difficulty.MASTER,
    players: {
      ...state.players,
      [human]: {
        ...state.players[human],
        username: identity.displayName,
        color: identity.color,
        shape: identity.playerShape,
        type: PlayerTypes.HUMAN,
      },
      [computer]: {
        ...state.players[computer],
        username: identity.opponentName,
        color: identity.opponentColor,
        shape: identity.opponentShape,
        type: PlayerTypes.COMPUTER,
      },
    },
  };
};
