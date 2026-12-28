"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { PlayLinkOffer } from "./playLinkOffer";
import {
  decodeMoveLink,
  encodeMoveLink,
  type MoveLink,
} from "@/lib/moveLink";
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
} from "@/game/constants";
import {
  createInitialGameState,
  makeMove,
  type GameState,
  type Move,
} from "@/game/logic";
import { saveHostSnapshot } from "@/lib/hostSnapshot";
import { saveLocalGameSnapshot } from "@/lib/localGameSnapshot";
import {
  ONLINE_SESSION_VERSION,
  writeOnlineSession,
} from "@/lib/onlineSession";
import { useLocalGame } from "@/hooks/useLocalGame";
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

vi.mock("@/components/game/onlineGameSurface", () => ({
  OnlineGameSurface: ({ onExit }: { onExit: () => void }) => (
    <button type="button" onClick={onExit}>Exit online game</button>
  ),
}));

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

const { default: App } = await import("../../App");

const place = (to: number): Move => ({ from: null, to });

const SHARED_MOVES: Move[] = [
  place(0),
  place(4),
  place(8),
  place(2),
  place(6),
];

const WIN_IN_ONE_MOVES: Move[] = [
  place(0),
  place(3),
  place(1),
  place(4),
];

const SHARED_CODE = encodeMoveLink(GameVariants.VANISH, SHARED_MOVES);
const WIN_IN_ONE_CODE = encodeMoveLink(GameVariants.VANISH, WIN_IN_ONE_MOVES);

const openAt = (search: string) => {
  window.history.replaceState({}, "", `/${search}`);
};

const lastPlayLink = (onPlay: ReturnType<typeof vi.fn>): MoveLink =>
  onPlay.mock.calls[0][0] as MoveLink;

const activeFriendState = (): GameState => {
  const state = createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant: GameVariants.VANISH,
      playerXName: "Ada",
      playerOName: "Bob",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      turnDurationMs: null,
    },
    0,
  );
  const next = makeMove(state, 0);
  if (!next) throw new Error("fixture move rejected");
  return next;
};

const localSetup = (): GameSetup => ({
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

const seedLocalResume = () => {
  saveLocalGameSnapshot({
    version: 1,
    savedAtIso: localIsoDate(),
    setup: localSetup(),
    humanSymbol: PlayerSymbol.X,
    gameState: activeFriendState(),
  });
};

const seedOnlineResume = () => {
  writeOnlineSession({
    version: ONLINE_SESSION_VERSION,
    roomId: "ROOM42",
    role: "guest",
    onlineAction: "join",
    displayName: "Ada",
    color: Color.BLUE,
    playerShape: SymbolShape.X,
    resultRecorded: false,
  });
};

const seedHostResume = () => {
  saveHostSnapshot({
    version: 1,
    roomId: "ROOM42",
    hostSymbol: PlayerSymbol.X,
    gameState: activeFriendState(),
  });
};

const preferShapes = (playerShape: SymbolShape, opponentShape: SymbolShape) => {
  window.localStorage.setItem(
    "tic-tac-toe:preferences",
    JSON.stringify({ playerShape, opponentShape }),
  );
};

const expectLobbyOffer = () => {
  expect(
    screen.getByRole("button", { name: "Continue this game" }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Get started" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Exit/ })).toBeNull();
};

describe("PlayLinkOffer", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    window.history.replaceState({}, "", "/");
  });

  it("renders nothing when no play param is present", () => {
    openAt("?room=abc&puzzle=ignored");
    const { container } = render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  it("offers the shared game with one clear action", () => {
    openAt(`?play=${SHARED_CODE}`);
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText("Shared game")).toBeTruthy();
    expect(screen.getByText(/Vanish.*on this device/)).toBeTruthy();
    expect(screen.getByText(/O is to move/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continue this game" }),
    ).toBeTruthy();
  });

  it("names the side to move for either parity of the move list", () => {
    openAt(`?play=${encodeMoveLink(GameVariants.VANISH, SHARED_MOVES.slice(0, 4))}`);
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText(/X is to move/)).toBeTruthy();
  });

  it("hands the decoded link to onPlay so the game starts from the shared moves", () => {
    const onPlay = vi.fn();
    openAt(`?play=${SHARED_CODE}`);
    render(<PlayLinkOffer onPlay={onPlay} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue this game" }),
    );

    expect(onPlay).toHaveBeenCalledTimes(1);
    const link = lastPlayLink(onPlay);
    expect(link.variant).toBe(GameVariants.VANISH);
    expect(link.moves).toEqual(SHARED_MOVES);
    expect(link.state.currentPlayer).toBe(PlayerSymbol.O);
    expect(link.state.moveCount).toBe(SHARED_MOVES.length);
    expect(link.state.board[0]).toBe(PlayerSymbol.X);
    expect(link.state.board[4]).toBe(PlayerSymbol.O);
    expect(link.state.board[6]).toBe(PlayerSymbol.X);
  });

  it("keeps other params working next to a valid play link", () => {
    openAt(`?room=roomcode123&play=${SHARED_CODE}&x=1`);
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText("Shared game")).toBeTruthy();
  });

  it("shows a calm note and no action for an invalid code", () => {
    const onPlay = vi.fn();
    openAt("?play=not-a-real-code");
    render(<PlayLinkOffer onPlay={onPlay} />);

    expect(screen.getByText(/game link isn't valid/i)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Continue this game" }),
    ).toBeNull();
    expect(onPlay).not.toHaveBeenCalled();
  });

  it("treats a truncated code as invalid without throwing", () => {
    openAt(`?play=${SHARED_CODE.slice(0, -1)}`);
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText(/game link isn't valid/i)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Continue this game" }),
    ).toBeNull();
  });

  it("follows the active locale for the offer and the invalid-code note", () => {
    setLocale("es");
    openAt(`?play=${SHARED_CODE}`);
    const { unmount } = render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText("Partida compartida")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Continuar la partida" }),
    ).toBeTruthy();
    unmount();

    openAt("?play=not-a-real-code");
    render(<PlayLinkOffer onPlay={vi.fn()} />);
    expect(screen.getByText(/enlace de partida no es válido/i)).toBeTruthy();
    expect(screen.getByText(/iniciar una partida nueva/)).toBeTruthy();
  });

  it("keeps a seeded pass-and-play game two-human across Play again", () => {
    const link = decodeMoveLink(SHARED_CODE);
    if (link === null) throw new Error("fixture link did not decode");
    const { result } = renderHook(() =>
      useLocalGame({
        gameMode: GameModes.VS_FRIEND,
        playerName: "Ada",
        opponentName: "Player 2",
        playerColor: Color.BLUE,
        opponentColor: Color.RED,
        playerShape: SymbolShape.X,
        opponentShape: SymbolShape.O,
        aiDifficulty: AI_Difficulty.EASY,
        opponentType: PlayerTypes.HUMAN,
        variant: GameVariants.VANISH,
        turnDurationMs: null,
        seeded: link.state,
      }),
    );

    expect(result.current.gameState.moveCount).toBe(SHARED_MOVES.length);
    expect(result.current.gameState.players[PlayerSymbol.O].username).toBe("Ada");
    expect(result.current.gameState.players[PlayerSymbol.X].username).toBe("Player 2");

    act(() => {
      result.current.handleReset();
    });

    expect(result.current.gameState.moveCount).toBe(SHARED_MOVES.length);
    expect(result.current.gameState.currentPlayer).toBe(PlayerSymbol.O);
    expect(result.current.gameState.players[PlayerSymbol.X].type).toBe(PlayerTypes.HUMAN);
    expect(result.current.gameState.players[PlayerSymbol.O].type).toBe(PlayerTypes.HUMAN);
    expect(result.current.gameState.players[PlayerSymbol.O].username).toBe("Ada");
    expect(result.current.gameState.players[PlayerSymbol.X].username).toBe("Player 2");
  });
});

describe("play link in the app", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    setLocale("en");
    window.history.replaceState({}, "", "/");
  });

  it("opens the lobby offer instead of onboarding for a first-run recipient", () => {
    openAt(`?play=${SHARED_CODE}`);
    render(<App />);
    expectLobbyOffer();
  });

  it("opens the lobby offer instead of resuming a local round", () => {
    seedLocalResume();
    openAt(`?play=${SHARED_CODE}`);
    render(<App />);
    expectLobbyOffer();
  });

  it("opens the lobby offer instead of resuming an online guest session", () => {
    seedOnlineResume();
    openAt(`?play=${SHARED_CODE}`);
    render(<App />);
    expectLobbyOffer();
  });

  it("opens the lobby offer instead of resuming an online host snapshot", () => {
    seedHostResume();
    openAt(`?play=${SHARED_CODE}`);
    render(<App />);
    expectLobbyOffer();
  });

  it("shows the invalid-code note and the usable lobby to a first-run recipient", () => {
    openAt("?play=not-a-real-code");
    render(<App />);

    expect(screen.getByText(/game link isn't valid/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start Game" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Get started" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Continue this game" }),
    ).toBeNull();
  });

  it("lets a returning player start a normal game with a truncated link", async () => {
    preferShapes(SymbolShape.X, SymbolShape.O);
    openAt(`?play=${SHARED_CODE.slice(0, -1)}`);
    render(<App />);

    const invalidNotice = screen.getByText(/game link isn't valid/i);
    expect(invalidNotice.closest("[role='status']")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(screen.getAllByRole("button", { name: /empty/ })).toHaveLength(9);
  });

  it("starts the decoded pass-and-play position when the offer is accepted", async () => {
    preferShapes(SymbolShape.O, SymbolShape.X);
    openAt(`?play=${SHARED_CODE}`);
    render(<App />);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue this game" }),
    );
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(
      screen.getByRole("button", { name: /Row 1 column 1, occupied by X/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Row 1 column 3, occupied by O/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Row 3 column 1, occupied by X/ }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Row 1 column 2, empty" }),
    );
    expect(
      screen.getByRole("button", { name: /Row 1 column 2, occupied by O/ }),
    ).toBeTruthy();
  });

  it("finishes as a shared game without puzzle-duel chrome and Play again restores the position", async () => {
    preferShapes(SymbolShape.X, SymbolShape.O);
    openAt(`?play=${WIN_IN_ONE_CODE}`);
    render(<App />);

    fireEvent.click(
      screen.getByRole("button", { name: "Continue this game" }),
    );
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Row 1 column 3, empty" }),
    );

    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Challenge a friend" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    expect(
      screen.getByRole("button", { name: "Row 1 column 3, empty" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Row 1 column 1, occupied by X/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Row 2 column 1, occupied by O/ }),
    ).toBeTruthy();
  });
});
