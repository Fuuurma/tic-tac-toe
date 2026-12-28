import { type GameVariant } from "../game/constants";
import { isGameActive, type GameState, type Move } from "../game/logic";
import { decodeReplayCode, encodeReplayCode } from "./replayCode";
import { buildParamUrl, projectReplayStates } from "./replayLink";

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

export function encodeMoveLink(
  variant: GameVariant,
  moves: readonly Move[],
): string {
  return encodeReplayCode({ variant, moves: [...moves] });
}

export function buildPlayUrl(base: string, code: string): string {
  return buildParamUrl(base, "play", code);
}

export function replayLinkState(
  variant: GameVariant,
  moves: readonly Move[],
): GameState | null {
  const states = projectReplayStates(variant, moves);
  if (states === null) return null;
  return states[states.length - 1] ?? null;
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
