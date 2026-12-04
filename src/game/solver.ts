import { GameVariants, PlayerSymbol, WINNING_COMBINATIONS, type GameVariant } from "./constants";
import { GAME_RULES } from "./constants";
import type { GameState } from "./logic";

export type SolverOutcome = "win" | "loss" | "undecided";

export interface SolverEntry {
  outcome: SolverOutcome;
  plies: number;
}

export interface CanonicalState {
  sideToMove: number;
  xLedger: readonly number[];
  oLedger: readonly number[];
  terminal: boolean;
  successorKeys: number[];
}

export interface SolverTables {
  keys: Int32Array;
  outcome: Uint8Array;
  plies: Int32Array;
}

export interface Solution {
  variant: GameVariant;
  stateCount: number;
  states: CanonicalState[];
  entry(key: number): SolverEntry | undefined;
}

export interface BuiltTables {
  tables: SolverTables;
  stateCount: number;
  states: CanonicalState[];
}

const SLOT_SENTINEL = 15;
const INFINITE_PLIES = 1_000_000_000;
const OUTCOME_WIN = 1;
const OUTCOME_LOSS = 2;

const keyOf = (side: number, xl: readonly number[], ol: readonly number[], sort: boolean): number => {
  const xs = sort ? xl.slice().sort((a, b) => a - b) : xl;
  const os = sort ? ol.slice().sort((a, b) => a - b) : ol;
  const x0 = xs[0] ?? SLOT_SENTINEL;
  const x1 = xs[1] ?? SLOT_SENTINEL;
  const x2 = xs[2] ?? SLOT_SENTINEL;
  const o0 = os[0] ?? SLOT_SENTINEL;
  const o1 = os[1] ?? SLOT_SENTINEL;
  const o2 = os[2] ?? SLOT_SENTINEL;
  return (
    side |
    (x0 << 1) | (x1 << 5) | (x2 << 9) |
    (o0 << 13) | (o1 << 17) | (o2 << 21)
  );
};

const keyFromGameState = (state: GameState, sort: boolean): number => {
  const side =
    (state.currentPlayer === PlayerSymbol.X) !== (state.winner !== null) ? 0 : 1;
  return keyOf(side, state.moves[PlayerSymbol.X], state.moves[PlayerSymbol.O], sort);
};

const LINE_MASKS = WINNING_COMBINATIONS.map(
  ([a, b, c]) => (1 << a) | (1 << b) | (1 << c),
);

const maskHasLine = (mask: number): boolean => {
  for (const line of LINE_MASKS) {
    if ((mask & line) === line) return true;
  }
  return false;
};

const buildSolution = (variant: GameVariant): BuiltTables => {
  const sort = variant === GameVariants.MOVE;
  const ids = new Map<number, number>();
  const sideOf: number[] = [];
  const xLedger: number[][] = [];
  const oLedger: number[][] = [];
  const xMask: number[] = [];
  const oMask: number[] = [];
  const terminal: boolean[] = [];
  const successors: number[][] = [];

  const register = (
    side: number,
    xl: number[],
    ol: number[],
    xm: number,
    om: number,
    isTerminal: boolean,
  ): number => {
    const key = keyOf(side, xl, ol, sort);
    const existing = ids.get(key);
    if (existing !== undefined) return existing;
    const id = sideOf.length;
    ids.set(key, id);
    sideOf.push(side);
    xLedger.push(xl);
    oLedger.push(ol);
    xMask.push(xm);
    oMask.push(om);
    terminal.push(isTerminal);
    successors.push([]);
    return id;
  };

  register(0, [], [], 0, 0, false);

  for (let i = 0; i < sideOf.length; i += 1) {
    if (terminal[i]) continue;
    const side = sideOf[i];
    const ownL = side === 0 ? xLedger[i] : oLedger[i];
    const ownM = side === 0 ? xMask[i] : oMask[i];
    const oppM = side === 0 ? oMask[i] : xMask[i];
    const occupied = ownM | oppM;
    const empties: number[] = [];
    for (let cell = 0; cell < 9; cell += 1) {
      if ((occupied & (1 << cell)) === 0) empties.push(cell);
    }
    const isMove = variant === GameVariants.MOVE;
    const isSlide = variant === GameVariants.SLIDE;
    const full = ownL.length === 3;
    const shifting = full && (isMove || isSlide);
    const placing = !isMove || !full;
    const succ = successors[i];

    const place = (to: number) => {
      const xl = xLedger[i].slice();
      const ol = oLedger[i].slice();
      let xm = xMask[i];
      let om = oMask[i];
      const ledger = side === 0 ? xl : ol;
      if (!isMove && ledger.length === 3) {
        const oldest = ledger.shift()!;
        if (side === 0) xm &= ~(1 << oldest);
        else om &= ~(1 << oldest);
      }
      ledger.push(to);
      let moverMask;
      if (side === 0) {
        xm |= 1 << to;
        moverMask = xm;
      } else {
        om |= 1 << to;
        moverMask = om;
      }
      succ.push(register(1 - side, xl, ol, xm, om, maskHasLine(moverMask)));
    };

    if (placing) {
      for (const to of empties) place(to);
    }
    if (shifting) {
      for (const from of ownL) {
        for (const to of empties) {
          if (isSlide) {
            const rowF = Math.floor(from / 3);
            const colF = from % 3;
            const rowT = Math.floor(to / 3);
            const colT = to % 3;
            if (Math.abs(rowF - rowT) > 1 || Math.abs(colF - colT) > 1) continue;
          }
          const xl = xLedger[i].slice();
          const ol = oLedger[i].slice();
          let xm = xMask[i];
          let om = oMask[i];
          const ledger = side === 0 ? xl : ol;
          const at = ledger.indexOf(from);
          ledger.splice(at, 1);
          ledger.push(to);
          let moverMask;
          if (side === 0) {
            xm = (xm & ~(1 << from)) | (1 << to);
            moverMask = xm;
          } else {
            om = (om & ~(1 << from)) | (1 << to);
            moverMask = om;
          }
          succ.push(register(1 - side, xl, ol, xm, om, maskHasLine(moverMask)));
        }
      }
    }
  }

  const count = sideOf.length;
  const outcome = new Uint8Array(count);
  const plies = new Int32Array(count).fill(-1);
  const remaining = new Int32Array(count);
  const predecessors: number[][] = [];
  for (let i = 0; i < count; i += 1) predecessors.push([]);
  const queue: number[] = [];
  for (let i = 0; i < count; i += 1) {
    remaining[i] = successors[i].length;
    for (const child of successors[i]) predecessors[child].push(i);
    if (terminal[i]) {
      outcome[i] = OUTCOME_LOSS;
      plies[i] = 0;
      queue.push(i);
    }
  }

  for (let head = 0; head < queue.length; head += 1) {
    const s = queue[head];
    for (const p of predecessors[s]) {
      if (outcome[p] !== 0) continue;
      if (outcome[s] === OUTCOME_LOSS) {
        outcome[p] = OUTCOME_WIN;
        queue.push(p);
      } else {
        remaining[p] -= 1;
        if (remaining[p] === 0) {
          outcome[p] = OUTCOME_LOSS;
          queue.push(p);
        }
      }
    }
  }

  for (let i = 0; i < count; i += 1) {
    if (outcome[i] !== 0 && !terminal[i]) plies[i] = INFINITE_PLIES;
  }
  for (;;) {
    let changed = false;
    for (let i = 0; i < count; i += 1) {
      if (outcome[i] === OUTCOME_WIN) {
        let best = INFINITE_PLIES;
        for (const child of successors[i]) {
          if (outcome[child] === OUTCOME_LOSS && plies[child] + 1 < best) {
            best = plies[child] + 1;
          }
        }
        if (best < plies[i]) {
          plies[i] = best;
          changed = true;
        }
      } else if (outcome[i] === OUTCOME_LOSS && !terminal[i]) {
        let worst = 0;
        let finite = true;
        for (const child of successors[i]) {
          if (plies[child] === INFINITE_PLIES) {
            finite = false;
            break;
          }
          if (plies[child] + 1 > worst) worst = plies[child] + 1;
        }
        if (finite && worst < plies[i]) {
          plies[i] = worst;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const keyed: { key: number; id: number }[] = [];
  for (const [key, id] of ids) keyed.push({ key, id });
  keyed.sort((a, b) => a.key - b.key);
  const keys = new Int32Array(count);
  const outcomeTable = new Uint8Array(count);
  const pliesTable = new Int32Array(count);
  keyed.forEach(({ key, id }, slot) => {
    keys[slot] = key;
    outcomeTable[slot] = outcome[id];
    pliesTable[slot] = plies[id];
  });

  const states = sideOf.map((side, id) => ({
    sideToMove: side,
    xLedger: xLedger[id],
    oLedger: oLedger[id],
    terminal: terminal[id],
    successorKeys: successors[id].map((child) =>
      keyOf(sideOf[child], xLedger[child], oLedger[child], sort),
    ),
  }));

  return {
    tables: { keys, outcome: outcomeTable, plies: pliesTable },
    stateCount: count,
    states,
  };
};

const entryFromTables = (tables: SolverTables, key: number): SolverEntry | undefined => {
  const { keys, outcome, plies } = tables;
  let lo = 0;
  let hi = keys.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const probe = keys[mid];
    if (probe === key) {
      const code = outcome[mid];
      return {
        outcome: code === OUTCOME_WIN ? "win" : code === OUTCOME_LOSS ? "loss" : "undecided",
        plies: plies[mid],
      };
    }
    if (probe < key) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
};

const solutionFromTables = (variant: GameVariant, tables: SolverTables): Solution => ({
  variant,
  stateCount: tables.keys.length,
  states: [],
  entry: (key) => entryFromTables(tables, key),
});

const solutions = new Map<GameVariant, Solution>();

export const buildTables = (variant: GameVariant): BuiltTables => buildSolution(variant);

export const installSolution = (variant: GameVariant, tables: SolverTables): Solution => {
  const installed = solutionFromTables(variant, tables);
  solutions.set(variant, installed);
  return installed;
};

export const readySolution = (variant: GameVariant): Solution | null =>
  solutions.get(variant) ?? null;

export const solve = (variant: GameVariant): Solution => {
  const cached = solutions.get(variant);
  if (cached) return cached;
  const built = buildTables(variant);
  const installed = installSolution(variant, built.tables);
  return { ...installed, states: built.states };
};

export const isSupportedPosition = (state: GameState): boolean =>
  state.maxMoves === GAME_RULES.MAX_MOVES_PER_PLAYER &&
  state.board.length === GAME_RULES.BOARD_SIZE;

export const lookup = (state: GameState): SolverEntry | null => {
  if (!isSupportedPosition(state)) return null;
  const variant = state.variant ?? GameVariants.VANISH;
  const solution = readySolution(variant);
  if (!solution) return null;
  return solution.entry(
    keyFromGameState(state, variant === GameVariants.MOVE),
  ) ?? null;
};

export const canonicalKeyOf = (state: GameState): number =>
  keyFromGameState(state, (state.variant ?? GameVariants.VANISH) === GameVariants.MOVE);

export const lookupEntry = (
  variant: GameVariant,
  state: GameState,
): SolverEntry | null => {
  if (!isSupportedPosition(state)) return null;
  const solution = readySolution(variant);
  if (!solution) return null;
  return solution.entry(
    keyFromGameState(state, variant === GameVariants.MOVE),
  ) ?? null;
};
