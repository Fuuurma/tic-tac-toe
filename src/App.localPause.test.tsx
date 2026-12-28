"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";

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

const { default: App } = await import("./App");

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

function stepOneSecond() {
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

const settleLazySurfaces = () =>
  act(async () => {
    await vi.dynamicImportSettled();
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:returning");
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  setVisibility("visible");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setVisibility("visible");
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;
});

describe("local turn clock while the tab is hidden", () => {
  it("freezes on hide and resumes the same turn on return", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();

    expect(screen.getAllByRole("button", { name: /empty/ })).toHaveLength(9);

    act(() => setVisibility("hidden"));
    for (let i = 0; i < 15; i += 1) stepOneSecond();

    act(() => setVisibility("visible"));
    expect(screen.getAllByRole("button", { name: /empty/ })).toHaveLength(9);

    for (let i = 0; i < 11; i += 1) stepOneSecond();
    expect(
      screen.getAllByRole("button", { name: /empty/ }).length,
    ).toBeLessThan(9);
  });
});

async function startUntimedFriendGame(variantLabel?: string) {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:returning");
  render(<App />);
  fireEvent.click(screen.getByRole("radio", { name: /vs Friend/i }));
  fireEvent.click(screen.getByRole("button", { name: "Game options" }));
  if (variantLabel) {
    fireEvent.click(screen.getByRole("radio", { name: variantLabel }));
  }
  fireEvent.click(screen.getByRole("radio", { name: "No clock" }));
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
  await settleLazySurfaces();
}

async function enableConfirmation() {
  expect(screen.queryByRole("switch", { name: "Confirm moves" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  await settleLazySurfaces();
  fireEvent.click(screen.getByRole("switch", { name: "Confirm moves" }));
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
}

function playDigits(keys: string) {
  for (const key of keys) {
    fireEvent.keyDown(window, { key });
  }
}

describe("optional move confirmation in untimed local play", () => {
  it("previews a pointer move, cancels with Escape, then confirms one turn", async () => {
    await startUntimedFriendGame();
    await enableConfirmation();

    const cell = screen.getAllByRole("button", { name: /empty/i })[0];
    fireEvent.pointerEnter(cell, { pointerType: "mouse" });
    fireEvent.click(cell);

    expect(screen.getByText("Play this move?")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(8);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Play this move?")).toBeNull();
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(9);

    const next = screen.getAllByRole("button", { name: /empty/i })[1];
    fireEvent.click(next);
    fireEvent.click(screen.getByRole("button", { name: "Play move" }));

    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(8);
    expect(screen.queryByText("Play this move?")).toBeNull();
  });



  it("stays out of timed local play", async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:returning");
    render(<App />);
    fireEvent.click(screen.getByRole("radio", { name: /vs Friend/i }));
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    await settleLazySurfaces();

    expect(screen.queryByRole("switch", { name: "Confirm moves" })).toBeNull();
  });

  it("previews the vanished mark instead of adding a fourth mark", async () => {
    await startUntimedFriendGame();
    playDigits("123468");
    await enableConfirmation();

    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(3);
    fireEvent.keyDown(window, { key: "7" });

    expect(screen.getByText("Play this move?")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Row 1 column 1, empty" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Row 3 column 1, occupied by X" }),
    ).toBeTruthy();
  });

  it("does not offer confirmation for an illegal placement in Move", async () => {
    await startUntimedFriendGame("Move");
    playDigits("539426");
    await enableConfirmation();

    fireEvent.keyDown(window, { key: "7" });

    expect(screen.queryByText("Play this move?")).toBeNull();
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(3);
  });

  it("clears a pending first move when restart begins another fresh game", async () => {
    await startUntimedFriendGame();
    await enableConfirmation();
    fireEvent.keyDown(window, { key: "5" });

    expect(screen.getByText("Play this move?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start a new game" }));

    expect(screen.queryByText("Play this move?")).toBeNull();
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(9);
  });

  it("confirms a digit-selected move and clears pending on new game", async () => {
    await startUntimedFriendGame();
    await enableConfirmation();

    fireEvent.keyDown(window, { key: "5" });
    expect(screen.getByText("Play this move?")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(8);

    fireEvent.click(screen.getByRole("button", { name: "Play move" }));
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(8);

    fireEvent.keyDown(window, { key: "1" });
    expect(screen.getByText("Play this move?")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Start a new game" }));
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));

    expect(screen.queryByText("Play this move?")).toBeNull();
    expect(screen.getAllByRole("button", { name: /empty/i })).toHaveLength(9);
  });
});
