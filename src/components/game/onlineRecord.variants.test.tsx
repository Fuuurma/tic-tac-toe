"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { OnlineGameSurface } from "./onlineGameSurface";
import { freshGameState, type GameState } from "@/game/logic";
import {
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  SymbolShape,
  type GameVariant,
  type PlayerSymbol as PlayerSymbolType,
} from "@/game/constants";
import type { PeerRoomState } from "@/hooks/usePeerRoom";
import type { GameStats } from "@/hooks/useGameStats";

const mocks = vi.hoisted(() => ({
  usePeerRoom: vi.fn(),
  useGameStats: vi.fn(),
  recordWin: vi.fn(),
  recordLoss: vi.fn(),
  playerCount: null as { players: number; waiting: number } | null,
}));

vi.mock("@/hooks/usePeerRoom", () => ({
  usePeerRoom: mocks.usePeerRoom,
}));
vi.mock("@/hooks/useGameStats", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/hooks/useGameStats")>();
  return { ...actual, useGameStats: mocks.useGameStats };
});
vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));
vi.mock("@/hooks/usePlayerCount", () => ({
  usePlayerCount: () => ({ count: mocks.playerCount, refresh: () => {} }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const FIXTURE_STATS: GameStats = {
  totalGames: 4,
  wins: 3,
  losses: 1,
  currentWinStreak: 1,
  bestWinStreak: 5,
  breakdown: { [GameModes.ONLINE]: { wins: 3, losses: 1 } },
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.recordWin.mockClear();
  mocks.recordLoss.mockClear();
  mocks.useGameStats.mockReturnValue({
    stats: FIXTURE_STATS,
    recordWin: mocks.recordWin,
    recordLoss: mocks.recordLoss,
  });
});

afterEach(() => {
  mocks.playerCount = null;
  cleanup();
});

function liveOnlineGame(): GameState {
  return {
    ...freshGameState(),
    gameMode: GameModes.ONLINE,
    gameStatus: GameStatus.ACTIVE,
    moveCount: 3,
  };
}

function finishedOnlineGame(
  variant?: GameVariant,
  winner: PlayerSymbolType = PlayerSymbol.X,
): GameState {
  return {
    ...liveOnlineGame(),
    gameStatus: GameStatus.COMPLETED,
    winner,
    moveCount: 5,
    ...(variant ? { variant } : {}),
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

describe("OnlineGameSurface rule attribution", () => {
  it("records an online win with the rule it was played under", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { gameState: finishedOnlineGame(GameVariants.MOVE) }),
    );
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(mocks.recordWin).toHaveBeenCalledWith({
      gameMode: GameModes.ONLINE,
      variant: GameVariants.MOVE,
    });
    expect(mocks.recordLoss).not.toHaveBeenCalled();
  });

  it("records an online loss with the same rule", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", {
        gameState: finishedOnlineGame(GameVariants.SLIDE, PlayerSymbol.O),
      }),
    );
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(mocks.recordLoss).toHaveBeenCalledWith({
      gameMode: GameModes.ONLINE,
      variant: GameVariants.SLIDE,
    });
    expect(mocks.recordWin).not.toHaveBeenCalled();
  });

  it("defaults a state without an explicit rule to Vanish", () => {
    mocks.usePeerRoom.mockReturnValue(
      makePeer("host", { gameState: finishedOnlineGame() }),
    );
    render(<OnlineGameSurface config={config} onExit={vi.fn()} />);

    expect(mocks.recordWin).toHaveBeenCalledWith({
      gameMode: GameModes.ONLINE,
      variant: GameVariants.VANISH,
    });
  });
});
