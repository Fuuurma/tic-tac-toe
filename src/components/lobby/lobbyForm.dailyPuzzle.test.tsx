"@vitest-environment jsdom";

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  PlayerTypes,
  localIsoDate,
} from "@/game/constants";
import { LobbyForm } from "./lobbyForm";

const dailyPuzzleMock = vi.hoisted(() => vi.fn());

vi.mock("@/game/dailyPuzzle", () => ({ dailyPuzzleMoves: dailyPuzzleMock }));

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
  dailyPuzzleMock.mockReset();
  dailyPuzzleMock.mockReturnValue([{ from: null, to: 4 }]);
});

afterEach(cleanup);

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

  it("falls back to a plain Master Challenge when no puzzle can be generated", () => {
    dailyPuzzleMock.mockReturnValueOnce(null);
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "Daily puzzle" }));

    expect(onStart).toHaveBeenCalledTimes(1);
    const payload = onStart.mock.calls[0][0];
    expect(payload).toEqual(
      expect.objectContaining({
        gameMode: GameModes.VS_COMPUTER,
        variant: GameVariants.VANISH,
        challenge: true,
        aiDifficulty: AI_Difficulty.MASTER,
        opponentType: PlayerTypes.COMPUTER,
        onlineRoomId: "",
      }),
    );
    expect(payload.dailyPuzzle).toBeUndefined();
    expect(payload.turnDurationMs).not.toBeNull();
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
