import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  SymbolShape,
  localIsoDate,
  type AI_Difficulty as AiDifficulty,
  type GameMode,
  type GameVariant,
} from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { getBrowserStorage } from "@/lib/storage";
import { isBoundedDisplayName, isBoundedIdentifier } from "./peer.wire";
import { MAX_REPLAY_MOVES } from "./replayCode";
import { projectReplayStates } from "./replayLink";
import { finishedRoundReplay } from "./replayTranscript";

export interface ArchivedMatchAppearance {
  color: Color;
  shape: SymbolShape;
}

export interface ArchivedMatch {
  id: string;
  playedAt: string;
  variant: GameVariant;
  mode: GameMode;
  aiDifficulty?: AiDifficulty;
  players: { X: string; O: string };
  appearance?: Record<PlayerSymbol, ArchivedMatchAppearance>;
  winner: PlayerSymbol | null;
  forfeited?: boolean;
  moves: Move[];
}

export const MATCH_HISTORY_LIMIT = 40;
export const MATCH_HISTORY_STORAGE_KEY = "tic-tac-toe:match-history:v1";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(
  values: Record<string, T>,
  value: unknown,
): value is T =>
  typeof value === "string" &&
  (Object.values(values) as string[]).includes(value);

const isVariant = (value: unknown): value is GameVariant =>
  isOneOf(GameVariants, value);

const isMode = (value: unknown): value is GameMode => isOneOf(GameModes, value);

const isDifficulty = (value: unknown): value is AiDifficulty =>
  isOneOf(AI_Difficulty, value);

const isPlayerSymbol = (value: unknown): value is PlayerSymbol =>
  value === PlayerSymbol.X || value === PlayerSymbol.O;

const isColor = (value: unknown): value is Color => isOneOf(Color, value);

const isShape = (value: unknown): value is SymbolShape =>
  isOneOf(SymbolShape, value);

const isCell = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 8;

const ISO_TIMESTAMP_MAX_LENGTH = 24;

const isIsoTimestamp = (value: unknown): value is string => {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > ISO_TIMESTAMP_MAX_LENGTH
  ) {
    return false;
  }
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
};

const parseMoves = (value: unknown): Move[] | null => {
  if (!Array.isArray(value) || value.length > MAX_REPLAY_MOVES) return null;
  const moves: Move[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const { from, to } = entry;
    if (!isCell(to)) return null;
    if (from !== null && !isCell(from)) return null;
    if (from !== null && from === to) return null;
    moves.push({ from: from as number | null, to });
  }
  return moves;
};

const parseAppearanceLook = (value: unknown): ArchivedMatchAppearance | null => {
  if (!isRecord(value)) return null;
  if (!isColor(value.color) || !isShape(value.shape)) return null;
  return { color: value.color, shape: value.shape };
};

const parseAppearance = (
  value: unknown,
): ArchivedMatch["appearance"] | null => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  const x = parseAppearanceLook(value[PlayerSymbol.X]);
  const o = parseAppearanceLook(value[PlayerSymbol.O]);
  if (x === null || o === null) return null;
  return { [PlayerSymbol.X]: x, [PlayerSymbol.O]: o };
};

const parseMatch = (value: unknown): ArchivedMatch | null => {
  if (!isRecord(value)) return null;
  if (!isBoundedIdentifier(value.id)) return null;
  if (!isIsoTimestamp(value.playedAt)) return null;
  if (!isVariant(value.variant)) return null;
  if (!isMode(value.mode)) return null;
  if (value.aiDifficulty !== undefined && !isDifficulty(value.aiDifficulty)) {
    return null;
  }
  if (!isRecord(value.players)) return null;
  if (
    !isBoundedDisplayName(value.players[PlayerSymbol.X]) ||
    !isBoundedDisplayName(value.players[PlayerSymbol.O])
  ) {
    return null;
  }
  if (value.winner !== null && !isPlayerSymbol(value.winner)) return null;
  if (value.forfeited !== undefined && typeof value.forfeited !== "boolean") {
    return null;
  }
  const appearance = parseAppearance(value.appearance);
  if (appearance === null) return null;
  const moves = parseMoves(value.moves);
  if (moves === null) return null;
  return {
    id: value.id,
    playedAt: value.playedAt,
    variant: value.variant,
    mode: value.mode,
    ...(value.aiDifficulty !== undefined
      ? { aiDifficulty: value.aiDifficulty }
      : {}),
    players: {
      [PlayerSymbol.X]: value.players[PlayerSymbol.X] as string,
      [PlayerSymbol.O]: value.players[PlayerSymbol.O] as string,
    },
    ...(appearance !== undefined ? { appearance } : {}),
    winner: value.winner as PlayerSymbol | null,
    ...(value.forfeited !== undefined ? { forfeited: value.forfeited } : {}),
    moves,
  };
};

const generateId = (): string => {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  throw new Error("Secure random number generation is unavailable");
};

const cyrb53 = (input: string): number => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < input.length; index += 1) {
    const ch = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 16), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 16), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};

const buildEntry = (
  match: Omit<ArchivedMatch, "id" | "playedAt"> &
    Partial<Pick<ArchivedMatch, "id" | "playedAt">>,
): ArchivedMatch | null => {
  try {
    return parseMatch({
      ...match,
      id: match.id && match.id.length > 0 ? match.id : generateId(),
      playedAt:
        match.playedAt && match.playedAt.length > 0
          ? match.playedAt
          : new Date().toISOString(),
    });
  } catch {
    return null;
  }
};

const persistMatches = (
  matches: readonly ArchivedMatch[],
  storage: Storage | null,
): void => {
  if (!storage) return;
  try {
    storage.setItem(MATCH_HISTORY_STORAGE_KEY, JSON.stringify(matches));
    return;
  } catch {
    if (matches.length === 0) return;
  }
  let remaining = Math.floor(matches.length / 2);
  while (remaining > 0) {
    try {
      storage.setItem(
        MATCH_HISTORY_STORAGE_KEY,
        JSON.stringify(matches.slice(0, remaining)),
      );
      return;
    } catch {
      if (remaining === 1) return;
      remaining = Math.floor(remaining / 2);
    }
  }
};

export function loadMatchHistory(
  storage: Storage | null = getBrowserStorage(),
): ArchivedMatch[] {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(MATCH_HISTORY_STORAGE_KEY);
  } catch {
    return [];
  }
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const matches: ArchivedMatch[] = [];
  for (const entry of parsed) {
    const match = parseMatch(entry);
    if (match !== null) matches.push(match);
  }
  return matches.slice(0, MATCH_HISTORY_LIMIT);
}

export function saveMatch(
  match: Omit<ArchivedMatch, "id" | "playedAt"> &
    Partial<Pick<ArchivedMatch, "id" | "playedAt">>,
  storage: Storage | null = getBrowserStorage(),
): ArchivedMatch[] {
  const existing = loadMatchHistory(storage);
  const entry = buildEntry(match);
  if (entry === null) return existing;
  const prior = existing.find((candidate) => candidate.id === entry.id);
  const resolved =
    prior !== undefined && !(match.playedAt && match.playedAt.length > 0)
      ? { ...entry, playedAt: prior.playedAt }
      : entry;
  const matches = [
    resolved,
    ...existing.filter((candidate) => candidate.id !== entry.id),
  ].slice(0, MATCH_HISTORY_LIMIT);
  persistMatches(matches, storage);
  return matches;
}

export function deleteMatch(
  id: string,
  storage: Storage | null = getBrowserStorage(),
): ArchivedMatch[] {
  const matches = loadMatchHistory(storage).filter(
    (candidate) => candidate.id !== id,
  );
  persistMatches(matches, storage);
  return matches;
}

export function clearMatchHistory(
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(MATCH_HISTORY_STORAGE_KEY);
  } catch {
    return;
  }
}

export function filterMatches(
  matches: readonly ArchivedMatch[],
  filter: {
    variant?: GameVariant;
    mode?: GameMode;
    winner?: PlayerSymbol | null;
  },
): ArchivedMatch[] {
  return matches.filter((match) => {
    if (filter.variant !== undefined && match.variant !== filter.variant) {
      return false;
    }
    if (filter.mode !== undefined && match.mode !== filter.mode) return false;
    if (filter.winner !== undefined && match.winner !== filter.winner) {
      return false;
    }
    return true;
  });
}

export interface ArchivedMatchReplay {
  variant: GameVariant;
  moves: Move[];
  states: GameState[];
  gameState: GameState;
  transcriptDate: string;
}

export function replayForArchivedMatch(
  match: ArchivedMatch,
): ArchivedMatchReplay | null {
  const states = projectReplayStates(match.variant, match.moves);
  const final = states?.[states.length - 1];
  if (states === null || final === undefined) return null;
  const appearance = match.appearance;
  if (appearance !== undefined) {
    for (const state of states) {
      state.players = {
        [PlayerSymbol.X]: {
          ...state.players[PlayerSymbol.X],
          ...appearance[PlayerSymbol.X],
        },
        [PlayerSymbol.O]: {
          ...state.players[PlayerSymbol.O],
          ...appearance[PlayerSymbol.O],
        },
      };
    }
  }
  final.players[PlayerSymbol.X].username = match.players[PlayerSymbol.X];
  final.players[PlayerSymbol.O].username = match.players[PlayerSymbol.O];
  final.winner = match.winner;
  if (match.forfeited !== undefined) final.forfeited = match.forfeited;
  if (match.winner !== null || match.forfeited === true) {
    final.gameStatus = GameStatus.COMPLETED;
  }
  return {
    variant: match.variant,
    moves: [...match.moves],
    states,
    gameState: final,
    transcriptDate: localIsoDate(new Date(match.playedAt)),
  };
}

export function onlineArchiveEntryId(
  roomId: string,
  entry: Omit<ArchivedMatch, "id" | "playedAt">,
): string {
  const canonical = JSON.stringify([
    roomId,
    entry.variant,
    entry.mode,
    entry.winner,
    entry.forfeited ?? null,
    entry.players[PlayerSymbol.X],
    entry.players[PlayerSymbol.O],
    entry.moves.map((move) => [move.from, move.to]),
  ]);
  return `online:${cyrb53(canonical).toString(16)}`;
}

export function archiveEntryForFinishedRound(
  gameState: GameState,
  gameMode: GameMode,
  moves: readonly Move[],
): Omit<ArchivedMatch, "id" | "playedAt"> | null {
  const replay = finishedRoundReplay(gameState, gameMode, moves);
  if (replay === null) return null;
  return {
    variant: replay.variant,
    mode: gameMode,
    ...(gameMode === GameModes.VS_COMPUTER &&
    gameState.aiDifficulty !== undefined
      ? { aiDifficulty: gameState.aiDifficulty }
      : {}),
    players: {
      [PlayerSymbol.X]: gameState.players[PlayerSymbol.X].username,
      [PlayerSymbol.O]: gameState.players[PlayerSymbol.O].username,
    },
    appearance: {
      [PlayerSymbol.X]: {
        color: gameState.players[PlayerSymbol.X].color,
        shape: gameState.players[PlayerSymbol.X].shape,
      },
      [PlayerSymbol.O]: {
        color: gameState.players[PlayerSymbol.O].color,
        shape: gameState.players[PlayerSymbol.O].shape,
      },
    },
    winner: gameState.winner,
    ...(gameState.forfeited !== undefined
      ? { forfeited: gameState.forfeited }
      : {}),
    moves: [...replay.moves],
  };
}
