"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  localIsoDate,
  type GameSetup,
  type GameVariant,
} from "@/game/constants";
import {
  applyMove,
  createInitialGameState,
  makeMove,
  type GameState,
} from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { encodeMoveLink } from "@/lib/moveLink";
import {
  saveLocalGameSnapshot,
  type LocalGameSnapshot,
} from "@/lib/localGameSnapshot";
import { loadPreferences, savePreferences } from "@/lib/preferences";
import { encodeReplayCode } from "@/lib/replayCode";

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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const { default: App } = await import("./App");

const GUEST_ID = "guest:variant-landing";

const OPENING_MOVES = [0, 4, 8, 2, 6].map((to) => ({ from: null, to }));

const vanishPuzzleState = (): GameState => {
  let state = createInitialGameState(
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
  );
  for (const cell of [1, 0, 3, 2]) {
    const next = applyMove(state, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    state = next;
  }
  return state;
};

const PUZZLE_CODE = encodePuzzle(vanishPuzzleState())!;
const PLAY_CODE = encodeMoveLink(GameVariants.VANISH, OPENING_MOVES);
const REPLAY_CODE = encodeReplayCode({
  variant: GameVariants.VANISH,
  moves: OPENING_MOVES,
});

const resumeSetup = (): GameSetup => ({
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
});

const resumeState = (): GameState => {
  const initial = createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      playerXName: "Ada",
      playerOName: "Bob",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
    },
  );
  const first = makeMove(initial, 0);
  const second = first === null ? null : makeMove(first, 4);
  if (second === null) throw new Error("fixture moves rejected");
  return second;
};

const seedResumeSnapshot = () => {
  const snapshot: LocalGameSnapshot = {
    version: 1,
    savedAtIso: localIsoDate(),
    setup: resumeSetup(),
    humanSymbol: PlayerSymbol.X,
    gameState: resumeState(),
  };
  saveLocalGameSnapshot(snapshot);
};

const returningGuest = (variant?: GameVariant) => {
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST_ID);
  if (variant !== undefined) savePreferences({ variant });
};

const lobbyOpen = (): boolean =>
  screen.queryByRole("heading", { name: /Tic Tac Toe Disappear/ }) !== null;

const summaryCount = (label: string): number =>
  screen.queryAllByText(`${label} · 10s`).length;

const settleLazySurfaces = () =>
  act(async () => {
    await vi.dynamicImportSettled();
  });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterEach(cleanup);

describe("variant landing links", () => {
  it("opens the lobby on the named variant for a returning guest and one tap starts it", async () => {
    returningGuest(GameVariants.VANISH);
    window.history.replaceState({}, "", "/?variant=MOVE");

    render(<App />);

    expect(lobbyOpen()).toBe(true);
    expect(summaryCount("Move")).toBeGreaterThan(0);
    expect(summaryCount("Vanish")).toBe(0);
    expect(loadPreferences().variant).toBe(GameVariants.MOVE);

    fireEvent.click(screen.getByRole("button", { name: "Game options" }));
    expect(
      screen.getByRole("radio", { name: "Move" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(
      screen.getByRole("radio", { name: "Slide" }).getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: "Play now" }));

    expect(await screen.findByTitle("Rules: Move")).toBeTruthy();
    expect(lobbyOpen()).toBe(false);
  });

  it("keeps onboarding first, then lands the lobby on the named variant", async () => {
    window.history.replaceState({}, "", "/?variant=SLIDE");

    render(<App />);

    expect(screen.getByRole("button", { name: "Get started" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "I know how to play" }));

    expect(lobbyOpen()).toBe(true);
    expect(summaryCount("Slide")).toBeGreaterThan(0);
    expect(loadPreferences().variant).toBe(GameVariants.SLIDE);

    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));

    expect(await screen.findByTitle("Rules: Slide")).toBeTruthy();
    expect(lobbyOpen()).toBe(false);
  });

  it("ignores empty, lower-case, unknown and absent variant values", () => {
    returningGuest(GameVariants.MOVE);

    for (const url of ["?variant=", "?variant=move", "?variant=chess", "/"]) {
      window.history.replaceState({}, "", url);
      const view = render(<App />);

      expect(lobbyOpen(), url).toBe(true);
      expect(summaryCount("Move"), url).toBeGreaterThan(0);
      expect(screen.queryByRole("alert"), url).toBeNull();
      expect(loadPreferences().variant, url).toBe(GameVariants.MOVE);

      view.unmount();
    }
  });

  it("resumes a saved round unchanged and leaves the saved variant alone", async () => {
    returningGuest(GameVariants.MOVE);
    seedResumeSnapshot();
    window.history.replaceState({}, "", "/?variant=SLIDE");

    render(<App />);
    await settleLazySurfaces();

    expect(lobbyOpen()).toBe(false);
    expect(await screen.findByTitle("Rules: Vanish")).toBeTruthy();
    expect(loadPreferences().variant).toBe(GameVariants.MOVE);
  });

  it("lets a room invite win over the variant param", () => {
    returningGuest(GameVariants.MOVE);
    window.history.replaceState({}, "", "/?variant=SLIDE&room=friday-game");

    render(<App />);

    expect(lobbyOpen()).toBe(true);
    expect(
      (screen.getByLabelText(/^Room code/) as HTMLInputElement).value,
    ).toBe("friday-game");
    expect(loadPreferences().variant).toBe(GameVariants.MOVE);
  });

  it("keeps a play link landing and its variant untouched", () => {
    returningGuest(GameVariants.MOVE);
    window.history.replaceState({}, "", `/?variant=SLIDE&play=${PLAY_CODE}`);

    render(<App />);

    expect(screen.getByText("Shared game")).toBeTruthy();
    expect(loadPreferences().variant).toBe(GameVariants.MOVE);
  });

  it("keeps a puzzle link landing and its variant untouched", () => {
    returningGuest(GameVariants.MOVE);
    window.history.replaceState({}, "", `/?variant=SLIDE&puzzle=${PUZZLE_CODE}`);

    render(<App />);

    expect(lobbyOpen()).toBe(true);
    expect(loadPreferences().variant).toBe(GameVariants.MOVE);
  });

  it("keeps a replay link landing and its variant untouched", async () => {
    returningGuest(GameVariants.MOVE);
    window.history.replaceState({}, "", `/?variant=SLIDE&replay=${REPLAY_CODE}`);

    render(<App />);
    await settleLazySurfaces();

    expect(
      await screen.findByRole("button", { name: "First step" }),
    ).toBeTruthy();
    expect(lobbyOpen()).toBe(false);
    expect(loadPreferences().variant).toBe(GameVariants.MOVE);
  });

  it("ignores the variant when a position link shares the URL", () => {
    returningGuest(GameVariants.MOVE);
    window.history.replaceState({}, "", "/?variant=SLIDE&position=abc");

    render(<App />);

    expect(lobbyOpen()).toBe(true);
    expect(summaryCount("Move")).toBeGreaterThan(0);
    expect(loadPreferences().variant).toBe(GameVariants.MOVE);
  });
});
