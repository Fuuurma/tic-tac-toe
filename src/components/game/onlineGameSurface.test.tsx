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
import { OnlineGameSurface } from "./onlineGameSurface";
import { projectReplayStates } from "@/lib/replayLink";
import { freshGameState, type GameState } from "@/game/logic";
import {
  COLOR_RGB,
  Color,
  GameModes,
  GameVariants,
  GameStatus,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import { loadMatchHistory } from "@/lib/matchHistory";
import type { PeerRoomState } from "@/hooks/usePeerRoom";
import { setLocale } from "@/i18n/language";

// The surface's transport lives in usePeerRoom — that hook is the seam
// boundary, so tests mock it and drive the exact renderable state a real
// connected session produces (a guest at a terminal board, etc.).
const mocks = vi.hoisted(() => ({
  usePeerRoom: vi.fn(),
  recordWin: vi.fn(),
  recordLoss: vi.fn(),
  playerCount: null as { players: number; waiting: number } | null,
}));

vi.mock("@/hooks/usePeerRoom", () => ({
  usePeerRoom: mocks.usePeerRoom,
}));
vi.mock("@/hooks/useGameStats", () => ({
  useGameStats: () => ({
    recordWin: mocks.recordWin,
    recordLoss: mocks.recordLoss,
  }),
}));
// The orbs animate on canvas, which jsdom does not implement.
vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

// The searching state polls the live queue; keep it inert so these render
// tests do not depend on the network.
vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({ count: mocks.playerCount, refresh: () => {} }),
}));

vi.mock("@/components/lobby/playerSettingsSheet", () => ({
  SettingsSheet: () => null,
}));
vi.mock("@/components/lobby/preferencesSheet", () => ({
  PreferencesSheet: () => null,
}));
vi.mock("@/components/game/helpDrawer", () => ({
  HelpDrawer: () => null,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

// PlayersPanel measures itself in useLayoutEffect; jsdom has no
// ResizeObserver.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  mocks.playerCount = null;
  cleanup();
  setLocale("en");
});

function terminalOnlineGame(): GameState {
  return {
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.COMPLETED,
    winner: PlayerSymbol.X,
    moveCount: 5,
  };
}

function makePeer(
  role: "host" | "guest",
  stateOverrides: Partial<PeerRoomState> = {},
) {
  return {
    state: {
      role,
      status: "connected",
      queue: "none",
      roomId: "ROOM42",
      hostSymbol: PlayerSymbol.X,
      guestSymbol: PlayerSymbol.O,
      message: "",
      rematchIncoming: false,
      rematchOutgoing: false,
      leftBySelf: false,
      gameState: terminalOnlineGame(),
      ...stateOverrides,
    } as PeerRoomState,
    startAsHost: vi.fn(),
    startQuickMatch: vi.fn(),
    joinAsGuest: vi.fn(),
    sendMove: vi.fn(),
    requestRematch: vi.fn(),
    declineRematch: vi.fn(),
    cancelRematch: vi.fn(),
    retryReconnect: vi.fn(),
    leave: vi.fn(),
    closeTransport: vi.fn(),
    updatePendingSettings: vi.fn(),
    setPaused: vi.fn(),
    paused: false,
  };
}

const config = {
  displayName: "Player",
  color: Color.BLUE,
  playerShape: SymbolShape.X,
  gameMode: GameModes.ONLINE,
  onlineRoomId: "ROOM42",
  onlineAction: "join" as const,
};

describe("OnlineGameSurface phone layout", () => {
  it("restores the phone container and 48px recovery-action classes", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { status: "error", message: "Room unavailable" }),
    );
    const { container } = render(
      <OnlineGameSurface
        config={{ ...config, onlineAction: "quick" }}
        onExit={vi.fn()}
      />,
    );

    const root = container.firstElementChild;
    expect(root?.className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        "max-sm:h-full",
        "max-sm:max-w-none",
        "max-sm:justify-center",
      ]),
    );

    const banner = screen.getByRole("alert");
    expect(banner.parentElement?.className.split(/\s+/)).toContain(
      "max-sm:order-4",
    );
    for (const name of ["Try again", "Back to setup"]) {
      expect(
        screen.getByRole("button", { name }).className.split(/\s+/),
      ).toContain("max-sm:h-12");
    }
  });
});

describe("OnlineGameSurface player-color scope", () => {
  // The status banners, queue strip and warm-up handoff read
  // var(--player-color), but nothing in this surface scoped it — a
  // non-blue player saw the :root blue default on every accent. The
  // surface root now carries the configured player's colour; deeper
  // consumers still set their own.
  it("scopes --player-color to the configured player colour", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { status: "waiting", roomId: "FRIEND-1" }),
    );
    const { container } = render(
      <OnlineGameSurface
        config={{ ...config, color: Color.RED, onlineAction: "create" }}
        onExit={vi.fn()}
      />,
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.style.getPropertyValue("--player-color")).toBe(
      COLOR_RGB[Color.RED],
    );
  });
});

describe("OnlineGameSurface terminal rematch affordances", () => {
  it("offers both copy actions only after confirmed history reproduces the terminal board", () => {
    const roundMoves = [0, 3, 1, 4, 2].map((to) => ({ from: null, to }));
    const final = projectReplayStates(GameVariants.VANISH, roundMoves)!.at(-1)!;
    const peer = makePeer("guest", { gameState: { ...final, gameMode: GameModes.ONLINE }, roundMoves: [] });
    mocks.usePeerRoom.mockReturnValue(peer);
    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Copy replay link" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy transcript" })).toBeNull();
    peer.state = { ...peer.state, roundMoves };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    screen.getByRole("button", { name: "Copy replay link" });
    screen.getByRole("button", { name: "Copy transcript" });
  });

  it("offers Play again to a guest too — either side may ask", () => {
    mocks.usePeerRoom.mockReturnValue(makePeer("guest"));
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    screen.getByRole("button", { name: "Play again" });
    expect(
      screen.queryByRole("button", { name: "Start a new game" }),
    ).toBeNull();
  });

  it("renders the icon Play again button for the host", () => {
    mocks.usePeerRoom.mockReturnValue(makePeer("host"));
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    screen.getByRole("button", { name: "Play again" });
  });

  it("shows the labeled prompt to either side when a request is pending", () => {
    for (const role of ["host", "guest"] as const) {
      const view = render(
        <OnlineGameSurface config={config} onExit={vi.fn()} />,
      );
      mocks.usePeerRoom.mockReturnValue(
        makePeer(role, { rematchIncoming: true }),
      );
      view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

      screen.getByRole("button", { name: "Accept rematch" });
      // Answering a prompt and asking for one at the same time would
      // leave both sides waiting, so the ask button steps aside.
      expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
      view.unmount();
    }
  });

  it("lets a guest decline, and lets the asker cancel", () => {
    const incoming = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );
    mocks.usePeerRoom.mockReturnValue(
      makePeer("guest", { rematchIncoming: true }),
    );
    incoming.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    screen.getByRole("button", { name: "Decline rematch" });
    incoming.unmount();

    mocks.usePeerRoom.mockReturnValue(
      makePeer("guest", { rematchOutgoing: true }),
    );
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    screen.getByRole("button", { name: "Cancel rematch" });
  });
});

describe("OnlineGameSurface match archiving", () => {
  it("archives the finished online round once, then a rematch again", () => {
    const roundMoves = [0, 3, 1, 4, 2].map((to) => ({ from: null, to }));
    const final = projectReplayStates(GameVariants.VANISH, roundMoves)!.at(-1)!;
    const terminal = { ...final, gameMode: GameModes.ONLINE };
    const rematchMoves = [0, 8, 3, 5, 6].map((to) => ({ from: null, to }));
    const rematchFinal = projectReplayStates(GameVariants.VANISH, rematchMoves)!.at(-1)!;
    const rematchTerminal = { ...rematchFinal, gameMode: GameModes.ONLINE };
    const peer = makePeer("guest", { gameState: terminal, roundMoves });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );
    expect(loadMatchHistory()).toMatchObject([
      { mode: GameModes.ONLINE, winner: PlayerSymbol.X, moves: roundMoves },
    ]);

    peer.state = { ...peer.state, gameState: { ...terminal } };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(loadMatchHistory()).toHaveLength(1);

    peer.state = {
      ...peer.state,
      gameState: {
        ...freshGameState(),
        gameMode: GameModes.ONLINE,
        gameStatus: GameStatus.ACTIVE,
        winner: null,
        moveCount: 0,
      },
      roundMoves: [],
    };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    peer.state = {
      ...peer.state,
      gameState: { ...rematchTerminal },
      roundMoves: rematchMoves,
    };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    const history = loadMatchHistory();
    expect(history).toHaveLength(2);
    expect(new Set(history.map((match) => match.id)).size).toBe(2);
  });
});

describe("OnlineGameSurface result recording", () => {
  // The result dedupe keyed on moveCount, which is host-controlled —
  // a host resending the same terminal frame with a different accepted
  // moveCount inflated the guest's local tally. The latch must hold one
  // result per terminal episode and re-arm only on a genuinely live frame.
  const liveGame = (): GameState => ({
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.ACTIVE,
  });

  it("repeated terminal frames with different accepted moveCounts record one result", () => {
    mocks.recordLoss.mockClear();
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );
    expect(mocks.recordLoss).toHaveBeenCalledTimes(1);

    for (const moveCount of [6, 3, 9]) {
      peer.state = {
        ...peer.state,
        gameState: { ...peer.state.gameState, moveCount },
      };
      rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    }
    expect(mocks.recordLoss).toHaveBeenCalledTimes(1);
  });

  it("a reconnect replay of the terminal result adds nothing, then a new round counts once", () => {
    mocks.recordLoss.mockClear();
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );
    // Identical frame replayed (state_snapshot resync) — still one result.
    peer.state = { ...peer.state, gameState: { ...peer.state.gameState } };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(mocks.recordLoss).toHaveBeenCalledTimes(1);

    // Rematch lands a fresh ACTIVE round, then a new terminal — counts again.
    peer.state = { ...peer.state, gameState: liveGame() };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    peer.state = { ...peer.state, gameState: terminalOnlineGame() };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(mocks.recordLoss).toHaveBeenCalledTimes(2);
  });
});

describe("OnlineGameSurface room-code disclosure", () => {
  // A room code is a join credential for a specific invited person. Quick Match is
  // paired by the service, so its internal room id is never shown.
  it("shows no room code while a quick match is searching", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { status: "creating", queue: "searching", roomId: "QM-7731" }),
    );
    render(
      <OnlineGameSurface config={{ ...config, onlineAction: "quick" }} onExit={vi.fn()} />,
    );

    expect(screen.queryByText("QM-7731")).toBeNull();
    expect(screen.queryByText("Room ready")).toBeNull();
    expect(screen.queryByRole("button", { name: /Copy code/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Copy invite link/ })).toBeNull();
    screen.getByText("Finding an opponent…");
  });

  it("keeps the room code out of the HUD for a quick-match game", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { status: "connected", roomId: "QM-7731" }),
    );
    render(
      <OnlineGameSurface config={{ ...config, onlineAction: "quick" }} onExit={vi.fn()} />,
    );

    expect(screen.queryByText("QM-7731")).toBeNull();
    expect(screen.queryByLabelText(/Room code/)).toBeNull();
  });

  it("still shares the code for a room the user deliberately created", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { status: "waiting", roomId: "FRIDAY-9" }),
    );
    render(
      <OnlineGameSurface config={{ ...config, onlineAction: "create" }} onExit={vi.fn()} />,
    );

    screen.getByText("Room ready");
    screen.getByText("FRIDAY-9");
    screen.getByRole("button", { name: /Copy code/ });
    expect(screen.queryByText("Finding an opponent…")).toBeNull();
  });
});

describe("OnlineGameSurface quick-match queue copy", () => {
  const searching = (count: { players: number; waiting: number } | null) => {
    mocks.playerCount = count;
    // The real search holds `creating`; only a PAIRED host sits in `waiting`.
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { status: "creating", queue: "searching", roomId: "QM-9001" }),
    );
    render(
      <OnlineGameSurface config={{ ...config, onlineAction: "quick" }} onExit={vi.fn()} />,
    );
  };

  // The health read counts YOU, because you are in the queue while you read
  // it. Reporting the raw total gave "0 players online" to a player who was
  // online and searching, which is both self-contradictory and reads like a
  // dead lobby.
  it("never claims nobody is online while the player is searching", () => {
    searching({ players: 1, waiting: 1 });
    expect(screen.queryByText(/0 players online/)).toBeNull();
    screen.getByText(/You're first in the queue/);
  });

  it("counts the other players who can actually be paired", () => {
    searching({ players: 5, waiting: 3 });
    screen.getByText(/2 other players are looking/);
  });

  it("handles a single other player in the queue", () => {
    searching({ players: 2, waiting: 2 });
    screen.getByText(/1 other player is looking/);
  });

  it("says nothing about the queue until the first read lands", () => {
    searching(null);
    screen.getByText("Checking the queue.");
  });
});

describe("OnlineGameSurface play while you wait", () => {
  const searchingPeer = (overrides: Partial<PeerRoomState> = {}) =>
    makePeer("host", {
      status: "creating",
      queue: "searching",
      roomId: "QM-5150",
      gameState: freshGameState(),
      ...overrides,
    });
  const quickConfig = { ...config, onlineAction: "quick" as const };

  const startWarmup = (peer = searchingPeer(), onExit = vi.fn()) => {
    mocks.usePeerRoom.mockReturnValue(peer);
    const view = render(<OnlineGameSurface config={quickConfig} onExit={onExit} />);
    // The mount effect starts the search once; count only what happens next.
    peer.startQuickMatch.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Play the computer while you wait" }));
    return { ...view, peer, onExit };
  };
  // Moves the SAME hook instance to a new state. The real hook's actions are
  // referentially stable; swapping in fresh mocks would re-fire the surface's
  // connection effect, which no real transition does.
  const moveTo = (
    view: ReturnType<typeof startWarmup>,
    state: Partial<PeerRoomState>,
  ) => {
    mocks.usePeerRoom.mockReturnValue({ ...view.peer, state: { ...view.peer.state, ...state } });
    view.rerender(<OnlineGameSurface config={quickConfig} onExit={view.onExit} />);
  };

  it("offers the computer to a quick-match searcher, with the queue kept", () => {
    mocks.usePeerRoom.mockReturnValue(searchingPeer());
    render(<OnlineGameSurface config={quickConfig} onExit={vi.fn()} />);

    screen.getByRole("button", { name: "Play the computer while you wait" });
    screen.getByText("Your place in line is kept while you play.");
    const levels = within(screen.getByRole("radiogroup", { name: "Computer difficulty" }));
    expect(levels.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Easy",
      "Normal",
      "Hard",
      "Master",
      "Rival",
    ]);
    expect(levels.getByRole("radio", { name: "Normal" }).getAttribute("aria-checked")).toBe("true");
  });

  it("speaks the player's language, difficulty names included", () => {
    setLocale("es");
    mocks.usePeerRoom.mockReturnValue(searchingPeer());
    render(<OnlineGameSurface config={quickConfig} onExit={vi.fn()} />);

    screen.getByRole("button", { name: "Juega contra el ordenador mientras esperas" });
    const levels = within(screen.getByRole("radiogroup", { name: "Dificultad del ordenador" }));
    expect(levels.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Fácil",
      "Normal",
      "Difícil",
      "Maestro",
      "Rival",
    ]);
  });

  it("never offers it to someone joining a room", () => {
    mocks.usePeerRoom.mockReturnValue(makePeer("guest", { status: "connecting", roomId: "ABC" }));
    render(<OnlineGameSurface config={{ ...config, onlineAction: "join" }} onExit={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Play the computer while you wait" })).toBeNull();
  });

  it("starts a game against the computer without leaving the queue", () => {
    const { peer } = startWarmup();

    // A playable board, the HUD says who the opponent is, and the search is
    // still live as a one-line strip rather than a card that owns the screen.
    screen.getByRole("button", { name: /Row 1 column 1/ });
    screen.getByText("vs Computer");
    screen.getByText("Searching for an opponent");
    screen.getByRole("button", { name: "Leave queue" });
    expect(screen.queryByRole("button", { name: "Play the computer while you wait" })).toBeNull();
    expect(peer.leave).not.toHaveBeenCalled();
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
  });

  it("keeps the room code out of the warm-up too", () => {
    startWarmup();
    expect(screen.queryByText("QM-5150")).toBeNull();
    expect(screen.queryByLabelText(/Room code/)).toBeNull();
  });

  it("leaves the queue and the screen from the strip", () => {
    const { peer, onExit } = startWarmup();
    fireEvent.click(screen.getByRole("button", { name: "Leave queue" }));
    expect(peer.leave).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("ending the computer game returns to the search card, still queued", () => {
    const { peer, onExit } = startWarmup();
    fireEvent.click(screen.getByRole("button", { name: "Exit game" }));

    screen.getByRole("button", { name: "Play the computer while you wait" });
    expect(screen.queryByRole("button", { name: "Leave queue" })).toBeNull();
    expect(peer.leave).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
  });

  it("tells a mid-game player the opponent was found and freezes their board", () => {
    const view = startWarmup();
    moveTo(view, { status: "creating", queue: "matched" });

    screen.getByText("Opponent found");
    screen.getByText("Starting your match…");
    // The overlay is the guard against a stray tap landing on the next board.
    const cell = screen.getByRole("button", { name: /Row 1 column 1/ });
    expect((cell as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Searching for an opponent")).toBeNull();
  });

  it("hands over to the online board once the match connects", () => {
    const view = startWarmup();
    moveTo(view, { status: "creating", queue: "matched" });
    moveTo(view, {
      status: "connected",
      queue: "matched",
      gameState: {
        ...freshGameState(),
        gameMode: GameModes.ONLINE,
        gameStatus: GameStatus.ACTIVE,
      },
    });

    expect(screen.queryByText("Opponent found")).toBeNull();
    expect(screen.queryByText("Leave queue")).toBeNull();
    expect(screen.queryByText("vs Computer")).toBeNull();
    screen.getByText("Online");
  });

  it("keeps the computer game when the search ends, and offers another search", () => {
    const view = startWarmup();
    moveTo(view, {
      status: "error",
      queue: "none",
      message: "Your search expired before an opponent was found. Start a new search to try again.",
    });

    screen.getByRole("button", { name: /Row 1 column 1/ });
    screen.getByText(/search expired/);
    // The queue is over, so the way out is "Back to setup", not "Leave queue".
    screen.getByRole("button", { name: "Back to setup" });
    expect(screen.queryByRole("button", { name: "Leave queue" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Search again" }));
    expect(view.peer.startQuickMatch).toHaveBeenCalledTimes(1);

    // The new search is a new queue stage on the same hook; the game never left.
    moveTo(view, { status: "creating", queue: "searching" });
    screen.getByRole("button", { name: "Leave queue" });
    screen.getByRole("button", { name: /Row 1 column 1/ });
  });

  it("says an opponent was found even when no game is being played", () => {
    mocks.usePeerRoom.mockReturnValue(searchingPeer({ status: "creating", queue: "matched" }));
    render(<OnlineGameSurface config={quickConfig} onExit={vi.fn()} />);

    screen.getByText("Opponent found");
    expect(screen.queryByRole("button", { name: "Play the computer while you wait" })).toBeNull();
    expect(screen.queryByText("QM-5150")).toBeNull();
  });

  it("shows how many others are looking, in the strip, while playing", () => {
    mocks.playerCount = { players: 5, waiting: 3 };
    startWarmup();
    screen.getByText("2 other players looking");
  });
});

describe("OnlineGameSurface play while you wait (created room)", () => {
  const openRoom = (overrides: Partial<PeerRoomState> = {}) =>
    makePeer("host", {
      status: "waiting",
      roomId: "FRIDAY-9",
      gameState: freshGameState(),
      ...overrides,
    });
  const createConfig = { ...config, onlineAction: "create" as const };
  const play = "Play the computer while you wait";

  const startWarmup = (peer = openRoom(), onExit = vi.fn()) => {
    mocks.usePeerRoom.mockReturnValue(peer);
    const view = render(<OnlineGameSurface config={createConfig} onExit={onExit} />);
    fireEvent.click(screen.getByRole("button", { name: play }));
    return { ...view, peer, onExit };
  };
  const moveTo = (view: ReturnType<typeof startWarmup>, state: Partial<PeerRoomState>) => {
    mocks.usePeerRoom.mockReturnValue({ ...view.peer, state: { ...view.peer.state, ...state } });
    view.rerender(<OnlineGameSurface config={createConfig} onExit={view.onExit} />);
  };
  const stubClipboard = () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    return writeText;
  };

  it("offers the computer to a host whose room is open, code still in reach", () => {
    mocks.usePeerRoom.mockReturnValue(openRoom());
    render(<OnlineGameSurface config={createConfig} onExit={vi.fn()} />);

    screen.getByText("FRIDAY-9");
    screen.getByRole("button", { name: /Copy code/ });
    screen.getByRole("button", { name: play });
    screen.getByText("Your room stays open while you play.");
    const levels = within(screen.getByRole("radiogroup", { name: "Computer difficulty" }));
    expect(levels.getAllByRole("radio")).toHaveLength(5);
  });

  it("does not offer it while the room is still being built", () => {
    mocks.usePeerRoom.mockReturnValue(openRoom({ status: "creating" }));
    render(<OnlineGameSurface config={createConfig} onExit={vi.fn()} />);
    expect(screen.queryByRole("button", { name: play })).toBeNull();
  });

  it("speaks the player's language", () => {
    setLocale("es");
    mocks.usePeerRoom.mockReturnValue(openRoom());
    render(<OnlineGameSurface config={createConfig} onExit={vi.fn()} />);
    screen.getByRole("button", { name: "Juega contra el ordenador mientras esperas" });
    screen.getByText("Tu sala sigue abierta mientras juegas.");
  });

  it("starts a game without closing the room", () => {
    const { peer } = startWarmup();

    screen.getByRole("button", { name: /Row 1 column 1/ });
    screen.getByText("vs Computer");
    screen.getByText("Waiting for an opponent");
    expect(screen.queryByRole("button", { name: play })).toBeNull();
    expect(peer.leave).not.toHaveBeenCalled();
    // The room is a quiet strip now, not a card that owns the screen.
    expect(screen.queryByText("Room ready")).toBeNull();
  });

  it("keeps the invitation one tap away while playing", async () => {
    const writeText = stubClipboard();
    startWarmup();

    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await act(async () => {});

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/?room=FRIDAY-9`);
    screen.getByText("Copied");
  });

  it("prefers the phone's share sheet when there is one", () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    try {
      startWarmup();
      expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Share" }));
      expect(share).toHaveBeenCalledWith(
        expect.objectContaining({ url: `${window.location.origin}/?room=FRIDAY-9` }),
      );
    } finally {
      Reflect.deleteProperty(navigator, "share");
    }
  });

  it("offers Copy link when the share sheet fails", async () => {
    const share = vi.fn().mockRejectedValue(
      new DOMException("Share denied", "NotAllowedError"),
    );
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const writeText = stubClipboard();
    try {
      startWarmup();

      fireEvent.click(screen.getByRole("button", { name: "Share" }));
      await act(async () => {});
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      await act(async () => {});

      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/?room=FRIDAY-9`);
      screen.getByText("Copied");

      screen.getByText("Waiting for an opponent");
      screen.getByRole("button", { name: "Close room" });
      const cell = screen.getByRole("button", { name: /Row 1 column 1/ });
      expect(cell.getAttribute("aria-label")).not.toMatch(/paused/i);
    } finally {
      Reflect.deleteProperty(navigator, "share");
    }
  });

  it("keeps Share when the player dismisses the share sheet", async () => {
    const share = vi.fn().mockRejectedValue(
      new DOMException("Share dismissed", "AbortError"),
    );
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const writeText = stubClipboard();
    try {
      startWarmup();
      fireEvent.click(screen.getByRole("button", { name: "Share" }));
      await act(async () => {});

      expect(share).toHaveBeenCalledTimes(1);
      screen.getByRole("button", { name: "Share" });
      expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
      expect(writeText).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, "share");
    }
  });

  it("says so when the link cannot be copied", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    startWarmup();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await act(async () => {});
    screen.getByText("Couldn't copy the link.");
  });

  it("closes the room and the screen from the strip", () => {
    const { peer, onExit } = startWarmup();
    fireEvent.click(screen.getByRole("button", { name: "Close room" }));
    expect(peer.leave).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("ending the computer game brings the room card back, still open", () => {
    const { peer, onExit } = startWarmup();
    fireEvent.click(screen.getByRole("button", { name: "Exit game" }));

    screen.getByText("FRIDAY-9");
    screen.getByRole("button", { name: play });
    expect(peer.leave).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
  });

  it("freezes the board the moment an opponent is seated", () => {
    const view = startWarmup();
    moveTo(view, { status: "connecting", message: "Opponent connecting…" });

    screen.getByText("Opponent joined");
    screen.getByText("Starting your match…");
    const cell = screen.getByRole("button", { name: /Row 1 column 1/ });
    expect((cell as HTMLButtonElement).disabled).toBe(true);
    expect(cell.getAttribute("aria-label")).toMatch(/paused/i);
    expect(screen.queryByText("Waiting for an opponent")).toBeNull();
    // The room's own "connecting" banner would be a second voice for the same fact.
    expect(screen.queryByText("Opponent connecting…")).toBeNull();
  });

  it("hands over to the online board once the game starts", () => {
    const view = startWarmup();
    moveTo(view, { status: "connecting" });
    moveTo(view, {
      status: "connected",
      gameState: { ...freshGameState(), gameMode: GameModes.ONLINE, gameStatus: GameStatus.ACTIVE },
    });

    expect(screen.queryByText("Opponent joined")).toBeNull();
    expect(screen.queryByText("vs Computer")).toBeNull();
    expect(screen.queryByRole("button", { name: "Close room" })).toBeNull();
    screen.getByText("Online");
  });

  it("returns to the open room when the opponent drops before the game starts", () => {
    const view = startWarmup();
    moveTo(view, { status: "connecting" });
    moveTo(view, { status: "waiting" });

    expect(screen.queryByText("Opponent joined")).toBeNull();
    screen.getByText("Waiting for an opponent");
    // Not frozen any more. (Whether the cell is tappable also depends on whose
    // turn the random draw gave the game, so read the reason, not `disabled`.)
    const cell = screen.getByRole("button", { name: /Row 1 column 1/ });
    expect(cell.getAttribute("aria-label")).not.toMatch(/paused/i);
  });

  it("keeps the computer game through a connection blip", () => {
    const view = startWarmup();
    moveTo(view, { status: "reconnecting", message: "Reconnecting…" });

    screen.getByText("vs Computer");
    screen.getByText("Waiting for an opponent");
    // No empty online board sneaks in beside the game being played.
    expect(screen.queryByText("Online")).toBeNull();
  });

  it("keeps the computer game when the room closes, and says why once", () => {
    const view = startWarmup();
    moveTo(view, { status: "disconnected", message: "Your opponent left the room." });

    screen.getByRole("button", { name: /Row 1 column 1/ });
    expect(screen.getAllByText("Your opponent left the room.")).toHaveLength(1);
    screen.getByRole("button", { name: "Back to setup" });
    // There is no queue to rejoin: a closed room is a new room, made from setup.
    expect(screen.queryByRole("button", { name: "Search again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close room" })).toBeNull();
  });

  it("keeps the computer game when the room fails to open, with a way out", () => {
    const onExit = vi.fn();
    const view = startWarmup(openRoom(), onExit);
    moveTo(view, { status: "error", message: "Room connect failed: offline" });

    screen.getByRole("button", { name: /Row 1 column 1/ });
    expect(screen.getAllByText("Room connect failed: offline")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Back to setup" }));
    expect(onExit).toHaveBeenCalled();
  });
});

describe("OnlineGameSurface private room before the first round", () => {
  const preGame = (): GameState => ({
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
  });
  const startedGame = (): GameState => ({
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.ACTIVE,
  });
  const createConfig = { ...config, onlineAction: "create" as const };

  const expectNoGameArea = () => {
    expect(screen.queryByRole("button", { name: /Row 1 column 1/ })).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "Game actions" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mute reactions" })).toBeNull();
  };

  it("keeps a created room's reconnect on screen, with Retry and a way out", () => {
    const onExit = vi.fn();
    const peer = makePeer("host", {
      status: "reconnecting",
      roomId: "FRIDAY-9",
      message: "Socket dropped",
      gameState: preGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    render(<OnlineGameSurface config={createConfig} onExit={onExit} />);

    expectNoGameArea();
    screen.getByText("Socket dropped");

    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    expect(peer.retryReconnect).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Back to setup" }));
    expect(peer.leave).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("re-resolves a keyed status line when the language switches", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("guest", {
        status: "reconnecting",
        message: "Reconnecting...",
        messageKey: "mm.reconnecting",
        gameState: preGame(),
      }),
    );
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    screen.getByText("Reconnecting...");

    act(() => {
      setLocale("es");
    });

    screen.getByText("Reconectando...");

    act(() => {
      setLocale("en");
    });
  });

  it("keeps a created room's disconnect on screen with its reason", () => {
    const onExit = vi.fn();
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", {
        status: "disconnected",
        roomId: "FRIDAY-9",
        message: "Opponent left the room",
        gameState: preGame(),
      }),
    );
    render(<OnlineGameSurface config={createConfig} onExit={onExit} />);

    expectNoGameArea();
    screen.getByText("Opponent left the room");
    fireEvent.click(screen.getByRole("button", { name: "Back to setup" }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("keeps a joined room's reconnect on screen, with Retry and a way out", () => {
    const onExit = vi.fn();
    const peer = makePeer("guest", {
      status: "reconnecting",
      message: "Socket dropped",
      gameState: preGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    render(<OnlineGameSurface config={config} onExit={onExit} />);

    expectNoGameArea();
    screen.getByText("Socket dropped");

    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    expect(peer.retryReconnect).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Back to setup" }));
    expect(peer.leave).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("keeps a joined room's disconnect on screen, falling back to the disconnected copy", () => {
    const onExit = vi.fn();
    mocks.usePeerRoom.mockReturnValue(
      makePeer("guest", {
        status: "disconnected",
        message: "",
        gameState: preGame(),
      }),
    );
    render(<OnlineGameSurface config={config} onExit={onExit} />);

    expectNoGameArea();
    screen.getByText("Disconnected");
    fireEvent.click(screen.getByRole("button", { name: "Back to setup" }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("keeps a started round's board on screen, cells disabled, through a reconnect", () => {
    for (const [role, surfaceConfig] of [
      ["host", createConfig],
      ["guest", config],
    ] as const) {
      mocks.usePeerRoom.mockReturnValue(
        makePeer(role, {
          status: "reconnecting",
          message: "Socket dropped",
          gameState: startedGame(),
        }),
      );
      const view = render(
        <OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />,
      );

      const cell = screen.getByRole("button", { name: /Row 1 column 1/ });
      expect((cell as HTMLButtonElement).disabled).toBe(true);
      screen.getByRole("toolbar", { name: "Game actions" });
      expect(
        screen.queryByRole("button", { name: "Back to setup" }),
      ).toBeNull();
      view.unmount();
    }
  });

  it("keeps a Quick Match's pre-game blip off the empty online board", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", {
        status: "reconnecting",
        queue: "matched",
        message: "Socket dropped",
        gameState: preGame(),
      }),
    );
    render(
      <OnlineGameSurface
        config={{ ...config, onlineAction: "quick" }}
        onExit={vi.fn()}
      />,
    );

    expectNoGameArea();
    screen.getByText("Socket dropped");
    screen.getByRole("button", { name: "Retry now" });
  });
});

describe("OnlineGameSurface reactions picker stacking", () => {
  // The picker's dropdown is `absolute z-50`, but z-index competes inside
  // the nearest stacking context — the reactions row's own `relative z-*`.
  // The row sat at z-10 while PlayersPanel's root is z-20, so the open menu
  // painted under the panel and the panel ate its clicks (the quick-match
  // spec caught it). The row must out-stack the panel yet stay under the
  // sheet overlays at z-50.
  const zIndex = (el: Element): number => {
    const match = el.className.match(/\bz-\[(\d+)\]|\bz-(\d+)\b/);
    return match ? Number(match[1] ?? match[2]) : 0;
  };

  it("stacks the reactions row above the players panel, below sheet overlays", () => {
    mocks.usePeerRoom.mockReturnValue(makePeer("host"));
    const { container } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    const surface = container.firstElementChild as HTMLElement;
    const reactionsRow = screen
      .getByRole("button", { name: "Mute reactions" })
      .parentElement as HTMLElement;
    const toolbar = screen.getByRole("toolbar", { name: "Game actions" });
    const panel = [...surface.children].find(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && el.contains(toolbar),
    );
    expect(panel).toBeTruthy();

    const panelZ = zIndex(panel as HTMLElement);
    expect(panelZ).toBeGreaterThan(0);
    expect(zIndex(reactionsRow)).toBeGreaterThan(panelZ);
    expect(zIndex(reactionsRow)).toBeLessThan(50);
  });
});

describe("OnlineGameSurface reconnect clock and confirmation", () => {
  const activeTimedGame = (remainingMs: number): GameState => ({
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.ACTIVE,
    turnTimeRemaining: remainingMs,
  });

  const preGameState = (): GameState => ({
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
  });

  const stubPanelSize = () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      return {
        width: 400,
        height: 300,
        top: 0,
        left: 0,
        bottom: 300,
        right: 400,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    };
    return () => {
      HTMLElement.prototype.getBoundingClientRect = original;
    };
  };

  const findCountdownRing = (container: HTMLElement): SVGPathElement | null =>
    container.querySelector('path[stroke-dasharray="100 100"]');

  it("freezes the countdown ring and number while reconnecting", () => {
    const restore = stubPanelSize();
    try {
      const peer = makePeer("host", {
        status: "connected",
        gameState: activeTimedGame(8000),
      });
      mocks.usePeerRoom.mockReturnValue(peer);
      const { container, rerender } = render(
        <OnlineGameSurface config={config} onExit={vi.fn()} />,
      );

      const ring = findCountdownRing(container);
      expect(ring).not.toBeNull();
      expect(ring!.style.animationPlayState).toBe("running");
      expect(screen.getByRole("timer").textContent).toBe("8");

      peer.state = { ...peer.state, status: "reconnecting" };
      rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

      const frozenRing = findCountdownRing(container);
      expect(frozenRing).not.toBeNull();
      expect(frozenRing!.style.animationPlayState).toBe("paused");
      expect(screen.getByRole("timer").textContent).toBe("8");
    } finally {
      restore();
    }
  });

  it("freezes the countdown ring while disconnected", () => {
    const restore = stubPanelSize();
    try {
      const peer = makePeer("host", {
        status: "connected",
        gameState: activeTimedGame(8000),
      });
      mocks.usePeerRoom.mockReturnValue(peer);
      const { container, rerender } = render(
        <OnlineGameSurface config={config} onExit={vi.fn()} />,
      );

      peer.state = { ...peer.state, status: "disconnected" };
      rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

      const ring = findCountdownRing(container);
      expect(ring).not.toBeNull();
      expect(ring!.style.animationPlayState).toBe("paused");
      expect(screen.getByRole("timer").textContent).toBe("8");
    } finally {
      restore();
    }
  });

  it("announces the restored board once after a reconnect mid-round", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: activeTimedGame(8000),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    expect(screen.queryByText("Connection restored. The board is up to date.")).toBeNull();

    peer.state = { ...peer.state, status: "reconnecting" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(screen.queryByText("Connection restored. The board is up to date.")).toBeNull();

    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    screen.getByText("Connection restored. The board is up to date.");
  });

  it("announces the restored board after a disconnect too", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: activeTimedGame(8000),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    peer.state = { ...peer.state, status: "disconnected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    screen.getByText("Connection restored. The board is up to date.");
  });

  it("clears the confirmation when the connection drops again", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: activeTimedGame(8000),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    peer.state = { ...peer.state, status: "reconnecting" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    screen.getByText("Connection restored. The board is up to date.");

    peer.state = { ...peer.state, status: "reconnecting" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(screen.queryByText("Connection restored. The board is up to date.")).toBeNull();
  });

  it("clears the confirmation on its own", () => {
    vi.useFakeTimers();
    try {
      const peer = makePeer("host", {
        status: "connected",
        gameState: activeTimedGame(8000),
      });
      mocks.usePeerRoom.mockReturnValue(peer);
      const { rerender } = render(
        <OnlineGameSurface config={config} onExit={vi.fn()} />,
      );

      peer.state = { ...peer.state, status: "reconnecting" };
      rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
      peer.state = { ...peer.state, status: "connected" };
      rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
      screen.getByText("Connection restored. The board is up to date.");

      act(() => {
        vi.advanceTimersByTime(3100);
      });

      expect(screen.queryByText("Connection restored. The board is up to date.")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no confirmation on a plain connected render", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", {
        status: "connected",
        gameState: activeTimedGame(8000),
      }),
    );
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(screen.queryByText("Connection restored. The board is up to date.")).toBeNull();
  });

  it("shows no confirmation when reconnecting on first mount", () => {
    const peer = makePeer("host", {
      status: "reconnecting",
      gameState: activeTimedGame(8000),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(screen.queryByText("Connection restored. The board is up to date.")).toBeNull();
  });

  it("shows no confirmation on a pre-game reconnect", () => {
    const peer = makePeer("host", {
      status: "reconnecting",
      gameState: preGameState(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(screen.queryByText("Connection restored. The board is up to date.")).toBeNull();
  });

  it("moves focus to the board landmark when the banner held it", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: activeTimedGame(8000),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    peer.state = { ...peer.state, status: "reconnecting", message: "Socket dropped" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    const retryButton = screen.getByRole("button", { name: "Retry now" });
    retryButton.focus();
    expect(document.activeElement).toBe(retryButton);

    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(document.activeElement).not.toBe(document.body);
    const active = document.activeElement as HTMLElement;
    expect(active.getAttribute("tabindex")).toBe("-1");
    const boardCell = screen.getByRole("button", { name: /Row 1 column 1/ });
    expect(active.contains(boardCell)).toBe(true);
  });

  it("leaves focus untouched when it was not on the banner", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: activeTimedGame(8000),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    peer.state = { ...peer.state, status: "reconnecting", message: "Socket dropped" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    const heading = screen.getByRole("heading", { name: "Online" });
    heading.focus();
    expect(document.activeElement).toBe(heading);

    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(document.activeElement).toBe(heading);
  });

  it("leaves focus on body when it was never inside the banner", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: activeTimedGame(8000),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );

    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    peer.state = { ...peer.state, status: "reconnecting", message: "Socket dropped" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(document.activeElement).toBe(document.body);

    peer.state = { ...peer.state, status: "connected" };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(document.activeElement).toBe(document.body);
  });
});
