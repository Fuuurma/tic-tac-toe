"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChallengeLinkOffer } from "./challengeLinkOffer";
import type { ChallengeLink } from "@/lib/challengeLink";
import { applyMove, createInitialGameState, type GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { setLocale } from "@/i18n/language";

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

const vanishState = (): GameState =>
  createInitialGameState(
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
    0,
  );

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const X_TO_MOVE_STATE = play(vanishState(), [1, 0, 3, 2]);
const O_TO_MOVE_STATE = play(vanishState(), [1, 0, 3]);
const X_TO_MOVE_CODE = encodePuzzle(X_TO_MOVE_STATE)!;
const O_TO_MOVE_CODE = encodePuzzle(O_TO_MOVE_STATE)!;

const readyLink = (state: GameState, target?: number): ChallengeLink => ({
  kind: "ready",
  state,
  ...(target === undefined ? {} : { target }),
});

const { default: App } = await import("../../App");

describe("ChallengeLinkOffer", () => {
  afterEach(() => {
    cleanup();
    setLocale("en");
  });

  it("renders nothing when no puzzle param is present", () => {
    const { container } = render(
      <ChallengeLinkOffer link={{ kind: "absent" }} onPlay={vi.fn()} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("shows calm recovery copy and no Play action for an invalid code", () => {
    render(
      <ChallengeLinkOffer link={{ kind: "invalid" }} onPlay={vi.fn()} />,
    );
    expect(screen.getByText(/puzzle link isn't valid/i)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Play this puzzle" }),
    ).toBeNull();
  });

  it("names the offer a shared puzzle and starts the decoded state on Play", () => {
    const onPlay = vi.fn();
    render(
      <ChallengeLinkOffer
        link={readyLink(X_TO_MOVE_STATE)}
        onPlay={onPlay}
      />,
    );
    expect(screen.getByText("Shared puzzle")).toBeTruthy();
    expect(screen.queryByText(/daily/i)).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Play this puzzle" }),
    );
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPlay).toHaveBeenCalledWith(X_TO_MOVE_STATE);
  });

  it("shows the friend's target and passes it to onPlay", () => {
    const onPlay = vi.fn();
    render(
      <ChallengeLinkOffer
        link={readyLink(X_TO_MOVE_STATE, 4)}
        onPlay={onPlay}
      />,
    );
    expect(
      screen.getByText("Your friend won in 4 moves. Can you beat it?"),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Play this puzzle" }),
    );
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPlay).toHaveBeenCalledWith(X_TO_MOVE_STATE, 4);
  });

  it("follows the active locale for the offer and the invalid-code recovery", () => {
    setLocale("es");
    const { unmount } = render(
      <ChallengeLinkOffer
        link={readyLink(X_TO_MOVE_STATE)}
        onPlay={vi.fn()}
      />,
    );
    expect(screen.getByText("Puzle compartido")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Jugar este puzle" }),
    ).toBeTruthy();
    unmount();

    render(
      <ChallengeLinkOffer link={{ kind: "invalid" }} onPlay={vi.fn()} />,
    );
    expect(
      screen.getByText("Este enlace de puzle no es válido"),
    ).toBeTruthy();
    expect(screen.getByText(/funciona con normalidad/)).toBeTruthy();
  });
});

describe("challenge link in the app", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:test");
    window.localStorage.setItem(IDENTITY_STORAGE_KEYS.displayName, "Ada");
  });

  afterEach(cleanup);

  it("offers Play this puzzle for a valid ?puzzle= link", () => {
    window.history.replaceState({}, "", `/?puzzle=${X_TO_MOVE_CODE}`);
    render(<App />);
    expect(
      screen.getByRole("button", { name: "Play this puzzle" }),
    ).toBeTruthy();
    expect(screen.getByText("Shared puzzle")).toBeTruthy();
  });

  it("shows the beat target before playing when the link carries one", () => {
    window.history.replaceState({}, "", `/?puzzle=${X_TO_MOVE_CODE}&beat=4`);
    render(<App />);
    expect(
      screen.getByText("Your friend won in 4 moves. Can you beat it?"),
    ).toBeTruthy();
  });

  it("lands on the seeded board with the human on the side to move", async () => {
    window.history.replaceState({}, "", `/?puzzle=${X_TO_MOVE_CODE}`);
    render(<App />);

    fireEvent.click(
      screen.getByRole("button", { name: "Play this puzzle" }),
    );
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(
      screen.getByRole("button", {
        name: "Row 1 column 1, occupied by O",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Row 1 column 2, occupied by X",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Row 1 column 3, occupied by O",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Row 2 column 1, occupied by X",
      }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Row 2 column 2, empty" }),
    );
    expect(
      screen.getByRole("button", {
        name: "Row 2 column 2, occupied by X",
      }),
    ).toBeTruthy();
  });

  it("lets the human play O when the code says O to move", async () => {
    window.localStorage.setItem(
      "tic-tac-toe:preferences",
      JSON.stringify({ playerShape: "O", opponentShape: "X" }),
    );
    window.history.replaceState({}, "", `/?puzzle=${O_TO_MOVE_CODE}`);
    render(<App />);

    fireEvent.click(
      screen.getByRole("button", { name: "Play this puzzle" }),
    );
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(
      screen.getByRole("button", {
        name: "Row 1 column 1, occupied by O",
      }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Row 2 column 2, empty" }),
    );
    expect(
      screen.getByRole("button", {
        name: "Row 2 column 2, occupied by O",
      }),
    ).toBeTruthy();
  });

  it("keeps invite handling working next to a valid puzzle link", () => {
    window.history.replaceState(
      {},
      "",
      `/?room=roomcode123&puzzle=${X_TO_MOVE_CODE}`,
    );
    render(<App />);

    expect(
      screen.getByRole("button", { name: "Play this puzzle" }),
    ).toBeTruthy();
    expect(screen.getByDisplayValue("roomcode123")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Join Room" }),
    ).toBeTruthy();
  });

  it("shows recovery copy and the normal lobby for an invalid code", () => {
    window.history.replaceState({}, "", "/?puzzle=not-a-real-code");
    render(<App />);

    expect(screen.getByText(/puzzle link isn't valid/i)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Start Game" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Play this puzzle" }),
    ).toBeNull();
  });
});
