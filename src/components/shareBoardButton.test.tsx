"@vitest-environment jsdom";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import { applyMove, createInitialGameState, type GameState } from "@/game/logic";
import { solve } from "@/game/solver";
import { setLocale } from "@/i18n/language";
import { ShareBoardButton } from "./shareBoardButton";

const { shareCardBlob } = vi.hoisted(() => ({ shareCardBlob: vi.fn() }));
vi.mock("@/lib/shareCard", () => ({ shareCardBlob }));

const pngBlob = () => new Blob(["png"], { type: "image/png" });

const setShare = (share: unknown) => {
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
    writable: true,
  });
};

const clicked = { anchor: null as HTMLAnchorElement | null };

beforeAll(() => {
  solve(GameVariants.VANISH);
});

beforeEach(() => {
  shareCardBlob.mockReset();
  shareCardBlob.mockResolvedValue(pngBlob());
  setShare(undefined);
  clicked.anchor = null;
  Object.defineProperty(URL, "createObjectURL", {
    value: vi.fn(() => "blob:card"),
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    value: vi.fn(),
    configurable: true,
    writable: true,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.anchor = this;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { canShare?: unknown }).canShare;
  setLocale("en");
});

const state = (): GameState => {
  let current = createInitialGameState(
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
  for (const cell of [1, 0, 3, 2]) {
    const next = applyMove(current, { from: null, to: cell });
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const renderButton = (
  props?: Partial<{
    state: GameState | null;
    headline: string;
    url: string;
    shareTitle: string;
  }>,
) => {
  const resolvedState = props && "state" in props ? props.state : state();
  return {
    state: resolvedState,
    ...render(
      <ShareBoardButton
        state={resolvedState}
        headline={props?.headline ?? "Ada wins!"}
        url={props?.url ?? "https://example.com/?puzzle=vABC"}
        shareTitle={props?.shareTitle}
      />,
    ),
  };
};

describe("ShareBoardButton", () => {
  it("renders nothing without a state", () => {
    const { container } = renderButton({ state: null });
    expect(container.innerHTML).toBe("");
  });

  it("renders for a finished board the puzzle encoder rejects", () => {
    const finished: GameState = {
      ...state(),
      winner: PlayerSymbol.X,
      winningCombination: [0, 1, 2],
      gameStatus: GameStatus.COMPLETED,
    };
    renderButton({ state: finished });
    expect(screen.getByRole("button", { name: "Download board" })).toBeTruthy();
  });

  it("click triggers share/download path with a PNG file", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Share board" }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const payload = share.mock.calls[0][0] as {
      files: File[];
      title: string;
      text: string;
      url: string;
    };
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0]).toBeInstanceOf(File);
    expect(payload.files[0].type).toBe("image/png");
    expect(payload.title).toBe("Tic Tac Toe Disappear");
    expect(payload.text).toBe("Ada wins!");
    expect(payload.url).toBe("https://example.com/?puzzle=vABC");
    expect(shareCardBlob).toHaveBeenCalledWith(
      expect.objectContaining({ board: expect.any(Array) }),
      {
        headline: "Ada wins!",
        url: "https://example.com/?puzzle=vABC",
        appName: "Tic Tac Toe Disappear",
      },
    );
  });

  it("sends the supplied share title in the share payload", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    renderButton({ shareTitle: "Tic Tac Toe — daily puzzle" });
    fireEvent.click(screen.getByRole("button", { name: "Share board" }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect((share.mock.calls[0][0] as { title: string }).title).toBe(
      "Tic Tac Toe — daily puzzle",
    );
  });

  it("asks canShare about the PNG file before sharing", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn(() => true);
    setShare(share);
    Object.defineProperty(navigator, "canShare", {
      value: canShare,
      configurable: true,
      writable: true,
    });
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Share board" }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(canShare).toHaveBeenCalledWith({ files: [expect.any(File)] });
  });

  it("downloads instead of sharing when the browser refuses file shares", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn(() => false);
    setShare(share);
    Object.defineProperty(navigator, "canShare", {
      value: canShare,
      configurable: true,
      writable: true,
    });
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Download board" }));

    await waitFor(() => expect(clicked.anchor).not.toBeNull());
    expect(share).not.toHaveBeenCalled();
    expect(canShare).toHaveBeenCalledWith({ files: [expect.any(File)] });
  });

  it("downloads the card when the browser cannot share", async () => {
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Download board" }));
    await waitFor(() => expect(clicked.anchor).not.toBeNull());
    expect(clicked.anchor?.download).toBe("tic-tac-toe-board.png");
  });

  it("AbortError from navigator.share leaves no failure status", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("Share dismissed", "AbortError"));
    setShare(share);
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Share board" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Couldn't share the board. Try downloading it instead.")).toBeNull();
    expect(clicked.anchor).toBeNull();
  });

  it("a non-abort share failure shows the localized failure status", async () => {
    shareCardBlob.mockRejectedValue(new Error("no canvas"));
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Download board" }));
    expect(
      await screen.findByText("Couldn't share the board. Try downloading it instead."),
    ).toBeTruthy();
  });

  it("busy-click guard prevents a second concurrent share", async () => {
    let resolveBlob!: (blob: Blob) => void;
    shareCardBlob.mockImplementation(
      () =>
        new Promise<Blob>((resolve) => {
          resolveBlob = resolve;
        }),
    );
    renderButton();
    const button = screen.getByRole("button", { name: "Download board" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(shareCardBlob).toHaveBeenCalledTimes(1);
    resolveBlob(pngBlob());
    await waitFor(() => expect(clicked.anchor).not.toBeNull());
  });
});
