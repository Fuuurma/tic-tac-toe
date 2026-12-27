import {
  PLAYER_CONFIG,
  GameModes,
  PlayerSymbol,
  type GameVariant,
} from "../game/constants";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  legalMoves,
  type GameState,
  type Move,
} from "../game/logic";
import { decodeReplayCode, encodeReplayCode } from "./replayCode";

export interface MoveLink {
  variant: GameVariant;
  moves: Move[];
  state: GameState;
}

export type PlayLink =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "ready"; link: MoveLink };

export const NO_PLAY_LINK: PlayLink = { kind: "absent" };

const linkSeedState = (variant: GameVariant): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant,
      playerXName: PLAYER_CONFIG[PlayerSymbol.X].label,
      playerOName: PLAYER_CONFIG[PlayerSymbol.O].label,
      playerColor: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
      opponentColor: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
      humanSymbol: PlayerSymbol.X,
      turnDurationMs: null,
    },
    0,
  );

const isSameMove = (a: Move, b: Move): boolean =>
  a.from === b.from && a.to === b.to;

export function encodeMoveLink(
  variant: GameVariant,
  moves: readonly Move[],
): string {
  return encodeReplayCode({ variant, moves: [...moves] });
}

const isPlayParam = (part: string): boolean =>
  new URLSearchParams(part).has("play");

export function buildPlayUrl(base: string, code: string): string {
  const hashAt = base.indexOf("#");
  const beforeHash = hashAt === -1 ? base : base.slice(0, hashAt);
  const hash = hashAt === -1 ? "" : base.slice(hashAt);
  const qAt = beforeHash.indexOf("?");
  const query = qAt === -1 ? "" : beforeHash.slice(qAt + 1);
  const parts = query.split("&");
  const hasPlay = qAt !== -1 && parts.some(isPlayParam);
  if (!hasPlay) {
    const joiner = beforeHash.includes("?")
      ? beforeHash.endsWith("?") || beforeHash.endsWith("&")
        ? ""
        : "&"
      : "?";
    return `${beforeHash}${joiner}play=${encodeURIComponent(code)}${hash}`;
  }
  const path = beforeHash.slice(0, qAt);
  const kept = parts.filter((part) => !isPlayParam(part)).join("&");
  const play = `play=${encodeURIComponent(code)}`;
  const nextQuery = kept === "" ? play : `${kept}&${play}`;
  return `${path}?${nextQuery}${hash}`;
}

export function replayLinkState(
  variant: GameVariant,
  moves: readonly Move[],
): GameState | null {
  try {
    let state = linkSeedState(variant);
    for (const move of moves) {
      if (!legalMoves(state).some((legal) => isSameMove(legal, move))) {
        return null;
      }
      const next = applyMove(state, move, 0);
      if (next === null) return null;
      state = next;
    }
    return state;
  } catch {
    return null;
  }
}

export function decodeMoveLink(code: string): MoveLink | null {
  try {
    const decoded = decodeReplayCode(code);
    if (decoded === null) return null;
    const state = replayLinkState(decoded.variant, decoded.moves);
    if (state === null || !isGameActive(state)) return null;
    return { variant: decoded.variant, moves: decoded.moves, state };
  } catch {
    return null;
  }
}

export function readPlayLink(search: string): PlayLink {
  const raw = new URLSearchParams(search).get("play");
  if (raw === null) return NO_PLAY_LINK;
  const code = raw.trim();
  if (code.length === 0) return { kind: "invalid" };
  const link = decodeMoveLink(code);
  if (link === null) return { kind: "invalid" };
  return { kind: "ready", link };
}

export function moveLinkFromSearch(search: string): MoveLink | null {
  try {
    const raw = new URLSearchParams(search).get("play");
    if (raw === null) return null;
    return decodeMoveLink(raw);
  } catch {
    return null;
  }
}
