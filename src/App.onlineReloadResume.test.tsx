"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import {
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import {
  createInitialGameState,
  freshGameState,
  makeMove,
  type GameState,
} from "@/game/logic";
import type { PeerRoomState } from "@/hooks/usePeerRoom";
import {
  HOST_SNAPSHOT_STORAGE_KEY,
  saveHostSnapshot,
  type HostSnapshot,
} from "@/lib/hostSnapshot";
import {
  ONLINE_SESSION_KEY,
  ONLINE_SESSION_RESUME_MS,
  ONLINE_SESSION_VERSION,
  readOnlineSession,
  type OnlineSession,
} from "@/lib/onlineSession";

const mocks = vi.hoisted(() => ({
  usePeerRoom: vi.fn(),
  stubOnlineSurface: false,
  lastSurfaceConfig: null as {
    onlineRoomId: string;
    onlineAction: string;
  } | null,
  lobbyFormRenders: 0,
  onboardingFlowRenders: 0,
  backgroundPatternRenders: 0,
}));

vi.mock("@/components/backgroundPattern", () => ({
  BackgroundPattern: () => {
    mocks.backgroundPatternRenders += 1;
    return null;
  },
}));

vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({
    count: null,
    refresh: vi.fn(),
    serverDown: false,
    online: true,
  }),
}));

vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

vi.mock("@/hooks/usePeerRoom", () => ({
  usePeerRoom: mocks.usePeerRoom,
}));

vi.mock("@/components/lobby/lobbyForm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/lobby/lobbyForm")>();
  const React = await import("react");
  return {
    ...actual,
    LobbyForm: (props: Record<string, unknown>) => {
      mocks.lobbyFormRenders += 1;
      return React.createElement(actual.LobbyForm as never, props as never);
    },
  };
});

vi.mock("@/components/onboarding/onboardingFlow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/onboarding/onboardingFlow")>();
  const React = await import("react");
  return {
    ...actual,
    OnboardingFlow: (props: Record<string, unknown>) => {
      mocks.onboardingFlowRenders += 1;
      return React.createElement(actual.OnboardingFlow as never, props as never);
    },
  };
});

vi.mock("@/components/game/onlineGameSurface", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/game/onlineGameSurface")>();
  function OnlineGameSurface(
    props: Parameters<typeof actual.OnlineGameSurface>[0],
  ) {
    if (!mocks.stubOnlineSurface) {
      return <actual.OnlineGameSurface {...props} />;
    }
    mocks.lastSurfaceConfig = {
      onlineRoomId: props.config.onlineRoomId,
      onlineAction: props.config.onlineAction,
    };
    return (
      <button type="button" onClick={props.onExit}>
        Exit online game
      </button>
    );
  }
  return { ...actual, OnlineGameSurface };
});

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
      gameState: {
        ...freshGameState(),
        gameMode: GameModes.ONLINE,
        gameStatus: GameStatus.ACTIVE,
        moveCount: 3,
      },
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

const activeOnlineGame = () =>
  createInitialGameState({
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

const mustMove = (state: GameState, index: number): GameState => {
  const next = makeMove(state, index);
  if (!next) throw new Error(`move ${index} must be legal`);
  return next;
};

const completedOnlineGame = () => {
  const fourth = mustMove(activeOnlineGame(), 4);
  return mustMove(fourth, 2);
};

const guestSession: OnlineSession = {
  version: ONLINE_SESSION_VERSION,
  roomId: "ROOM42",
  role: "guest",
  onlineAction: "join",
  displayName: "Ada",
  color: Color.BLUE,
  playerShape: SymbolShape.X,
  resultRecorded: false,
};

const store = (session: OnlineSession): void => {
  window.localStorage.setItem(
    ONLINE_SESSION_KEY,
    JSON.stringify({ ...session, savedAt: Date.now() }),
  );
};

const lobbyIsOpen = (): boolean =>
  screen.queryByRole("heading", { name: /Tic Tac Toe Disappear/ }) !== null;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:returning");
  mocks.usePeerRoom.mockReset();
  mocks.usePeerRoom.mockReturnValue(makePeer("guest"));
  mocks.stubOnlineSurface = false;
  mocks.lastSurfaceConfig = null;
  mocks.lobbyFormRenders = 0;
  mocks.onboardingFlowRenders = 0;
  mocks.backgroundPatternRenders = 0;
});

afterEach(cleanup);

describe("reloading into an online room", () => {
  it("reopens the stored guest room and reseats it as a guest", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    store(guestSession);

    render(<App />);

    await waitFor(() => expect(peer.joinAsGuest).toHaveBeenCalledWith("ROOM42"));
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
    expect(peer.startAsHost).not.toHaveBeenCalled();
    expect(lobbyIsOpen()).toBe(false);
  });

  it("reaches the game without rendering lobby or onboarding on a resumed guest boot", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    store(guestSession);

    render(<App />);

    expect(mocks.lobbyFormRenders).toBe(0);
    expect(mocks.onboardingFlowRenders).toBe(0);
    expect(mocks.backgroundPatternRenders).toBe(0);

    await waitFor(() => expect(peer.joinAsGuest).toHaveBeenCalledWith("ROOM42"));
    expect(lobbyIsOpen()).toBe(false);
  });

  it("reseats a stored quick match in its room instead of searching again", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    store({ ...guestSession, onlineAction: "quick", roomId: "quick-room-42" });

    render(<App />);

    await waitFor(() => expect(peer.joinAsGuest).toHaveBeenCalledWith("quick-room-42"));
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
  });

  it("reopens a quick-match host room from its snapshot instead of searching again", async () => {
    const peer = makePeer("host", {
      hostSymbol: PlayerSymbol.X,
      roomId: "QMATCH1",
      gameState: activeOnlineGame(),
    });
    mocks.usePeerRoom.mockReturnValue(peer);
    store({
      ...guestSession,
      role: "host",
      onlineAction: "quick",
      roomId: "QMATCH1",
    });
    window.localStorage.setItem(
      HOST_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        roomId: "QMATCH1",
        hostSymbol: PlayerSymbol.X,
        savedAt: Date.now(),
        gameState: activeOnlineGame(),
      }),
    );

    render(<App />);

    await waitFor(() =>
      expect(peer.startAsHost).toHaveBeenCalledWith(
        "QMATCH1",
        undefined,
        undefined,
        expect.objectContaining({ roomId: "QMATCH1", hostSymbol: PlayerSymbol.X }),
        true,
      ),
    );
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
    expect(peer.joinAsGuest).not.toHaveBeenCalled();
  });

  it("lets an explicit invite win over the stored session", async () => {
    store(guestSession);
    window.history.replaceState({}, "", "/?room=invite-room");

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: /Tic Tac Toe Disappear/ }),
    ).toBeTruthy();
    expect(
      (screen.getByRole("textbox", { name: /Room code/ }) as HTMLInputElement).value,
    ).toBe("invite-room");
  });

  it("ignores a stored host session (host restore is a separate slice)", async () => {
    const peer = makePeer("host");
    mocks.usePeerRoom.mockReturnValue(peer);
    store({ ...guestSession, role: "host" });

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: /Tic Tac Toe Disappear/ }),
    ).toBeTruthy();
    expect(peer.joinAsGuest).not.toHaveBeenCalled();
  });

  it("ignores a malformed session", async () => {
    window.localStorage.setItem(ONLINE_SESSION_KEY, "{not json");

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: /Tic Tac Toe Disappear/ }),
    ).toBeTruthy();
  });

  it("boots to the lobby once the stored session leaves the resume window", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    window.localStorage.setItem(
      ONLINE_SESSION_KEY,
      JSON.stringify({
        ...guestSession,
        savedAt: Date.now() - ONLINE_SESSION_RESUME_MS - 1_000,
      }),
    );

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: /Tic Tac Toe Disappear/ }),
    ).toBeTruthy();
    expect(peer.joinAsGuest).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(ONLINE_SESSION_KEY)).toBeNull();
  });

  it("shows a dismissible notice when the stored session expired before reopening", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    window.localStorage.setItem(
      ONLINE_SESSION_KEY,
      JSON.stringify({
        ...guestSession,
        savedAt: Date.now() - ONLINE_SESSION_RESUME_MS - 1_000,
      }),
    );

    render(<App />);

    const notice = await screen.findByText(/online round ended while you were away/);
    expect(notice.getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
    expect(peer.joinAsGuest).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    await waitFor(() =>
      expect(
        screen.queryByText(/online round ended while you were away/),
      ).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "Play now" })).toBeTruthy();
  });

  it("clears the session on a deliberate Leave and returns to the lobby", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    store(guestSession);

    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave game" }));
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));

    await waitFor(() => expect(lobbyIsOpen()).toBe(true));
    expect(readOnlineSession()).toBeNull();
    expect(peer.leave).toHaveBeenCalledTimes(1);
  });

  it("opens the lobby on the next load after a deliberate Leave", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    store(guestSession);

    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave game" }));
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
    await waitFor(() => expect(lobbyIsOpen()).toBe(true));
    cleanup();

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: /Tic Tac Toe Disappear/ }),
    ).toBeTruthy();
  });

  it("keeps a quick match's room id out of the lobby draft and the room inputs", async () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    store({ ...guestSession, onlineAction: "quick", roomId: "quick-room-42" });

    render(<App />);
    await waitFor(() => expect(peer.joinAsGuest).toHaveBeenCalledWith("quick-room-42"));
    fireEvent.click(await screen.findByRole("button", { name: "Leave game" }));
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
    await waitFor(() => expect(lobbyIsOpen()).toBe(true));

    fireEvent.click(screen.getByRole("radio", { name: "Online" }));
    fireEvent.click(screen.getByRole("radio", { name: "Join" }));
    expect(
      (screen.getByRole("textbox", { name: /Room code/ }) as HTMLInputElement).value,
    ).toBe("");

    fireEvent.click(screen.getByRole("radio", { name: "Create" }));
    expect(
      (screen.getByRole("textbox", { name: /Custom room code/ }) as HTMLInputElement)
        .value,
    ).toBe("");
  });
});

const hostSnapshotFixture = (
  gameState: GameState = activeOnlineGame(),
): HostSnapshot => ({
  version: 1,
  roomId: "ROOM42",
  hostSymbol: PlayerSymbol.X,
  gameState,
});

describe("host snapshot resume", () => {
  beforeEach(() => {
    mocks.stubOnlineSurface = true;
  });

  it("boots a returning host straight onto their board in the same room", async () => {
    saveHostSnapshot(hostSnapshotFixture());

    render(<App />);

    expect(
      await screen.findByRole("button", { name: "Exit online game" }),
    ).toBeTruthy();
    expect(lobbyIsOpen()).toBe(false);
    expect(mocks.lastSurfaceConfig).toEqual({
      onlineAction: "create",
      onlineRoomId: "ROOM42",
    });
  });

  it("boots to the lobby when no snapshot is stored", async () => {
    render(<App />);

    expect(
      await screen.findByRole("radio", { name: "Online" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Exit online game" }),
    ).toBeNull();
  });

  it("boots to the lobby on a malformed snapshot", async () => {
    window.localStorage.setItem(HOST_SNAPSHOT_STORAGE_KEY, "{not json");

    render(<App />);

    expect(
      await screen.findByRole("radio", { name: "Online" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Exit online game" }),
    ).toBeNull();
  });

  it("boots to the lobby when the stored snapshot is past the resume window", async () => {
    window.localStorage.setItem(
      HOST_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ ...hostSnapshotFixture(), savedAt: 0 }),
    );

    render(<App />);

    expect(
      await screen.findByRole("radio", { name: "Online" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Exit online game" }),
    ).toBeNull();
    expect(window.localStorage.getItem(HOST_SNAPSHOT_STORAGE_KEY)).toBeNull();
  });

  it("boots to the lobby when the stored game already finished", async () => {
    saveHostSnapshot(hostSnapshotFixture(completedOnlineGame()));

    render(<App />);

    expect(
      await screen.findByRole("radio", { name: "Online" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Exit online game" }),
    ).toBeNull();
  });

  it("hands the stored snapshot to startAsHost on the create path", async () => {
    mocks.stubOnlineSurface = false;
    const peer = makePeer("host");
    mocks.usePeerRoom.mockReturnValue(peer);
    saveHostSnapshot(hostSnapshotFixture());

    render(<App />);

    expect(
      await screen.findByRole("button", { name: "Leave game" }),
    ).toBeTruthy();
    expect(lobbyIsOpen()).toBe(false);
    expect(peer.startAsHost).toHaveBeenCalledWith(
      "ROOM42",
      undefined,
      undefined,
      expect.objectContaining({ version: 1, roomId: "ROOM42" }),
      false,
    );
    expect(peer.joinAsGuest).not.toHaveBeenCalled();
    expect(peer.startQuickMatch).not.toHaveBeenCalled();
  });
});
