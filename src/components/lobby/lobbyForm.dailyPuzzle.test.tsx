"@vitest-environment jsdom";

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  PlayerTypes,
  localIsoDate,
} from "@/game/constants";
import { freshGameState } from "@/game/logic";
import { LobbyForm } from "./lobbyForm";

const dailyPuzzleMock = vi.hoisted(() => vi.fn());
const solverReadyMock = vi.hoisted(() => ({ ready: true }));
const dailyShareImageMock = vi.hoisted(() => ({
  model: vi.fn(() => ({})),
  render: vi.fn(async (): Promise<Blob | null> => new Blob(["png"], { type: "image/png" })),
}));
const dailyLinkMock = vi.hoisted(() => ({
  position: vi.fn(),
  code: vi.fn(() => "vTEST"),
  shareUrl: vi.fn(
    (isoDate: string, origin: string, pathname: string) =>
      `${origin}${pathname}?puzzle=${encodeURIComponent(`v-${isoDate}`)}`,
  ),
}));

vi.mock("@/game/dailyPuzzle", () => ({ dailyPuzzleMoves: dailyPuzzleMock }));
vi.mock("@/hooks/useSolverReady", () => ({
  useSolverReady: () => solverReadyMock.ready,
}));
vi.mock("@/lib/dailyPuzzleLink", () => ({
  dailyPuzzlePosition: dailyLinkMock.position,
  dailyPuzzleCode: dailyLinkMock.code,
  dailyPuzzleShareUrl: dailyLinkMock.shareUrl,
}));
vi.mock("@/lib/dailyShareImage", () => ({
  dailyShareImageModel: dailyShareImageMock.model,
  renderDailyShareImagePng: dailyShareImageMock.render,
}));

const stubNavigator = (values: Record<string, unknown>) => {
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(window.navigator, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
};

const stubObjectUrl = () => {
  const createObjectURL = vi.fn(() => "blob:daily-image");
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    value: createObjectURL,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    value: revokeObjectURL,
    configurable: true,
    writable: true,
  });
  return { createObjectURL, revokeObjectURL };
};

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

beforeEach(() => {
  window.localStorage.clear();
  solverReadyMock.ready = true;
  dailyPuzzleMock.mockReset();
  dailyPuzzleMock.mockReturnValue([{ from: null, to: 4 }]);
  dailyShareImageMock.model.mockClear();
  dailyShareImageMock.render.mockReset();
  dailyShareImageMock.render.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  dailyLinkMock.position.mockReset();
  dailyLinkMock.position.mockReturnValue(freshGameState());
  dailyLinkMock.code.mockClear();
  dailyLinkMock.shareUrl.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const key of ["share", "canShare", "clipboard"]) {
    Reflect.deleteProperty(window.navigator, key);
  }
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("LobbyForm daily puzzle", () => {
  it("renders the daily row only in vs Computer mode", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Daily puzzle" })).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "vs Friend" }));
    expect(screen.queryByRole("button", { name: "Daily puzzle" })).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "vs Computer" }));
    expect(screen.getByRole("button", { name: "Daily puzzle" })).toBeTruthy();
  });

  it("starts an untimed daily puzzle with the pinned payload", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));

    expect(dailyPuzzleMock).toHaveBeenCalledWith(localIsoDate());
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_COMPUTER,
        variant: GameVariants.VANISH,
        challenge: true,
        dailyPuzzle: true,
        aiDifficulty: AI_Difficulty.MASTER,
        opponentType: PlayerTypes.COMPUTER,
        turnDurationMs: null,
        onlineRoomId: "",
      }),
    );
  });

  it("shows unavailable and does not start when no puzzle exists", () => {
    dailyPuzzleMock.mockReturnValueOnce(null);
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));

    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe(
      "Today's puzzle isn't available right now.",
    );
  });

  it("disables daily controls while the solver is not ready", () => {
    solverReadyMock.ready = false;
    render(<LobbyForm onStart={vi.fn()} />);

    expect(
      (screen.getByRole("button", { name: "Daily puzzle" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Share today's puzzle" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Share puzzle image" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Preparing today's puzzle…");
  });

  it("keeps the daily share control beside the daily journey row", () => {
    render(<LobbyForm onStart={vi.fn()} />);

    const playFriend = screen.getByRole("button", { name: "Play a friend" });
    const daily = screen.getByRole("button", { name: "Daily puzzle" });
    const share = screen.getByRole("button", { name: "Share today's puzzle" });

    expect(playFriend.compareDocumentPosition(daily) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(share).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Daily puzzle" })).toHaveLength(1);
  });

  it("surfaces the same name error as the Master Challenge row", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit your player settings" }));
    const dialog = screen.getByRole("dialog", { name: "Players" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Your name" }), {
      target: { value: "a" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    const expected =
      "Enter a valid name (2-20 characters, no control characters).";

    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));
    expect(screen.getByRole("alert").textContent).toBe(expected);
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(screen.getByRole("button", { name: "Master Challenge" }));
    expect(screen.getByRole("alert").textContent).toBe(expected);
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe("LobbyForm daily image share", () => {
  it("shares the rendered board image together with the puzzle link", async () => {
    const today = localIsoDate();
    const share = vi.fn(async (_payload: unknown) => undefined);
    stubNavigator({ share, canShare: vi.fn(() => true) });
    render(<LobbyForm onStart={vi.fn()} />);

    const button = screen.getByRole("button", {
      name: "Share puzzle image",
    });
    expect(button).toBeTruthy();
    fireEvent.click(button);

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(dailyShareImageMock.model).toHaveBeenCalledWith(
      expect.objectContaining({ board: expect.any(Array) }),
      today,
    );
    expect(dailyShareImageMock.render).toHaveBeenCalledTimes(1);
    const payload = share.mock.calls[0][0] as {
      files: File[];
      title: string;
      text: string;
      url: string;
    };
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0].name).toBe(`daily-puzzle-${today}.png`);
    expect(payload.files[0].type).toBe("image/png");
    expect(payload.title).toBe("Tic Tac Toe — daily puzzle");
    expect(payload.text).toContain(today);
    expect(payload.url).toContain("?puzzle=");
  });

  it("downloads the image and copies the link when file sharing is unavailable", async () => {
    const today = localIsoDate();
    const writeText = vi.fn(async (_text: string) => undefined);
    const { createObjectURL, revokeObjectURL } = stubObjectUrl();
    let downloaded: string | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    stubNavigator({ clipboard: { writeText } });
    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Share puzzle image" }),
    );

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(downloaded).toBe(`daily-puzzle-${today}.png`);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:daily-image");
    expect(writeText.mock.calls[0][0]).toContain("?puzzle=");
    expect(await screen.findByText("Copied")).toBeTruthy();
  });

  it("shows the calm failure message and keeps the daily row usable when rendering fails", async () => {
    dailyShareImageMock.render.mockResolvedValueOnce(null);
    stubNavigator({ share: vi.fn(async () => undefined), canShare: vi.fn(() => true) });
    render(<LobbyForm onStart={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Share puzzle image" }),
    );

    expect(await screen.findByText("Couldn't create the puzzle image.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Daily puzzle" })).toBeTruthy();
  });
});
