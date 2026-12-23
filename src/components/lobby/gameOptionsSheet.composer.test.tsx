"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  GameModes,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import { applyMove, createInitialGameState, type GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { readySolution } from "@/game/solver";
import { readChallengeLink } from "@/lib/challengeLink";
import { LobbyForm } from "./lobbyForm";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (navigator as { clipboard?: unknown }).clipboard;
  window.history.replaceState({}, "", "/");
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

const submitLobby = (container: HTMLElement) => {
  const form = container.querySelector("form");
  if (!form) throw new Error("lobby form not rendered");
  fireEvent.submit(form);
};

const openOptions = () => {
  fireEvent.click(screen.getByRole("button", { name: "Game options" }));
};

const sheet = () => within(screen.getByRole("dialog"));

const cell = (index: number) =>
  sheet().getByRole("button", {
    name: new RegExp(`Row ${Math.floor(index / 3) + 1} column ${(index % 3) + 1},`),
  });

const place = (...indices: number[]) => {
  for (const index of indices) fireEvent.click(cell(index));
};

const openComposer = () => {
  openOptions();
  fireEvent.click(sheet().getByRole("button", { name: "Create challenge" }));
};

const composerStatus = () => sheet().getByRole("status");

const copyButton = () =>
  sheet().queryByRole("button", { name: "Copy challenge link" });

const draftState = (cells: readonly number[]): GameState => {
  let state = createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant: GameVariants.VANISH,
      playerXName: "You",
      playerOName: "Opponent",
      playerColor: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
      opponentColor: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.HUMAN,
      turnDurationMs: null,
    },
    0,
  );
  for (const index of cells) {
    const next = applyMove(state, { from: null, to: index }, 0);
    if (!next) throw new Error(`illegal fixture move ${index}`);
    state = next;
  }
  return state;
};

const stubClipboard = (writeText: ReturnType<typeof vi.fn>) => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
};

describe("Game options challenge composer", () => {
  it("does no solver work when ordinary game options open", () => {
    expect(readySolution(GameVariants.VANISH)).toBeNull();
    render(<LobbyForm onStart={vi.fn()} />);
    openOptions();
    fireEvent.click(sheet().getByRole("radio", { name: "Move" }));
    fireEvent.click(sheet().getByRole("radio", { name: "Slide" }));
    fireEvent.click(sheet().getByRole("radio", { name: "Vanish" }));
    fireEvent.click(sheet().getByRole("radio", { name: "20 seconds" }));
    expect(readySolution(GameVariants.VANISH)).toBeNull();
  });

  it("offers Create challenge only for Vanish, focuses its heading, and restores focus on Back", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openOptions();
    expect(sheet().getByRole("button", { name: "Create challenge" })).toBeTruthy();
    expect(sheet().queryByRole("button", { name: /^Practice / })).toBeNull();

    fireEvent.click(sheet().getByRole("radio", { name: "Move" }));
    expect(sheet().getByRole("button", { name: "Practice Move" })).toBeTruthy();
    expect(sheet().queryByRole("button", { name: "Create challenge" })).toBeNull();

    fireEvent.click(sheet().getByRole("radio", { name: "Slide" }));
    expect(sheet().getByRole("button", { name: "Practice Slide" })).toBeTruthy();
    expect(sheet().queryByRole("button", { name: "Create challenge" })).toBeNull();

    fireEvent.click(sheet().getByRole("radio", { name: "Vanish" }));
    fireEvent.click(sheet().getByRole("button", { name: "Create challenge" }));
    expect(document.activeElement).toBe(
      sheet().getByRole("heading", { name: "Create a challenge" }),
    );
    expect(sheet().queryByRole("radio", { name: "Vanish" })).toBeNull();

    fireEvent.click(sheet().getByRole("button", { name: "Back to options" }));
    expect(document.activeElement).toBe(
      sheet().getByRole("button", { name: "Create challenge" }),
    );
    expect(
      sheet().getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("gates sharing on encodePuzzle and copies an origin and pathname puzzle URL for O and X", async () => {
    const onStart = vi.fn();
    window.history.replaceState({}, "", "/play/?room=old#frag");
    render(<LobbyForm onStart={onStart} />);
    openComposer();

    expect(sheet().getByText("X to move")).toBeTruthy();
    expect(composerStatus().textContent).toContain(
      "Place marks to build a position.",
    );
    expect(copyButton()).toBeNull();

    fireEvent.click(cell(1));
    expect(sheet().getByText("O to move")).toBeTruthy();
    expect(composerStatus().textContent).toContain("No forced win for O.");
    expect(copyButton()).toBeNull();

    place(0, 3);
    expect(composerStatus().textContent).toContain("Forced win for O.");
    const writeText = vi.fn(async (_link: string) => {});
    stubClipboard(writeText);
    fireEvent.click(copyButton()!);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));

    const oUrl = String(writeText.mock.calls[0][0]);
    const oExpected = draftState([1, 0, 3]);
    expect(oUrl).toBe(
      `${window.location.origin}/play/?puzzle=${encodePuzzle(oExpected)}`,
    );
    const oParsed = new URL(oUrl);
    expect(oParsed.pathname).toBe("/play/");
    expect(oParsed.hash).toBe("");
    expect([...oParsed.searchParams.keys()]).toEqual(["puzzle"]);
    const oLink = readChallengeLink(oParsed.search);
    expect(oLink.kind).toBe("ready");
    if (oLink.kind !== "ready") return;
    expect(oLink.state.currentPlayer).toBe(PlayerSymbol.O);
    expect(oLink.state.board).toEqual(oExpected.board);
    expect(oLink.state.moves).toEqual(oExpected.moves);
    expect(oLink.state.nextToRemove).toEqual(oExpected.nextToRemove);
    await waitFor(() =>
      expect(composerStatus().textContent).toContain("Challenge link copied."),
    );

    fireEvent.click(cell(2));
    expect(composerStatus().textContent).toContain("Forced win for X.");
    expect(composerStatus().textContent).not.toContain("Challenge link copied.");
    fireEvent.click(copyButton()!);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));

    const xUrl = String(writeText.mock.calls[1][0]);
    const xExpected = draftState([1, 0, 3, 2]);
    expect(xUrl).toBe(
      `${window.location.origin}/play/?puzzle=${encodePuzzle(xExpected)}`,
    );
    const xLink = readChallengeLink(new URL(xUrl).search);
    expect(xLink.kind).toBe("ready");
    if (xLink.kind !== "ready") return;
    expect(xLink.state.currentPlayer).toBe(PlayerSymbol.X);
    expect(xLink.state.board).toEqual(xExpected.board);
    expect(xLink.state.moves).toEqual(xExpected.moves);
    expect(xLink.state.nextToRemove).toEqual(xExpected.nextToRemove);
    await waitFor(() =>
      expect(composerStatus().textContent).toContain("Challenge link copied."),
    );

    fireEvent.click(sheet().getByRole("button", { name: "Undo" }));
    expect(composerStatus().textContent).toContain("Forced win for O.");
    expect(composerStatus().textContent).not.toContain("Challenge link copied.");
    expect(onStart).not.toHaveBeenCalled();
  });

  it("ignores occupied clicks in history and undo restores a mark vanished on the seventh placement", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openComposer();

    fireEvent.click(cell(0));
    fireEvent.click(cell(0));
    expect(cell(0).getAttribute("aria-label")).toContain("occupied by X");
    expect(sheet().getByText("O to move")).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "Undo" }));
    expect(cell(0).getAttribute("aria-label")).toContain("empty");
    expect(
      (sheet().getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    place(0, 4, 1, 8, 3, 7);
    expect(cell(0).getAttribute("aria-label")).toContain("next to be removed");
    expect(cell(4).getAttribute("aria-label")).toContain("next to be removed");
    expect(sheet().getByText("X to move")).toBeTruthy();

    fireEvent.click(cell(5));
    expect(cell(0).getAttribute("aria-label")).toContain("empty");
    expect(cell(1).getAttribute("aria-label")).toContain(
      "occupied by X, next to be removed",
    );
    expect(cell(4).getAttribute("aria-label")).toContain(
      "occupied by O, next to be removed",
    );
    expect(sheet().getByText("O to move")).toBeTruthy();

    fireEvent.click(sheet().getByRole("button", { name: "Undo" }));
    expect(cell(0).getAttribute("aria-label")).toContain(
      "occupied by X, next to be removed",
    );
    expect(cell(1).getAttribute("aria-label")).toContain("occupied by X");
    expect(cell(1).getAttribute("aria-label")).not.toContain("next to be removed");
    expect(cell(4).getAttribute("aria-label")).toContain(
      "occupied by O, next to be removed",
    );
    expect(sheet().getByText("X to move")).toBeTruthy();

    fireEvent.click(cell(5));
    expect(cell(0).getAttribute("aria-label")).toContain("empty");
    expect(cell(1).getAttribute("aria-label")).toContain("next to be removed");
  });

  it("stops play after a completed line and permits undo and reset without offering a link", () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openComposer();

    place(0, 3, 1, 4, 2);
    expect(composerStatus().textContent).toContain("X completed a line.");
    expect(copyButton()).toBeNull();
    expect((cell(5) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(cell(5));
    expect(cell(5).getAttribute("aria-label")).toContain("empty");
    expect(composerStatus().textContent).toContain("X completed a line.");

    const undo = sheet().getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const reset = sheet().getByRole("button", { name: "Reset" }) as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    expect(reset.disabled).toBe(false);

    fireEvent.click(undo);
    expect(composerStatus().textContent).not.toContain("completed a line");
    expect(sheet().getByText("X to move")).toBeTruthy();
    expect(cell(2).getAttribute("aria-label")).toContain("empty");
    expect(cell(0).getAttribute("aria-label")).toContain("occupied by X");

    fireEvent.click(cell(2));
    expect(composerStatus().textContent).toContain("X completed a line.");
    fireEvent.click(sheet().getByRole("button", { name: "Reset" }));
    expect(composerStatus().textContent).toContain(
      "Place marks to build a position.",
    );
    expect(sheet().getByText("X to move")).toBeTruthy();
    expect(cell(0).getAttribute("aria-label")).toContain("empty");
    expect(
      (sheet().getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(copyButton()).toBeNull();
  });

  it("exposes the read-only URL when the clipboard rejects or is unavailable", async () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openComposer();
    place(1, 0, 3);
    const expectedUrl = `${window.location.origin}${window.location.pathname}?puzzle=${encodePuzzle(draftState([1, 0, 3]))}`;

    stubClipboard(
      vi.fn(async () => {
        throw new Error("denied");
      }),
    );
    fireEvent.click(copyButton()!);
    await waitFor(() =>
      expect(composerStatus().textContent).toContain(
        "Couldn't copy the link. Select it below.",
      ),
    );
    const rejected = sheet().getByLabelText("Challenge link") as HTMLInputElement;
    expect(rejected.readOnly).toBe(true);
    expect(rejected.value).toBe(expectedUrl);
    fireEvent.focus(rejected);

    delete (navigator as { clipboard?: unknown }).clipboard;
    fireEvent.click(copyButton()!);
    await waitFor(() =>
      expect(composerStatus().textContent).toContain(
        "Couldn't copy the link. Select it below.",
      ),
    );
    const unavailable = sheet().getByLabelText("Challenge link") as HTMLInputElement;
    expect(unavailable.readOnly).toBe(true);
    expect(unavailable.value).toBe(expectedUrl);
  });

  it("clears copy feedback and ignores late completions after edits, undo and reset", async () => {
    render(<LobbyForm onStart={vi.fn()} />);
    openComposer();
    place(1, 0, 3);

    let release: (() => void) | undefined;
    let reject: ((reason?: unknown) => void) | undefined;
    let call = 0;
    const writeText = vi.fn(() => {
      call += 1;
      if (call === 1) {
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return new Promise<void>((_resolve, rejectPromise) => {
        reject = rejectPromise;
      });
    });
    stubClipboard(writeText);
    fireEvent.click(copyButton()!);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(composerStatus().textContent).not.toContain("Challenge link copied.");

    fireEvent.click(cell(2));
    expect(composerStatus().textContent).toContain("Forced win for X.");
    await act(async () => {
      release?.();
    });
    expect(composerStatus().textContent).not.toContain("Challenge link copied.");
    expect(sheet().queryByLabelText("Challenge link")).toBeNull();

    fireEvent.click(copyButton()!);
    expect(writeText).toHaveBeenCalledTimes(2);
    fireEvent.click(sheet().getByRole("button", { name: "Reset" }));
    expect(composerStatus().textContent).toContain(
      "Place marks to build a position.",
    );
    await act(async () => {
      reject?.(new Error("late denial"));
    });
    expect(composerStatus().textContent).not.toContain("Couldn't copy");
    expect(sheet().queryByLabelText("Challenge link")).toBeNull();
    expect(copyButton()).toBeNull();
  });

  it("Back and close discard the draft, preserve options, restore focus, and never start a game", () => {
    const onStart = vi.fn();
    const { container } = render(<LobbyForm onStart={onStart} />);
    openOptions();
    fireEvent.click(sheet().getByRole("radio", { name: "20 seconds" }));
    fireEvent.click(sheet().getByRole("button", { name: "Create challenge" }));
    place(1, 0, 3);
    expect(composerStatus().textContent).toContain("Forced win for O.");

    fireEvent.click(sheet().getByRole("button", { name: "Back to options" }));
    expect(
      sheet().getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      sheet().getByRole("radio", { name: "20 seconds" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(document.activeElement).toBe(
      sheet().getByRole("button", { name: "Create challenge" }),
    );
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(sheet().getByRole("button", { name: "Create challenge" }));
    expect(composerStatus().textContent).toContain(
      "Place marks to build a position.",
    );
    expect(cell(0).getAttribute("aria-label")).toContain("empty");
    place(1, 0, 3);

    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    expect(onStart).not.toHaveBeenCalled();
    openOptions();
    fireEvent.click(sheet().getByRole("button", { name: "Create challenge" }));
    expect(
      sheet().getByRole("heading", { name: "Create a challenge" }),
    ).toBeTruthy();
    expect(composerStatus().textContent).toContain(
      "Place marks to build a position.",
    );
    expect(cell(0).getAttribute("aria-label")).toContain("empty");
    expect(cell(1).getAttribute("aria-label")).toContain("empty");

    fireEvent.click(sheet().getByRole("button", { name: "Back to options" }));
    expect(onStart).not.toHaveBeenCalled();
    expect(
      sheet().getByRole("radio", { name: "Vanish" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      sheet().getByRole("radio", { name: "20 seconds" }).getAttribute("aria-checked"),
    ).toBe("true");
    submitLobby(container);
    expect(onStart).toHaveBeenCalledTimes(1);
    const payload = onStart.mock.calls[0][0];
    expect(payload).toEqual(
      expect.objectContaining({
        variant: GameVariants.VANISH,
        turnDurationMs: 20_000,
      }),
    );
    expect(payload.challenge).toBeUndefined();
  });
});
