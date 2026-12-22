import { GameVariants, type GameVariant } from "@/game/constants";
import { getBrowserStorage } from "@/lib/storage";

export interface OpeningCellRecord {
  played: number;
  wins: number;
  lastPlayedAt: number;
}

export type OpeningMasteryStore = Record<
  GameVariant,
  Partial<Record<number, OpeningCellRecord>>
>;

export interface VariantMasterySummary {
  exploredCount: number;
  wonCount: number;
  totalCells: 9;
  symmetryCovered: { edge: boolean; corner: boolean; center: boolean };
}

export const OPENING_MASTERY_STORAGE_KEY = "tic-tac-toe:opening-mastery";

const VARIANTS: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];

const CORNER_CELLS: readonly number[] = [0, 2, 6, 8];
const EDGE_CELLS: readonly number[] = [1, 3, 5, 7];
const CENTER_CELL = 4;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isVariant = (value: unknown): value is GameVariant =>
  typeof value === "string" &&
  (VARIANTS as readonly string[]).includes(value);

const isCell = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 8;

const isValidCounter = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

const parseCellRecord = (value: unknown): OpeningCellRecord | null => {
  if (!isRecord(value)) return null;
  if (!isValidCounter(value.played)) return null;
  if (!isValidCounter(value.wins)) return null;
  if (!isValidCounter(value.lastPlayedAt)) return null;
  return {
    played: value.played,
    wins: value.wins,
    lastPlayedAt: value.lastPlayedAt,
  };
};

const readVariantCells = (
  value: unknown,
): Partial<Record<number, OpeningCellRecord>> => {
  const cells: Partial<Record<number, OpeningCellRecord>> = {};
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      if (!isCell(index)) return;
      const record = parseCellRecord(entry);
      if (record !== null) cells[index] = record;
    });
    return cells;
  }
  if (!isRecord(value)) return cells;
  for (const [key, entry] of Object.entries(value)) {
    const cell = Number(key);
    if (!isCell(cell) || String(cell) !== key) continue;
    const record = parseCellRecord(entry);
    if (record !== null) cells[cell] = record;
  }
  return cells;
};

const emptyStore = (): OpeningMasteryStore => ({
  [GameVariants.VANISH]: {},
  [GameVariants.MOVE]: {},
  [GameVariants.SLIDE]: {},
});

const parseStore = (raw: unknown): OpeningMasteryStore => {
  if (!isRecord(raw)) return emptyStore();
  return {
    [GameVariants.VANISH]: readVariantCells(raw[GameVariants.VANISH]),
    [GameVariants.MOVE]: readVariantCells(raw[GameVariants.MOVE]),
    [GameVariants.SLIDE]: readVariantCells(raw[GameVariants.SLIDE]),
  };
};

const cloneStore = (store: OpeningMasteryStore): OpeningMasteryStore => {
  const source: unknown = isRecord(store) ? store : {};
  return parseStore(source);
};

export const loadOpeningMastery = (
  storage: Storage | null = getBrowserStorage(),
): OpeningMasteryStore => {
  if (!storage) return emptyStore();
  try {
    const raw = storage.getItem(OPENING_MASTERY_STORAGE_KEY);
    if (raw === null) return emptyStore();
    return parseStore(JSON.parse(raw));
  } catch {
    return emptyStore();
  }
};

export const saveOpeningMastery = (
  store: OpeningMasteryStore,
  storage: Storage | null = getBrowserStorage(),
): void => {
  if (!storage) return;
  try {
    storage.setItem(
      OPENING_MASTERY_STORAGE_KEY,
      JSON.stringify(cloneStore(store)),
    );
  } catch {
    return;
  }
};

export const recordOpeningResult = (
  store: OpeningMasteryStore,
  variant: GameVariant,
  openingCell: number,
  won: boolean,
  now: number,
): OpeningMasteryStore => {
  if (!isVariant(variant) || !isCell(openingCell)) return store;
  const next = cloneStore(store);
  const existing = next[variant][openingCell] ?? {
    played: 0,
    wins: 0,
    lastPlayedAt: 0,
  };
  next[variant][openingCell] = {
    played: existing.played + 1,
    wins: existing.wins + (won ? 1 : 0),
    lastPlayedAt: isValidCounter(now) ? now : 0,
  };
  return next;
};

export const summarizeVariantMastery = (
  store: OpeningMasteryStore,
  variant: GameVariant,
): VariantMasterySummary => {
  const cells = isVariant(variant)
    ? readVariantCells(isRecord(store) ? store[variant] : undefined)
    : {};
  let exploredCount = 0;
  let wonCount = 0;
  for (const record of Object.values(cells)) {
    if (record !== undefined && record.played > 0) exploredCount += 1;
    if (record !== undefined && record.wins > 0) wonCount += 1;
  }
  const explored = (cell: number): boolean => {
    const record = cells[cell];
    return record !== undefined && record.played > 0;
  };
  return {
    exploredCount,
    wonCount,
    totalCells: 9,
    symmetryCovered: {
      edge: EDGE_CELLS.some(explored),
      corner: CORNER_CELLS.some(explored),
      center: explored(CENTER_CELL),
    },
  };
};
