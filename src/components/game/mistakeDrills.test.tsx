"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { bestMoves } from "@/game/challenge";
import { Color, GameModes, GameVariants } from "@/game/constants";
import { applyMove, createInitialGameState, isGameActive } from "@/game/logic";
import { decodePuzzle, encodePuzzle } from "@/game/puzzleCode";
import { solve, type SolverTables } from "@/game/solver";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { MISTAKE_DRILLS_STORAGE_PREFIX } from "@/lib/mistakeDrills";
import { LobbyForm } from "@/components/lobby/lobbyForm";
import { MistakeDrills } from "./mistakeDrills";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const GUEST = "guest:drills-ui";
const DRILLS_KEY = `${MISTAKE_DRILLS_STORAGE_PREFIX}${GUEST}`;
const ADDED_AT = "2026-01-02T03:04:05.000Z";

const seedCode = (): string => {
  const start = startState();
  const first = applyMove(start, { from: null, to: 1 }, 0);
  if (!first) throw new Error("seed move 1 rejected");
  const second = applyMove(first, { from: null, to: 4 }, 0);
  if (!second) throw new Error("seed move 4 rejected");
  const code = encodePuzzle(second);
  if (!code) throw new Error("seed position did not encode");
  return code;
};

const startState = () =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant: GameVariants.VANISH,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.RED,
    opponentColor: Color.BLUE,
  });

const otherCode = (excluded: string): string => {
  const visited = new Set<string>();
  const walk = (state: ReturnType<typeof startState>): string | null => {
    const key = `${state.currentPlayer}:${state.moves.X.join(",")}/${state.moves.O.join(",")}`;
    if (visited.has(key)) return null;
    visited.add(key);
    const code = encodePuzzle(state);
    if (code && code !== excluded) return code;
    if (!isGameActive(state)) return null;
    for (let cell = 0; cell < 9; cell += 1) {
      const next = applyMove(state, { from: null, to: cell }, 0);
      if (!next) continue;
      const found = walk(next);
      if (found) return found;
    }
    return null;
  };
  const found = walk(startState());
  if (!found) throw new Error("no second drill position");
  return found;
};

let CODE = "";

beforeAll(() => {
  solve(GameVariants.VANISH);
  CODE = seedCode();
});

const storedDrills = (): unknown =>
  JSON.parse(window.localStorage.getItem(DRILLS_KEY) ?? "null");

const seedDrills = (codes: string[]): void => {
  window.localStorage.setItem(
    DRILLS_KEY,
    JSON.stringify(codes.map((code) => ({ code, addedAt: ADDED_AT }))),
  );
};

const cells = () =>
  within(screen.getByRole("group", { name: "Tic Tac Toe game board" })).getAllByRole(
    "button",
  );

const fastestCells = (): number[] => {
  const state = decodePuzzle(CODE);
  if (!state) throw new Error("seed code did not decode");
  return bestMoves(state)
    .filter((move) => move.from === null)
    .map((move) => move.to);
};

const wrongCell = (): number => {
  const state = decodePuzzle(CODE);
  if (!state) throw new Error("seed code did not decode");
  const fastest = fastestCells();
  const index = state.board.findIndex(
    (value, cell) => value === null && !fastest.includes(cell),
  );
  if (index < 0) throw new Error("seed position has no slower empty cell");
  return index;
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

afterEach(cleanup);

describe("MistakeDrills", () => {
  it("shows the drill board once the Worker finishes building tables", async () => {
    vi.resetModules();
    const instances: Array<{
      onmessage: ((event: { data: { variant: typeof GameVariants.VANISH; tables: SolverTables } }) => void) | null;
      onerror: ((event: unknown) => void) | null;
      posted: unknown[];
    }> = [];
    const original = (globalThis as { Worker?: unknown }).Worker;
    class MockWorker {
      onmessage: (typeof instances)[number]["onmessage"] = null;
      onerror: ((event: unknown) => void) | null = null;
      posted: unknown[] = [];
      constructor() {
        instances.push(this);
      }
      postMessage(message: unknown) {
        this.posted.push(message);
      }
    }
    vi.stubGlobal("Worker", MockWorker);
    try {
      const solver = await import("@/game/solver");
      const { MistakeDrills: FreshDrills } = await import("./mistakeDrills");
      seedDrills([CODE]);
      render(<FreshDrills open onClose={vi.fn()} />);
      expect(
        screen.getByText(
          "No saved missed wins yet. Thrown wins from your Vanish reviews show up here.",
        ),
      ).toBeTruthy();
      expect(
        screen.queryByRole("group", { name: "Tic Tac Toe game board" }),
      ).toBeNull();
      expect(instances[0]?.posted).toContainEqual([GameVariants.VANISH]);

      const { tables } = solver.buildTables(GameVariants.VANISH);
      act(() => {
        instances[0].onmessage?.({ data: { variant: GameVariants.VANISH, tables } });
      });

      expect(await screen.findByText("Drill 1 of 1")).toBeTruthy();
      expect(cells()).toHaveLength(9);
    } finally {
      if (original === undefined) {
        delete (globalThis as { Worker?: unknown }).Worker;
      } else {
        (globalThis as { Worker?: unknown }).Worker = original;
      }
      vi.resetModules();
    }
  }, 30_000);

  it("renders the saved position with its progress", () => {
    seedDrills([CODE]);
    render(<MistakeDrills open onClose={vi.fn()} />);

    expect(cells()).toHaveLength(9);
    expect(cells()[1].getAttribute("aria-label")).toContain("occupied by X");
    expect(cells()[4].getAttribute("aria-label")).toContain("occupied by O");
    expect(screen.getByText("Drill 1 of 1")).toBeTruthy();
    expect(screen.getByText("Practice missed wins")).toBeTruthy();
  });

  it("keeps a slower move unsolved and points at a faster win", () => {
    seedDrills([CODE]);
    render(<MistakeDrills open onClose={vi.fn()} />);

    fireEvent.click(cells()[wrongCell()]);

    expect(storedDrills()).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toContain(
      "Not the fastest win. Try the highlighted move.",
    );
    const hinted = fastestCells().filter(
      (index) =>
        cells()[index].getAttribute("aria-label")?.endsWith("suggested move") ??
        false,
    );
    expect(hinted.length).toBeGreaterThan(0);
  });

  it("clears a drill once the fastest win is found and reports the empty bank", () => {
    seedDrills([CODE]);
    const onChange = vi.fn();
    render(<MistakeDrills open onClose={vi.fn()} onChange={onChange} />);

    fireEvent.click(cells()[fastestCells()[0]]);

    expect(storedDrills()).toEqual([]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText("All saved missed wins solved. Well played.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "Solved! That was the fastest win.",
    );
  });

  it("advances to the next saved drill instead of ending the session", () => {
    seedDrills([CODE, otherCode(CODE)]);

    render(<MistakeDrills open onClose={vi.fn()} />);
    expect(screen.getByText("Drill 1 of 2")).toBeTruthy();
    fireEvent.click(cells()[fastestCells()[0]]);

    expect(storedDrills()).toHaveLength(1);
    expect(screen.getByText("Drill 2 of 2")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "Solved! That was the fastest win.",
    );
  });

  it("shows the empty state with a close action when nothing is saved", () => {
    const onClose = vi.fn();
    render(<MistakeDrills open onClose={onClose} />);

    expect(
      screen.getByText(
        "No saved missed wins yet. Thrown wins from your Vanish reviews show up here.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("LobbyForm mistake drill entry", () => {
  it("offers the drill bank from the vs Computer lobby and drops the row once it is empty", () => {
    seedDrills([CODE]);
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    const row = screen.getByRole("button", { name: "Practice missed wins (1)" });
    fireEvent.click(row);
    expect(screen.getByText("Drill 1 of 1")).toBeTruthy();
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(cells()[fastestCells()[0]]);
    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));

    expect(
      screen.queryByRole("button", { name: "Practice missed wins (1)" }),
    ).toBeNull();
  });

  it("hides the row when the bank is empty", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    expect(
      screen.queryByRole("button", { name: /Practice missed wins/ }),
    ).toBeNull();
  });
});
