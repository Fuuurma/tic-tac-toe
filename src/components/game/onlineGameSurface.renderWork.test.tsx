// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { OnlineGameSurface } from "./onlineGameSurface";
import { freshGameState, type GameState } from "@/game/logic";
import {
	Color,
	GameModes,
	GameStatus,
	GameVariants,
	PlayerSymbol,
	SymbolShape,
} from "@/game/constants";
import type { PeerRoomState } from "@/hooks/usePeerRoom";
import { shiftTargets } from "@/lib/moveSelection";

const boardMock = vi.hoisted(() => ({
	renders: 0,
	lastProps: null as Record<string, unknown> | null,
}));

vi.mock("./board", async () => {
	const { memo } = await import("react");
	return {
		Board: memo(function Board(props: Record<string, unknown>) {
			boardMock.renders += 1;
			boardMock.lastProps = props;
			return null;
		}),
	};
});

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
vi.mock("./socialReactions", () => ({
	SocialReactions: () => null,
}));
vi.mock("@/hooks/usePlayerCount", () => ({
	usePlayerCount: () => ({ count: null, refresh: () => {} }),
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

class ResizeObserverStub {
	observe() {}
	unobserve() {}
	disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const stableActions = {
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
	sendReaction: vi.fn(),
};

function makePeerFrame(gameState: GameState) {
	return {
		state: {
			role: "guest",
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
			gameState,
		} as unknown as PeerRoomState,
		...stableActions,
		paused: false,
		hostPaused: false,
		reaction: null,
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
const onExit = vi.fn();

function smallGame(): GameState {
	return {
		...freshGameState(),
		gameMode: GameModes.ONLINE,
		gameStatus: GameStatus.ACTIVE,
		currentPlayer: PlayerSymbol.X,
	};
}

function slideGame(): GameState {
	const fresh = freshGameState();
	const board = Array<GameState["board"][number]>(9).fill(null);
	board[0] = PlayerSymbol.O;
	board[4] = PlayerSymbol.X;
	return {
		...fresh,
		variant: GameVariants.SLIDE,
		gameMode: GameModes.ONLINE,
		gameStatus: GameStatus.ACTIVE,
		currentPlayer: PlayerSymbol.O,
		board,
		moves: {
			[PlayerSymbol.X]: [4],
			[PlayerSymbol.O]: Array.from({ length: fresh.maxMoves }, (_, i) => i),
		},
		moveCount: fresh.maxMoves + 1,
	};
}

beforeEach(() => {
	boardMock.renders = 0;
	boardMock.lastProps = null;
	window.sessionStorage.clear();
});

afterEach(() => {
	cleanup();
});

describe("OnlineGameSurface render work", () => {
	it("does not re-render the board for unchanged room updates and renders exactly once for a move", () => {
		const gameState = smallGame();
		mocks.usePeerRoom.mockImplementation(() => makePeerFrame(gameState));
		const { rerender } = render(
			<OnlineGameSurface config={config} onExit={onExit} />,
		);
		const baseline = boardMock.renders;
		expect(baseline).toBeGreaterThan(0);

		for (let i = 0; i < 3; i++) {
			rerender(<OnlineGameSurface config={config} onExit={onExit} />);
		}
		expect(boardMock.renders).toBe(baseline);

		const movedBoard = [...gameState.board];
		movedBoard[4] = PlayerSymbol.X;
		const moved: GameState = {
			...gameState,
			board: movedBoard,
			currentPlayer: PlayerSymbol.O,
			moveCount: gameState.moveCount + 1,
		};
		mocks.usePeerRoom.mockImplementation(() => makePeerFrame(moved));
		rerender(<OnlineGameSurface config={config} onExit={onExit} />);
		expect(boardMock.renders).toBe(baseline + 1);
		expect(boardMock.lastProps?.board).toBe(movedBoard);
	});

	it("keeps slide selection derivations stable across unchanged updates on a late-game board", () => {
		const gameState = slideGame();
		mocks.usePeerRoom.mockImplementation(() => makePeerFrame(gameState));
		const { rerender } = render(
			<OnlineGameSurface config={config} onExit={onExit} />,
		);

		rerender(<OnlineGameSurface config={config} onExit={onExit} />);
		const settledRenders = boardMock.renders;

		const onCellClick = boardMock.lastProps?.onCellClick as (
			index: number,
		) => void;
		act(() => {
			onCellClick(0);
		});
		expect(boardMock.lastProps?.selectedIndex).toBe(0);
		expect(boardMock.lastProps?.targetIndices).toEqual(
			shiftTargets(gameState, 0),
		);
		const pickedRenders = boardMock.renders;
		const pickedTargets = boardMock.lastProps?.targetIndices;

		for (let i = 0; i < 3; i++) {
			rerender(<OnlineGameSurface config={config} onExit={onExit} />);
		}
		expect(boardMock.renders).toBe(pickedRenders);
		expect(boardMock.renders).toBeGreaterThan(settledRenders);
		expect(boardMock.lastProps?.targetIndices).toBe(pickedTargets);
	});
});
