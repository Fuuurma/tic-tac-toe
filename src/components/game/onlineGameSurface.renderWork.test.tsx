"@vitest-environment jsdom";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { builtinEnvironments } from "vitest/runtime";
import { cleanup, render } from "@testing-library/react";
import { OnlineGameSurface } from "./onlineGameSurface";
import { applyMove, freshGameState, type GameState } from "@/game/logic";
import {
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import type { PeerRoomState } from "@/hooks/usePeerRoom";

const mocks = vi.hoisted(() => ({
  usePeerRoom: vi.fn(),
  boardRenders: 0,
  playersPanelRenders: 0,
  reactionsRenders: 0,
  settingsSheetRenders: 0,
  preferencesSheetRenders: 0,
  helpDrawerRenders: 0,
}));

vi.mock("@/hooks/usePeerRoom", () => ({
  usePeerRoom: mocks.usePeerRoom,
}));
vi.mock("@/hooks/useGameStats", () => ({
  useGameStats: () => ({
    stats: {
      totalGames: 0,
      wins: 0,
      losses: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
      breakdown: {},
    },
    recordWin: vi.fn(),
    recordLoss: vi.fn(),
  }),
}));
vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({ count: null, refresh: () => {} }),
}));
vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

vi.mock("./board", async () => {
  const { memo } = await import("react");
  return {
    Board: memo(function Board() {
      mocks.boardRenders += 1;
      return null;
    }),
  };
});
vi.mock("./playersPanel", () => ({
  PlayersPanel: () => {
    mocks.playersPanelRenders += 1;
    return null;
  },
}));
vi.mock("./socialReactions", () => ({
  SocialReactions: () => {
    mocks.reactionsRenders += 1;
    return null;
  },
}));
vi.mock("@/components/lobby/playerSettingsSheet", () => ({
  SettingsSheet: () => {
    mocks.settingsSheetRenders += 1;
    return null;
  },
}));
vi.mock("@/components/lobby/preferencesSheet", () => ({
  PreferencesSheet: () => {
    mocks.preferencesSheetRenders += 1;
    return null;
  },
}));
vi.mock("./helpDrawer", () => ({
  HelpDrawer: () => {
    mocks.helpDrawerRenders += 1;
    return null;
  },
}));

let teardownEnvironment: (() => unknown) | undefined;

beforeAll(async () => {
  const env = await builtinEnvironments.jsdom.setup(globalThis, {});
  teardownEnvironment = () => env.teardown(globalThis);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  await teardownEnvironment?.();
});

beforeEach(() => {
  mocks.boardRenders = 0;
  mocks.playersPanelRenders = 0;
  mocks.reactionsRenders = 0;
  mocks.settingsSheetRenders = 0;
  mocks.preferencesSheetRenders = 0;
  mocks.helpDrawerRenders = 0;
});

afterEach(() => {
  cleanup();
});

function liveOnlineGame(): GameState {
  return {
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.ACTIVE,
    turnDurationMs: 10_000,
    turnTimeRemaining: 10_000,
    turnDeadlineAt: Date.now() + 10_000,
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
      gameState: liveOnlineGame(),
      ...stateOverrides,
    } as PeerRoomState,
    startAsHost: vi.fn(),
    startQuickMatch: vi.fn(),
    joinAsGuest: vi.fn(),
    sendMove: vi.fn(),
    sendReaction: vi.fn(),
    reaction: null,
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
    hostPaused: false,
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

const renders = () => ({
  board: mocks.boardRenders,
  panel: mocks.playersPanelRenders,
  reactions: mocks.reactionsRenders,
  settings: mocks.settingsSheetRenders,
  preferences: mocks.preferencesSheetRenders,
  help: mocks.helpDrawerRenders,
});

describe("OnlineGameSurface render work", () => {
  it("turn-clock ticks re-render only the countdown owner", () => {
    const peer = makePeer("host");
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );
    const before = renders();

    for (let tick = 1; tick <= 5; tick += 1) {
      peer.state = {
        ...peer.state,
        gameState: {
          ...peer.state.gameState,
          turnTimeRemaining: 10_000 - tick * 1_000,
        },
      };
      rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    }

    const after = renders();
    expect(after.board).toBe(before.board);
    expect(after.reactions).toBe(before.reactions);
    expect(after.settings).toBe(before.settings);
    expect(after.preferences).toBe(before.preferences);
    expect(after.help).toBe(before.help);
    expect(after.panel - before.panel).toBe(5);
  });

  it("a same-content room update skips every memoized child", () => {
    const peer = makePeer("guest");
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );
    const before = renders();

    for (let i = 0; i < 3; i += 1) {
      peer.state = { ...peer.state };
      rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);
    }

    const after = renders();
    expect(after.board).toBe(before.board);
    expect(after.reactions).toBe(before.reactions);
    expect(after.settings).toBe(before.settings);
    expect(after.preferences).toBe(before.preferences);
    expect(after.help).toBe(before.help);
  });

  it("a move re-renders the board and panel once, not the chrome", () => {
    const peer = makePeer("host");
    mocks.usePeerRoom.mockReturnValue(peer);
    const { rerender } = render(
      <OnlineGameSurface config={config} onExit={vi.fn()} />,
    );
    const before = renders();

    const moved = applyMove(peer.state.gameState, { from: null, to: 4 });
    expect(moved).not.toBeNull();
    peer.state = { ...peer.state, gameState: moved! };
    rerender(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    const after = renders();
    expect(after.board - before.board).toBe(1);
    expect(after.panel - before.panel).toBe(1);
    expect(after.reactions).toBe(before.reactions);
    expect(after.settings).toBe(before.settings);
    expect(after.preferences).toBe(before.preferences);
    expect(after.help).toBe(before.help);
  });
});
