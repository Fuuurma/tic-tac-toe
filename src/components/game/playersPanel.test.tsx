// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { PlayersPanel } from "./playersPanel";
import { freshGameState, type GameState } from "@/game/logic";
import { Color, GameModes, GameStatus, GameVariants, PlayerSymbol, PlayerTypes, AI_Difficulty } from "@/game/constants";
import { useLocalGame, type LocalGameInput } from "@/hooks/useLocalGame";

// The orbs animate on canvas, which jsdom does not implement. They only
// mount mid-game (isCurrent) and are unrelated to the rematch CTA wiring
// under test here.
vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

// useLayoutEffect measures the panel; jsdom has no ResizeObserver.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

// jsdom does not implement the native <dialog> modal methods that Sheet calls.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const terminalState = (): GameState => {
  const state = freshGameState();
  state.gameMode = GameModes.ONLINE;
  state.gameStatus = GameStatus.COMPLETED;
  state.winner = PlayerSymbol.X;
  state.moveCount = 5;
  state.players[PlayerSymbol.X].username = "Host";
  state.players[PlayerSymbol.O].username = "Guest";
  return state;
};

const activeOnlineState = (): GameState => {
  const state = freshGameState();
  state.gameMode = GameModes.ONLINE;
  state.gameStatus = GameStatus.ACTIVE;
  state.moveCount = 1;
  state.players[PlayerSymbol.X].username = "Host";
  state.players[PlayerSymbol.O].username = "Guest";
  return state;
};

describe("PlayersPanel in-play HUD economy", () => {
  const renderPanel = (state: GameState, message = "") =>
    render(
      <PlayersPanel
        gameState={state}
        gameMode={GameModes.ONLINE}
        message={message}
        onExit={vi.fn()}
        onNewGame={vi.fn()}
        onOpenSettings={vi.fn()}
        onEditIdentity={vi.fn()}
      />,
    );
  const bar = () => screen.getByRole("toolbar", { name: "Game actions" });

  it("keeps short action words visible while playing, with accurate accessible names", () => {
    renderPanel(activeOnlineState());

    expect(within(bar()).getByText("Settings")).toBeTruthy();
    expect(within(bar()).getByText("Edit")).toBeTruthy();
    expect(within(bar()).getByText("Restart")).toBeTruthy();
    expect(within(bar()).getByText("Leave")).toBeTruthy();
    expect(within(bar()).queryByText("Play again")).toBeNull();
    expect(
      within(bar()).getByRole("button", { name: "Settings" }),
    ).toBeTruthy();
    expect(
      within(bar()).getByRole("button", { name: "Start a new game" }),
    ).toBeTruthy();
    expect(
      within(bar()).getByRole("button", { name: "Leave game" }),
    ).toBeTruthy();
  });

  it("backs an active timerless game with the glass card the timer ring otherwise provides", () => {
    const state = activeOnlineState();
    state.turnDurationMs = null;
    const { container } = renderPanel(state);

    expect(container.firstElementChild?.className).not.toContain("glass");
    expect(container.querySelector('div.glass[aria-hidden="true"]')).toBeTruthy();
  });

  it("drops the card glass only while the timer ring renders in its place", () => {
    const { container } = renderPanel(activeOnlineState());

    expect(container.firstElementChild?.className).not.toContain("glass");
  });

  it("uses darker light-theme timer tones in both normal and urgent states", () => {
    const state = activeOnlineState();
    state.turnTimeRemaining = 9_000;
    renderPanel(state);

    const normal = screen.getByRole("timer", { name: "Time remaining: 9 seconds" });
    expect(normal.className).toContain("text-emerald-700");
    expect(normal.className).toContain("dark:text-emerald-400");

    cleanup();
    state.turnTimeRemaining = 3_000;
    renderPanel(state);
    const urgent = screen.getByRole("timer", { name: "Time remaining: 3 seconds" });
    expect(urgent.className).toContain("text-red-700");
    expect(urgent.className).toContain("dark:text-red-400");
  });

  it("switches the restart label to Play again when the game ends", () => {
    renderPanel(terminalState());

    expect(within(bar()).getByText("Settings")).toBeTruthy();
    expect(within(bar()).getByText("Play again")).toBeTruthy();
  });

  it("keeps the turn line screen-reader-only unless a message shows", () => {
    renderPanel(activeOnlineState());

    const turn = screen.getByText("Host's turn");
    expect(turn.className).toMatch(/max-sm:sr-only/);

    cleanup();
    renderPanel(activeOnlineState(), "Waiting for opponent to accept rematch");
    const notice = screen.getByText("Waiting for opponent to accept rematch");
    expect(notice.className).not.toMatch(/sr-only/);
  });

  it("keeps the Move relocate instruction visible on phones", () => {
    const state = activeOnlineState();
    state.variant = GameVariants.MOVE;
    state.gameMode = GameModes.VS_FRIEND;
    state.players[PlayerSymbol.X].type = PlayerTypes.HUMAN;
    state.players[PlayerSymbol.O].type = PlayerTypes.HUMAN;
    state.currentPlayer = PlayerSymbol.X;
    state.moves[PlayerSymbol.X] = [0, 1, 8];
    state.board[0] = PlayerSymbol.X;
    state.board[1] = PlayerSymbol.X;
    state.board[8] = PlayerSymbol.X;
    state.moveCount = 7;
    render(
      <PlayersPanel
        gameState={state}
        gameMode={GameModes.VS_FRIEND}
        message=""
        moveSelection="picking"
        onExit={vi.fn()}
        onNewGame={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    const instruction = screen.getByText("Pick one of your marks to move");
    expect(instruction.className).not.toMatch(/sr-only/);
  });
});

describe("PlayersPanel terminal rematch CTA", () => {
  it("renders a labeled Rematch button that fires onRequestRematch (host)", () => {
    const onRequestRematch = vi.fn();
    render(
      <PlayersPanel
        gameState={terminalState()}
        message=""
        onExit={vi.fn()}
        onRequestRematch={onRequestRematch}
      />,
    );

    const cta = screen.getByRole("button", { name: "Rematch" });
    fireEvent.click(cta);
    expect(onRequestRematch).toHaveBeenCalledOnce();
  });

  it("swaps the Rematch CTA for Cancel rematch while a request is pending", () => {
    const onCancelRematch = vi.fn();
    render(
      <PlayersPanel
        gameState={terminalState()}
        message="Waiting for opponent to accept rematch"
        onExit={vi.fn()}
        onCancelRematch={onCancelRematch}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Rematch" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel rematch" }));
    expect(onCancelRematch).toHaveBeenCalledOnce();
  });

  it("keeps the guest accept/decline prompt on the incoming request", () => {
    const onAcceptRematch = vi.fn();
    const onDeclineRematch = vi.fn();
    render(
      <PlayersPanel
        gameState={terminalState()}
        message="Host wants a rematch."
        onExit={vi.fn()}
        onAcceptRematch={onAcceptRematch}
        onDeclineRematch={onDeclineRematch}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Accept rematch" }));
    expect(onAcceptRematch).toHaveBeenCalledOnce();
    expect(onDeclineRematch).not.toHaveBeenCalled();
  });

  it("renders no rematch CTA when no rematch handler is provided (local play)", () => {
    render(
      <PlayersPanel
        gameState={terminalState()}
        message=""
        onExit={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("button", { name: /rematch/i }),
    ).toBeNull();
  });

  it("shows no end-game actions while the game is active", () => {
    const active = terminalState();
    active.gameStatus = GameStatus.ACTIVE;
    active.winner = null;
    render(
      <PlayersPanel
        gameState={active}
        message=""
        onExit={vi.fn()}
        onRequestRematch={vi.fn()}
        onAcceptRematch={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("button", { name: /rematch/i }),
    ).toBeNull();
  });
});

describe("PlayersPanel confirmation lifecycle", () => {
  it("unpauses and discards an exit confirmation when the online game ends", () => {
    vi.useFakeTimers();
    const onPauseChange = vi.fn();
    const onExit = vi.fn();
    const { rerender } = render(
      <PlayersPanel
        gameState={activeOnlineState()}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={onExit}
        onPauseChange={onPauseChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Leave game" }));
    const dialog = screen
      .getByText("Your opponent will be notified.")
      .closest("dialog") as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(onPauseChange).toHaveBeenLastCalledWith(true);

    rerender(
      <PlayersPanel
        gameState={terminalState()}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={onExit}
        onPauseChange={onPauseChange}
      />,
    );
    // The confirmation remains in the top layer while its desktop exit
    // animation plays, then closes after the animation fallback.
    expect(dialog.open).toBe(true);
    act(() => vi.advanceTimersByTime(400));
    expect(dialog.open).toBe(false);
    expect(onPauseChange).toHaveBeenLastCalledWith(false);

    const freshGame = activeOnlineState();
    freshGame.moveCount = 0;
    rerender(
      <PlayersPanel
        gameState={freshGame}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={onExit}
        onPauseChange={onPauseChange}
      />,
    );
    rerender(
      <PlayersPanel
        gameState={activeOnlineState()}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={onExit}
        onPauseChange={onPauseChange}
      />,
    );

    expect(dialog.open).toBe(false);
    expect(onExit).not.toHaveBeenCalled();
  });

  it("releases an exit-confirmation pause when the panel unmounts", () => {
    const onPauseChange = vi.fn();
    const { unmount } = render(
      <PlayersPanel
        gameState={activeOnlineState()}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={vi.fn()}
        onPauseChange={onPauseChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Leave game" }));
    expect(onPauseChange).toHaveBeenLastCalledWith(true);

    unmount();

    expect(onPauseChange).toHaveBeenLastCalledWith(false);
  });

  it("holds the exit-confirmation pause when the parent passes a new callback identity", () => {
    const onPauseChange = vi.fn();
    const { rerender } = render(
      <PlayersPanel
        gameState={activeOnlineState()}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={vi.fn()}
        onPauseChange={onPauseChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Leave game" }));
    expect(onPauseChange).toHaveBeenLastCalledWith(true);

    // A parent that passes a fresh inline callback each render (App.tsx does)
    // must not release the pause the confirmation is holding.
    rerender(
      <PlayersPanel
        gameState={activeOnlineState()}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={vi.fn()}
        onPauseChange={vi.fn()}
      />,
    );

    expect(onPauseChange).toHaveBeenCalledTimes(1);
  });
});

describe("PlayersPanel room-code chip", () => {
  it("copies the room code to the clipboard on click", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const state = terminalState();
    state.gameStatus = GameStatus.ACTIVE;
    state.winner = null;
    render(
      <PlayersPanel
        gameState={state}
        message=""
        roomCode="AB3XK9"
        onExit={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Room code AB3XK9, click to copy" }),
    );

    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("AB3XK9"));

    // F785 — the copy result reaches assistive technology: a polite status
    // announces the success (the button's accessible name never changes, so
    // the icon swap alone was silent).
    expect(
      await screen.findByText("Room code copied to clipboard"),
    ).toBeTruthy();
  });

  it("announces the copy to assistive technology (F785)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const state = terminalState();
    state.gameStatus = GameStatus.ACTIVE;
    state.winner = null;
    render(
      <PlayersPanel
        gameState={state}
        message=""
        roomCode="AB3XK9"
        onExit={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Room code AB3XK9, click to copy" }),
    );

    // The page carries another role="status" (the game state line); query
    // by the announcement text and pin its live-role instead.
    const announcement = await screen.findByText("Room code copied to clipboard");
    expect(announcement.getAttribute("role")).toBe("status");
    expect(announcement.getAttribute("aria-live")).toBe("polite");
  });
});

describe("PlayersPanel AI difficulty label", () => {
  const vsComputerState = (): GameState => {
    const state = freshGameState();
    state.gameMode = GameModes.VS_COMPUTER;
    state.gameStatus = GameStatus.ACTIVE;
    state.players[PlayerSymbol.O].type = PlayerTypes.COMPUTER;
    state.players[PlayerSymbol.O].username = "CPU";
    return state;
  };

  it("labels the computer card with the tier passed by App (F578: the creation tier)", () => {
    render(
      <PlayersPanel
        gameState={vsComputerState()}
        aiDifficulty={AI_Difficulty.HARD}
        message=""
        onExit={vi.fn()}
      />,
    );

    expect(screen.queryByText("(Hard)")).not.toBeNull();
  });

  it("labels no card without a difficulty (friend games pass undefined)", () => {
    render(<PlayersPanel gameState={vsComputerState()} message="" onExit={vi.fn()} />);

    expect(screen.queryByText("(Hard)")).toBeNull();
  });

  it("keeps the mode title as the sole h1 and the tier off the name's clamp", () => {
    const state = vsComputerState();
    state.currentPlayer = PlayerSymbol.O;
    render(
      <PlayersPanel
        gameState={state}
        gameMode={GameModes.VS_COMPUTER}
        aiDifficulty={AI_Difficulty.HARD}
        message=""
        onExit={vi.fn()}
      />,
    );

    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe("vs Computer");

    const tier = screen.getByText("(Hard)");
    expect(tier.closest('[class*="line-clamp"]')).toBeNull();
    expect(tier.closest('[class*="truncate"]')).toBeNull();
    const name = screen.getByText("CPU");
    expect(name.contains(tier)).toBe(false);
    expect(tier.parentElement).toBe(name.parentElement);
  });
});

describe("PlayersPanel room-code chip — clipboard refusal (B4)", () => {
  // The room-code chip swallowed a rejected writeText with an empty catch, so
  // the reader pressed copy and got no confirmation and no failure. The other
  // two copy affordances on this screen both report; this one now does too.
  it("tells the reader when the clipboard refused", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const state = terminalState();
    state.gameStatus = GameStatus.ACTIVE;
    state.winner = null;
    render(
      <PlayersPanel
        gameState={state}
        message=""
        roomCode="AB3XK9"
        onExit={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Room code AB3XK9, click to copy" }),
    );

    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("AB3XK9"));
    expect(
      await screen.findByText("Copy was unavailable. Select the code manually."),
    ).toBeTruthy();
    // And the success announcement must not appear for a failed copy.
    expect(screen.queryByText("Room code copied to clipboard")).toBeNull();
  });
});

describe("PlayersPanel win state", () => {
  // The board and the winner's card carry the result in that player's own
  // colour, with a crown for the meaning; the sentence is announced rather
  // than printed, because it repeated what the two visuals already said and
  // did it in a green that belonged to no one.
  const wonState = (): GameState => {
    const state = freshGameState();
    state.gameMode = GameModes.VS_COMPUTER;
    state.gameStatus = GameStatus.COMPLETED;
    state.winner = PlayerSymbol.X;
    state.players[PlayerSymbol.X].username = "Ada";
    state.players[PlayerSymbol.X].color = Color.PURPLE;
    state.players[PlayerSymbol.O].color = Color.GREEN;
    return state;
  };

  it("crowns the winner and names them in their own card", () => {
    render(
      <PlayersPanel gameState={wonState()} message="" onExit={vi.fn()} />,
    );

    const card = screen.getByRole("group", { name: /Ada.*winner/ });
    expect(card.className).toContain("var(--player-color)");
    expect(card.className).not.toContain("emerald");
    // The crown is what says "won"; colour alone is never the status.
    expect(card.querySelector("svg.animate-crown-pop")).toBeTruthy();
  });

  it("tints Play again with the winner's colour, never a fixed green", () => {
    render(
      <PlayersPanel
        gameState={wonState()}
        message=""
        onExit={vi.fn()}
        onNewGame={vi.fn()}
      />,
    );

    const again = screen.getByRole("button", { name: "Play again" });
    const style = again.getAttribute("style") ?? "";
    // Purple is Ada's colour; the old hardcoded emerald (16 185 129) must be gone.
    expect(style).toContain("128 71 225");
    expect(style).not.toContain("16 185 129");
  });

  it("announces the winning sentence without printing it", () => {
    render(
      <PlayersPanel gameState={wonState()} message="" onExit={vi.fn()} />,
    );

    // Present for assistive technology...
    const status = screen.getByText("Ada wins!");
    expect(status.getAttribute("role")).toBe("status");
    // ...and rendered off-screen, because the board and the crown already say it.
    expect(status.className).toContain("sr-only");
  });
});

describe("PlayersPanel local countdown", () => {
  const timerName = (seconds: number) => `Time remaining: ${seconds} seconds`;

  const localInput = (
    overrides: Partial<LocalGameInput> = {},
  ): LocalGameInput => ({
    gameMode: GameModes.VS_FRIEND,
    playerName: "Ada",
    opponentName: "Bob",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    ...overrides,
  });

  function mountLocalPanel(input: LocalGameInput) {
    const api: { current: ReturnType<typeof useLocalGame> | null } = {
      current: null,
    };
    function Harness() {
      const game = useLocalGame(input);
      api.current = game;
      return (
        <PlayersPanel
          gameState={game.gameState}
          gameMode={input.gameMode}
          message={game.gameState.turnNotice ?? ""}
          onExit={vi.fn()}
          onNewGame={game.handleReset}
          paused={game.paused}
        />
      );
    }
    render(<Harness />);
    return api;
  }

  const stepSecond = () => {
    act(() => {
      vi.advanceTimersByTime(1000);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    vi.spyOn(Math, "random").mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("counts the local turn down one second at a time on a stable game state", () => {
    const api = mountLocalPanel(localInput());
    const mounted = api.current!.gameState;

    expect(screen.getByRole("timer", { name: timerName(10) })).toBeTruthy();
    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(9) })).toBeTruthy();
    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(8) })).toBeTruthy();
    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(7) })).toBeTruthy();

    expect(api.current!.gameState).toBe(mounted);
  });

  it("freezes the countdown while paused and resumes where it left off", () => {
    const api = mountLocalPanel(localInput());
    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(9) })).toBeTruthy();

    act(() => api.current!.setPaused(true));
    stepSecond();
    stepSecond();
    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(9) })).toBeTruthy();

    act(() => api.current!.setPaused(false));
    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(8) })).toBeTruthy();
  });

  it("restores the full countdown when the turn changes", () => {
    const api = mountLocalPanel(localInput());
    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(9) })).toBeTruthy();

    act(() => api.current!.handleCellClick(0));
    expect(screen.getByRole("timer", { name: timerName(10) })).toBeTruthy();

    stepSecond();
    expect(screen.getByRole("timer", { name: timerName(9) })).toBeTruthy();
  });

  it("renders no countdown for an untimed round", () => {
    mountLocalPanel(localInput({ turnDurationMs: null }));

    expect(screen.queryByRole("timer")).toBeNull();
  });

  it("keeps following prop-driven values for online games", () => {
    const online = activeOnlineState();
    online.turnTimeRemaining = 9_000;
    const { rerender } = render(
      <PlayersPanel
        gameState={online}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={vi.fn()}
      />,
    );
    expect(screen.getByRole("timer", { name: timerName(9) })).toBeTruthy();

    rerender(
      <PlayersPanel
        gameState={{ ...online, turnTimeRemaining: 8_000 }}
        gameMode={GameModes.ONLINE}
        message=""
        onExit={vi.fn()}
      />,
    );
    expect(screen.getByRole("timer", { name: timerName(8) })).toBeTruthy();
  });
});

describe("PlayersPanel record chip", () => {
  it("separates the record stats with layout spacing, not middot characters", () => {
    const state = terminalState();
    state.gameStatus = GameStatus.ACTIVE;
    state.winner = null;
    render(
      <PlayersPanel
        gameState={state}
        gameMode={GameModes.VS_FRIEND}
        stats={{
          totalGames: 10,
          wins: 6,
          losses: 4,
          currentWinStreak: 3,
          bestWinStreak: 5,
          breakdown: {},
        }}
        message=""
        onExit={vi.fn()}
      />,
    );

    const chip = screen.getByText("6 wins").closest('[role="status"]');
    expect(chip?.textContent).not.toContain("·");
    expect(chip?.textContent).toContain("4 losses");
    expect(chip?.textContent).toContain("Best 5");
    expect(chip?.getAttribute("aria-label")).toBe("Record: 6 wins, 4 losses");
  });
});
