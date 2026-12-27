"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  localIsoDate,
  type GameSetup,
} from "@/game/constants";
import { createInitialGameState, makeMove, type GameState } from "@/game/logic";
import {
  LOCAL_GAME_SNAPSHOT_STORAGE_KEY,
  saveLocalGameSnapshot,
  type LocalGameSnapshot,
} from "@/lib/localGameSnapshot";

vi.mock("@/components/backgroundPattern", () => ({ BackgroundPattern: () => null }));

vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({
    count: null,
    refresh: vi.fn(),
    serverDown: false,
    online: true,
  }),
}));

vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const { default: App } = await import("./App");

const GUEST_ID = "guest:resume-test";

const setupFixture = (overrides: Partial<GameSetup> = {}): GameSetup => ({
  displayName: "Ada",
  color: Color.BLUE,
  opponentColor: Color.RED,
  playerShape: SymbolShape.X,
  opponentShape: SymbolShape.O,
  gameMode: GameModes.VS_FRIEND,
  variant: GameVariants.VANISH,
  aiDifficulty: AI_Difficulty.EASY,
  opponentName: "Bob",
  opponentType: PlayerTypes.HUMAN,
  onlineRoomId: "",
  onlineAction: "create",
  ...overrides,
});

const played = (state: GameState, index: number): GameState => {
  const next = makeMove(state, index);
  if (!next) throw new Error("fixture move rejected");
  return next;
};

const freshState = (): GameState =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    playerXName: "Ada",
    playerOName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });

const midRoundState = (): GameState => played(played(freshState(), 0), 4);

const nearWinState = (): GameState =>
  played(played(played(played(freshState(), 0), 3), 1), 4);

const snapshotFixture = (
  overrides: Partial<LocalGameSnapshot> = {},
): LocalGameSnapshot => ({
  version: 1,
  savedAtIso: localIsoDate(),
  setup: setupFixture(),
  humanSymbol: PlayerSymbol.X,
  gameState: midRoundState(),
  ...overrides,
});

const seed = (snapshot: LocalGameSnapshot = snapshotFixture()) =>
  saveLocalGameSnapshot(snapshot);

const seedRaw = (value: unknown) =>
  window.sessionStorage.setItem(
    LOCAL_GAME_SNAPSHOT_STORAGE_KEY,
    typeof value === "string" ? value : JSON.stringify(value),
  );

const lobbyIsOpen = (): boolean =>
  screen.queryByRole("heading", { name: /Tic Tac Toe Disappear/ }) !== null;

const settleLazySurfaces = () =>
  act(async () => {
    await vi.dynamicImportSettled();
  });

const statsKey = `tic-tac-toe:stats:${GUEST_ID}`;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST_ID);
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("reloading into a local round", () => {
  it("reopens the saved board and both identities in the game view", async () => {
    seed();

    render(<App />);
    await settleLazySurfaces();

    expect(lobbyIsOpen()).toBe(false);
    expect(screen.getByRole("button", { name: "Exit game" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /empty/ })).toHaveLength(7);
    expect(
      screen.getByRole("button", { name: /Row 1 column 1, occupied by X/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Row 2 column 2, occupied by O/ }),
    ).toBeTruthy();
    expect(screen.getAllByText("Ada").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bob").length).toBeGreaterThan(0);
  });

  it("stays on the lobby when nothing was saved", () => {
    render(<App />);
    expect(lobbyIsOpen()).toBe(true);
  });

  it("stays on the lobby for a malformed snapshot and clears it", () => {
    seedRaw("{not json");

    render(<App />);

    expect(lobbyIsOpen()).toBe(true);
    expect(window.sessionStorage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("stays on the lobby when the saved round already finished", () => {
    seed(
      snapshotFixture({
        gameState: {
          ...midRoundState(),
          gameStatus: GameStatus.COMPLETED,
          winner: PlayerSymbol.X,
        },
      }),
    );

    render(<App />);

    expect(lobbyIsOpen()).toBe(true);
    expect(window.sessionStorage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("stays on the lobby when yesterday's daily puzzle is stored", () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    seed(
      snapshotFixture({
        savedAtIso: localIsoDate(yesterday),
        setup: setupFixture({ dailyPuzzle: true, challenge: true }),
      }),
    );

    render(<App />);

    expect(lobbyIsOpen()).toBe(true);
  });

  it("clears the snapshot when the player exits the restored round", async () => {
    seed();
    render(<App />);
    await settleLazySurfaces();

    fireEvent.click(screen.getByRole("button", { name: "Exit game" }));
    fireEvent.click(screen.getByRole("button", { name: "Exit" }));

    expect(lobbyIsOpen()).toBe(true);
    expect(window.sessionStorage.getItem(LOCAL_GAME_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("keeps the restored round going: the finishing move records one result", async () => {
    seed(snapshotFixture({ gameState: nearWinState() }));
    render(<App />);
    await settleLazySurfaces();

    expect(window.localStorage.getItem(statsKey)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Row 1 column 3, empty/ }));

    const stats = JSON.parse(window.localStorage.getItem(statsKey) ?? "null") as {
      totalGames: number;
      wins: number;
    } | null;
    expect(stats?.totalGames).toBe(1);
    expect(stats?.wins).toBe(1);
  });
});
