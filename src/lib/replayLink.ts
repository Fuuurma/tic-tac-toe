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
import { decodeReplayCode } from "./replayCode";

export type ReplayLink =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "ready"; variant: GameVariant; moves: Move[]; states: GameState[] };

export const NO_REPLAY_LINK: ReplayLink = { kind: "absent" };

export const linkSeedState = (variant: GameVariant): GameState =>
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

const isParam = (key: string) => (part: string): boolean =>
  new URLSearchParams(part).has(key);

export function buildParamUrl(base: string, key: string, value: string): string {
  const hashAt = base.indexOf("#");
  const beforeHash = hashAt === -1 ? base : base.slice(0, hashAt);
  const hash = hashAt === -1 ? "" : base.slice(hashAt);
  const qAt = beforeHash.indexOf("?");
  const query = qAt === -1 ? "" : beforeHash.slice(qAt + 1);
  const parts = query.split("&");
  const hasParam = qAt !== -1 && parts.some(isParam(key));
  if (!hasParam) {
    const joiner = beforeHash.includes("?")
      ? beforeHash.endsWith("?") || beforeHash.endsWith("&")
        ? ""
        : "&"
      : "?";
    return `${beforeHash}${joiner}${key}=${encodeURIComponent(value)}${hash}`;
  }
  const path = beforeHash.slice(0, qAt);
  const kept = parts.filter((part) => !isParam(key)(part)).join("&");
  const param = `${key}=${encodeURIComponent(value)}`;
  const nextQuery = kept === "" ? param : `${kept}&${param}`;
  return `${path}?${nextQuery}${hash}`;
}

export function buildReplayUrl(base: string, code: string): string {
  return buildParamUrl(base, "replay", code);
}

export function projectReplayStates(
  variant: GameVariant,
  moves: readonly Move[],
): GameState[] | null {
  try {
    let state = linkSeedState(variant);
    const states: GameState[] = [state];
    for (const move of moves) {
      if (!isGameActive(state)) return null;
      if (!legalMoves(state).some((legal) => isSameMove(legal, move))) {
        return null;
      }
      const next = applyMove(state, move, 0);
      if (next === null) return null;
      state = next;
      states.push(state);
    }
    return states;
  } catch {
    return null;
  }
}

export function readReplayLink(search: string): ReplayLink {
  const raw = new URLSearchParams(search).get("replay");
  if (raw === null) return NO_REPLAY_LINK;
  const code = raw.trim();
  if (code.length === 0) return { kind: "invalid" };
  try {
    const decoded = decodeReplayCode(code);
    if (decoded === null) return { kind: "invalid" };
    const states = projectReplayStates(decoded.variant, decoded.moves);
    if (states === null) return { kind: "invalid" };
    return { kind: "ready", variant: decoded.variant, moves: decoded.moves, states };
  } catch {
    return { kind: "invalid" };
  }
}
