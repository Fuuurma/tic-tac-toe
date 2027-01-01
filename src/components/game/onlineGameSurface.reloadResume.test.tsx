"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OnlineGameSurface } from "./onlineGameSurface";
import {
  createInitialGameState,
  freshGameState,
  type GameState,
} from "@/game/logic";
import {
  COLOR_RGB,
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import type { PeerRoomState } from "@/hooks/usePeerRoom";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import {
  ONLINE_SESSION_KEY,
  ONLINE_SESSION_RESUME_MS,
  ONLINE_SESSION_VERSION,
  readOnlineSession,
  writeOnlineSession,
  type OnlineSession,
} from "@/lib/onlineSession";
import {
  loadHostSnapshot,
  saveHostSnapshot,
  type HostSnapshot,
} from "@/lib/hostSnapshot";

const mocks = vi.hoisted(() => ({
  usePeerRoom: vi.fn(),
  recordWin: vi.fn(),
  recordLoss: vi.fn(),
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
vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));
vi.mock("@/components/backgroundPattern", () => ({ BackgroundPattern: () => null }));
vi.mock("@/lib/onlineSession", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/onlineSession")>();
  return { ...actual, writeOnlineSession: vi.fn(actual.writeOnlineSession) };
});
vi.mock("@/lib/hostSnapshot", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hostSnapshot")>();
  return { ...actual, saveHostSnapshot: vi.fn(actual.saveHostSnapshot) };
});
vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({ count: null, refresh: () => {} }),
}));

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const { default: App } = await import("../../App");

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

function winningGame(): GameState {
  return {
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.COMPLETED,
    winner: PlayerSymbol.O,
    moveCount: 5,
  };
}

function liveGame(): GameState {
  return {
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.ACTIVE,
    moveCount: 3,
  };
}

function waitingOnlineGame(): GameState {
  return { ...freshGameState(), gameMode: GameModes.ONLINE };
}

function hostGame(): GameState {
  return createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "Host",
    playerOName: "Guest",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    initialMoves: [
      { from: null, to: 0 },
      { from: null, to: 3 },
      { from: null, to: 1 },
    ],
  });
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
      canRetryReconnect: false,
      gameState: winningGame(),
      ...stateOverrides,
    } as PeerRoomState,
    startAsHost: vi.fn(),
    startQuickMatch: vi.fn(),
    joinAsGuest: vi.fn(),
    sendMove: vi.fn(),
    requestRematch: vi.fn(),
    acceptRematch: vi.fn(),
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

const storedSession = (overrides: Partial<OnlineSession> = {}): OnlineSession => ({
  version: ONLINE_SESSION_VERSION,
  roomId: "ROOM42",
  role: "guest",
  onlineAction: "join",
  displayName: "Player",
  color: Color.BLUE,
  playerShape: SymbolShape.X,
  resultRecorded: false,
  ...overrides,
});

const store = (session: OnlineSession): void => {
  writeOnlineSession(session);
};

const hideDocument = (): void => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "hidden",
  });
  document.dispatchEvent(new Event("visibilitychange"));
};

const ageStoredSession = (): void => {
  const stored = JSON.parse(
    window.localStorage.getItem(ONLINE_SESSION_KEY) ?? "{}",
  ) as Record<string, unknown>;
  window.localStorage.setItem(
    ONLINE_SESSION_KEY,
    JSON.stringify({
      ...stored,
      savedAt: Date.now() - ONLINE_SESSION_RESUME_MS - 1_000,
    }),
  );
};

const hostSnapshotFixture = (roomId = "OLDROOM1"): HostSnapshot => ({
  version: 1,
  roomId,
  hostSymbol: PlayerSymbol.X,
  gameState: hostGame(),
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:reload-resume-test");
  mocks.recordWin.mockClear();
  mocks.recordLoss.mockClear();
  vi.mocked(writeOnlineSession).mockClear();
  vi.mocked(saveHostSnapshot).mockClear();
});

afterEach(() => {
  cleanup();
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "visible",
  });
});

describe("OnlineGameSurface reload resume", () => {
  it("reseats a guest resume through joinAsGuest, never startQuickMatch", () => {
    const peer = makePeer("guest", { status: "connecting", gameState: freshGameState() });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{ ...config, onlineAction: "quick", resumeRole: "guest" }}
        onExit={vi.fn()}
      />,
    );

    expect(peer.joinAsGuest).toHaveBeenCalledWith("ROOM42");
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
    expect(peer.startAsHost).not.toHaveBeenCalled();
  });

  it("passes the stored host identity through the resumed app route", async () => {
    const peer = makePeer("guest", {
      hostSymbol: null,
      guestSymbol: null,
      gameState: waitingOnlineGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    store(
      storedSession({
        opponentName: "House",
        opponentShape: SymbolShape.STAR,
      }),
    );

    render(<App />);

    const seededCard = await screen.findByRole("group", { name: /House/ });
    expect(seededCard.getAttribute("aria-label")).toContain("Star");
  });

  it("keeps a legacy stored session on the existing placeholders through the app route", async () => {
    const peer = makePeer("guest", {
      hostSymbol: null,
      guestSymbol: null,
      gameState: waitingOnlineGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    store(storedSession());

    render(<App />);

    expect(
      await screen.findByRole("group", { name: /^Player O, O, O$/ }),
    ).not.toBeNull();
    expect(screen.queryByRole("group", { name: /^AI,/ })).toBeNull();
  });

  it("shows the stored host identity before sync, then lets the synced players win", () => {
    const peer = makePeer("guest", {
      hostSymbol: null,
      guestSymbol: null,
      gameState: waitingOnlineGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const resumedConfig = {
      ...config,
      resumeRole: "guest" as const,
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
      opponentColor: Color.PURPLE,
    };

    const view = render(
      <OnlineGameSurface config={resumedConfig} onExit={vi.fn()} />,
    );

    const seededCard = screen.getByRole("group", { name: /House/ });
    expect(seededCard.getAttribute("aria-label")).toContain("Star");
    expect(seededCard.style.getPropertyValue("--player-color")).toBe(
      COLOR_RGB[Color.PURPLE],
    );

    const base = liveGame();
    peer.state = {
      ...peer.state,
      hostSymbol: PlayerSymbol.X,
      guestSymbol: PlayerSymbol.O,
      gameState: {
        ...base,
        players: {
          ...base.players,
          [PlayerSymbol.X]: {
            ...base.players[PlayerSymbol.X],
            username: "Hostsync",
            shape: SymbolShape.CRESCENT,
            color: Color.GREEN,
          },
          [PlayerSymbol.O]: {
            ...base.players[PlayerSymbol.O],
            username: "Guest",
          },
        },
      },
    };
    view.rerender(<OnlineGameSurface config={resumedConfig} onExit={vi.fn()} />);

    expect(screen.queryByRole("group", { name: /House/ })).toBeNull();
    const syncedCard = screen.getByRole("group", { name: /Hostsync/ });
    expect(syncedCard.getAttribute("aria-label")).toContain("Crescent");
    expect(syncedCard.style.getPropertyValue("--player-color")).toBe(
      COLOR_RGB[Color.GREEN],
    );

    peer.state = {
      ...peer.state,
      gameState: {
        ...peer.state.gameState,
        players: {
          [PlayerSymbol.X]: {
            ...peer.state.gameState.players[PlayerSymbol.X],
            username: "",
          },
          [PlayerSymbol.O]: {
            ...peer.state.gameState.players[PlayerSymbol.O],
            username: "",
          },
        },
      },
    };
    view.rerender(<OnlineGameSurface config={resumedConfig} onExit={vi.fn()} />);

    expect(screen.queryByRole("group", { name: /House/ })).toBeNull();
  });

  it("keeps the existing placeholders when a legacy session has no opponent fields", () => {
    const peer = makePeer("guest", {
      hostSymbol: null,
      guestSymbol: null,
      gameState: waitingOnlineGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{ ...config, resumeRole: "guest", opponentColor: Color.PURPLE }}
        onExit={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("group", { name: /^Player X, X, X$/ }),
    ).not.toBeNull();
    const opponentCard = screen.getByRole("group", { name: /^Player O, O, O$/ });
    expect(opponentCard.style.getPropertyValue("--player-color")).toBe(
      COLOR_RGB[Color.RED],
    );
  });

  it("does not seed a fresh join from opponent config", () => {
    const peer = makePeer("guest", {
      hostSymbol: null,
      guestSymbol: null,
      gameState: waitingOnlineGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{
          ...config,
          opponentName: "House",
          opponentShape: SymbolShape.STAR,
          opponentColor: Color.PURPLE,
        }}
        onExit={vi.fn()}
      />,
    );

    expect(screen.queryByRole("group", { name: /House/ })).toBeNull();
  });

  it("does not seed a host resume from opponent config", () => {
    const peer = makePeer("host", { gameState: waitingOnlineGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{
          ...config,
          onlineAction: "create",
          resumeRole: "host",
          opponentName: "House",
          opponentShape: SymbolShape.STAR,
          opponentColor: Color.PURPLE,
        }}
        onExit={vi.fn()}
      />,
    );

    expect(screen.queryByRole("group", { name: /House/ })).toBeNull();
  });

  it("keeps the resumed opponent identity while rewriting the pre-sync session", () => {
    const peer = makePeer("guest", {
      hostSymbol: null,
      guestSymbol: PlayerSymbol.O,
      gameState: waitingOnlineGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{
          ...config,
          resumeRole: "guest",
          opponentName: "House",
          opponentShape: SymbolShape.STAR,
          opponentColor: Color.PURPLE,
        }}
        onExit={vi.fn()}
      />,
    );

    expect(readOnlineSession()).toMatchObject({
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    });
  });

  it("writes the session once the room has an id and a role", () => {
    mocks.usePeerRoom.mockReturnValue(makePeer("guest"));

    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()).toMatchObject({
      roomId: "ROOM42",
      role: "guest",
      onlineAction: "join",
      displayName: "Player",
      color: Color.BLUE,
      playerShape: SymbolShape.X,
    });
  });

  it("stores the host's live name and shape in the guest session", () => {
    const base = liveGame();
    const peer = makePeer("guest", {
      gameState: {
        ...base,
        players: {
          ...base.players,
          [PlayerSymbol.X]: {
            ...base.players[PlayerSymbol.X],
            username: "House",
            shape: SymbolShape.STAR,
          },
        },
      },
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()).toMatchObject({
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    });
  });

  it("infers the host record from the guest symbol when storing identity", () => {
    const base = liveGame();
    const peer = makePeer("guest", {
      hostSymbol: null,
      guestSymbol: PlayerSymbol.O,
      gameState: {
        ...base,
        players: {
          ...base.players,
          [PlayerSymbol.X]: {
            ...base.players[PlayerSymbol.X],
            username: "House",
            shape: SymbolShape.STAR,
          },
        },
      },
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()).toMatchObject({
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    });
  });

  it("adds the opponent identity once the host's player data lands", () => {
    const peer = makePeer("guest", { gameState: liveGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(readOnlineSession()).not.toHaveProperty("opponentName");

    const base = liveGame();
    peer.state = {
      ...peer.state,
      gameState: {
        ...base,
        players: {
          ...base.players,
          [PlayerSymbol.X]: {
            ...base.players[PlayerSymbol.X],
            username: "House",
            shape: SymbolShape.STAR,
          },
        },
      },
    };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()).toMatchObject({
      opponentName: "House",
      opponentShape: SymbolShape.STAR,
    });
  });

  it("does not store opponent identity on a host session", () => {
    const base = liveGame();
    const peer = makePeer("host", {
      gameState: {
        ...base,
        players: {
          ...base.players,
          [PlayerSymbol.O]: {
            ...base.players[PlayerSymbol.O],
            username: "Guest",
            shape: SymbolShape.HEART,
          },
        },
      },
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{ ...config, onlineAction: "create", resumeRole: "host" }}
        onExit={vi.fn()}
      />,
    );

    const session = readOnlineSession();
    expect(session).toMatchObject({ role: "host" });
    expect(session).not.toHaveProperty("opponentName");
    expect(session).not.toHaveProperty("opponentShape");
  });

  it("refreshes the stored session while the round is live", () => {
    const peer = makePeer("guest", { gameState: liveGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    ageStoredSession();

    peer.state = {
      ...peer.state,
      gameState: { ...liveGame(), moveCount: 4 },
    };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()).toMatchObject({ roomId: "ROOM42" });
  });

  it("refreshes the stored session when the page is hidden or unloaded", () => {
    mocks.usePeerRoom.mockReturnValue(makePeer("guest", { gameState: liveGame() }));
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    ageStoredSession();
    window.dispatchEvent(new Event("pagehide"));
    expect(readOnlineSession()).toMatchObject({ roomId: "ROOM42" });

    ageStoredSession();
    act(() => hideDocument());
    expect(readOnlineSession()).toMatchObject({ roomId: "ROOM42" });
  });

  it("does not resurrect a cleared session when the page hides", () => {
    const peer = makePeer("guest", { gameState: liveGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    peer.state = {
      ...peer.state,
      status: "disconnected",
      canRetryReconnect: false,
    };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(readOnlineSession()).toBeNull();

    window.dispatchEvent(new Event("pagehide"));

    expect(readOnlineSession()).toBeNull();
  });

  it("does not count a result the stored session already counted", () => {
    store(storedSession({ resultRecorded: true }));
    mocks.usePeerRoom.mockReturnValue(
      makePeer("guest", { gameState: winningGame() }),
    );

    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(mocks.recordWin).not.toHaveBeenCalled();
    expect(mocks.recordLoss).not.toHaveBeenCalled();
  });

  it("counts a game that finished while the guest was reloading, once", () => {
    store(storedSession({ resultRecorded: false }));
    mocks.usePeerRoom.mockReturnValue(
      makePeer("guest", { gameState: winningGame() }),
    );

    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(mocks.recordWin).toHaveBeenCalledTimes(1);
  });

  it("keeps the counted result in the session, and clears it for the next round", () => {
    store(storedSession({ resultRecorded: false }));
    const peer = makePeer("guest", { gameState: winningGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(readOnlineSession()?.resultRecorded).toBe(true);

    peer.state = { ...peer.state, gameState: liveGame() };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()?.resultRecorded).toBe(false);
  });

  it("does not count a second time when the same finished game is replayed", () => {
    const peer = makePeer("guest", { gameState: winningGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(mocks.recordWin).toHaveBeenCalledTimes(1);

    peer.state = { ...peer.state, gameState: { ...peer.state.gameState } };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(mocks.recordWin).toHaveBeenCalledTimes(1);
  });

  it("clears the session on a terminal disconnect", () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    expect(readOnlineSession()).not.toBeNull();

    peer.state = {
      ...peer.state,
      status: "disconnected",
      canRetryReconnect: false,
    };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()).toBeNull();
  });

  it("keeps the session through a retryable disconnect", () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    peer.state = {
      ...peer.state,
      status: "disconnected",
      canRetryReconnect: true,
    };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(readOnlineSession()).toMatchObject({ roomId: "ROOM42" });
  });

  it("clears the session on a deliberate exit", () => {
    const onExit = vi.fn();
    const peer = makePeer("host", {
      status: "waiting",
      roomId: "FRIDAY-9",
      gameState: freshGameState(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface config={{ ...config, onlineAction: "create" }} onExit={onExit} />,
    );
    expect(readOnlineSession()).toMatchObject({ roomId: "FRIDAY-9" });

    fireEvent.click(screen.getByRole("button", { name: "Back to setup" }));

    expect(peer.leave).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(readOnlineSession()).toBeNull();
  });

  it("clears the stored host snapshot on a terminal disconnect", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: hostGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const surfaceConfig = {
      ...config,
      onlineAction: "create" as const,
      onlineRoomId: "ROOM42",
      resumeRole: "host" as const,
    };

    const view = render(
      <OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />,
    );
    expect(loadHostSnapshot()).not.toBeNull();

    peer.state = {
      ...peer.state,
      status: "disconnected",
      canRetryReconnect: false,
    };
    view.rerender(<OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />);
    expect(loadHostSnapshot()).toBeNull();

    peer.state = { ...peer.state, gameState: { ...peer.state.gameState } };
    view.rerender(<OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />);
    expect(loadHostSnapshot()).toBeNull();
  });

  it("clears the stored host snapshot on a connection error", () => {
    const peer = makePeer("host", {
      status: "connected",
      gameState: hostGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const surfaceConfig = {
      ...config,
      onlineAction: "create" as const,
      onlineRoomId: "ROOM42",
      resumeRole: "host" as const,
    };

    const view = render(
      <OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />,
    );
    expect(loadHostSnapshot()).not.toBeNull();

    peer.state = { ...peer.state, status: "error" };
    view.rerender(<OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />);

    expect(loadHostSnapshot()).toBeNull();
  });

  it("writes a host snapshot for a quick-match host and clears it on terminal disconnect", () => {
    const roundMoves = [0, 3, 1].map((to) => ({ from: null, to }));
    const peer = makePeer("host", {
      status: "connected",
      roomId: "QMATCH1",
      gameState: hostGame(),
      roundMoves,
      round: 3,
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    const surfaceConfig = {
      ...config,
      onlineAction: "quick" as const,
      onlineRoomId: "QMATCH1",
      resumeRole: "host" as const,
    };

    const view = render(
      <OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />,
    );
    expect(loadHostSnapshot()).toMatchObject({
      roomId: "QMATCH1",
      hostSymbol: PlayerSymbol.X,
      roundMoves,
      round: 3,
    });

    peer.state = {
      ...peer.state,
      status: "disconnected",
      canRetryReconnect: false,
    };
    view.rerender(<OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />);

    expect(loadHostSnapshot()).toBeNull();
  });

  it("does not write a host snapshot for a guest quick match", () => {
    const peer = makePeer("guest", {
      status: "connected",
      roomId: "QMATCH1",
      gameState: liveGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{ ...config, onlineAction: "quick", onlineRoomId: "QMATCH1" }}
        onExit={vi.fn()}
      />,
    );

    expect(loadHostSnapshot()).toBeNull();
  });

  it("resumes a quick-match host from its snapshot instead of searching again", () => {
    const snapshot = hostSnapshotFixture("QMATCH1");
    saveHostSnapshot(snapshot);
    const peer = makePeer("host", {
      hostSymbol: null,
      roomId: "",
      status: "idle",
      gameState: freshGameState(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{
          ...config,
          onlineAction: "quick",
          onlineRoomId: "QMATCH1",
          resumeRole: "host",
        }}
        onExit={vi.fn()}
      />,
    );

    expect(peer.startAsHost).toHaveBeenCalledWith(
      "QMATCH1",
      undefined,
      undefined,
      snapshot,
      true,
    );
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
  });

  it("resumes a private-room host from its snapshot", () => {
    const snapshot = hostSnapshotFixture("ROOM42");
    saveHostSnapshot(snapshot);
    const peer = makePeer("host", {
      hostSymbol: null,
      roomId: "",
      status: "idle",
      gameState: freshGameState(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{
          ...config,
          onlineAction: "create",
          onlineRoomId: "ROOM42",
          resumeRole: "host",
        }}
        onExit={vi.fn()}
      />,
    );

    expect(peer.startAsHost).toHaveBeenCalledWith(
      "ROOM42",
      undefined,
      undefined,
      snapshot,
      false,
    );
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
  });

  it("ignores a stored snapshot when a fresh room is created from the lobby", () => {
    saveHostSnapshot(hostSnapshotFixture());
    const peer = makePeer("host", {
      hostSymbol: null,
      gameState: liveGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(
      <OnlineGameSurface
        config={{ ...config, onlineAction: "create", onlineRoomId: "" }}
        onExit={vi.fn()}
      />,
    );

    expect(peer.startAsHost).toHaveBeenCalledTimes(1);
    expect(peer.startAsHost).toHaveBeenCalledWith(undefined);
    expect(loadHostSnapshot()).toBeNull();
  });

  it("rewrites the guest session when a move lands", () => {
    const peer = makePeer("guest", { gameState: liveGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    const view = render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    vi.mocked(writeOnlineSession).mockClear();

    peer.state = {
      ...peer.state,
      roundMoves: [{ from: null, to: 0 }],
    };
    view.rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(writeOnlineSession).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: "ROOM42", role: "guest" }),
    );
  });

  it("rewrites the guest session when the document turns hidden", () => {
    const peer = makePeer("guest", { gameState: liveGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    vi.mocked(writeOnlineSession).mockClear();

    act(() => hideDocument());

    expect(writeOnlineSession).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: "ROOM42", role: "guest" }),
    );
  });

  it("re-saves the host snapshot when the document turns hidden", () => {
    const peer = makePeer("host", { gameState: hostGame() });
    mocks.usePeerRoom.mockReturnValue(peer);
    const surfaceConfig = {
      ...config,
      onlineAction: "create" as const,
      onlineRoomId: "ROOM42",
      resumeRole: "host" as const,
    };

    render(<OnlineGameSurface config={surfaceConfig} onExit={vi.fn()} />);
    vi.mocked(saveHostSnapshot).mockClear();

    act(() => hideDocument());

    expect(saveHostSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: "ROOM42" }),
    );
  });

  it("leaves the transport calls unchanged when the document turns hidden", () => {
    const peer = makePeer("guest", { gameState: liveGame() });
    mocks.usePeerRoom.mockReturnValue(peer);

    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    const before = {
      joinAsGuest: peer.joinAsGuest.mock.calls.length,
      startAsHost: peer.startAsHost.mock.calls.length,
      startQuickMatch: peer.startQuickMatch.mock.calls.length,
      closeTransport: peer.closeTransport.mock.calls.length,
    };

    act(() => hideDocument());

    expect(peer.joinAsGuest.mock.calls).toHaveLength(before.joinAsGuest);
    expect(peer.startAsHost.mock.calls).toHaveLength(before.startAsHost);
    expect(peer.startQuickMatch.mock.calls).toHaveLength(before.startQuickMatch);
    expect(peer.closeTransport.mock.calls).toHaveLength(before.closeTransport);
  });
});
