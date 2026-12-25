import { act } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { builtinEnvironments } from "vitest/runtime";
import { PlayerSymbol } from "@/game/constants";
import { makeMove } from "@/game/logic";
import { resetDocumentHiddenStore } from "@/hooks/useDocumentHidden";
import {
  VANISH_DEMO_BEATS,
  VANISH_DEMO_MOVES,
  VanishDemo,
  createVanishDemoGame,
} from "./vanishDemo";
import { WelcomeStep } from "./welcomeStep";

let teardownEnvironment: (() => unknown) | undefined;

beforeAll(async () => {
  const env = await builtinEnvironments.jsdom.setup(globalThis, {});
  teardownEnvironment = () => env.teardown(globalThis);
});

afterAll(async () => {
  await teardownEnvironment?.();
});

const setVisibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
};

const stubReducedMotion = (matches: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
};

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

const demoGrid = (container: HTMLElement) =>
  container.querySelector("[data-vanish-demo]") as HTMLElement;

const cells = (container: HTMLElement): HTMLElement[] =>
  Array.from(demoGrid(container).children).flatMap(
    (row) => Array.from(row.children) as HTMLElement[],
  );

const isOccupied = (el: Element) =>
  (el.getAttribute("aria-label") ?? "").includes("occupied by");

const occupiedCount = (container: HTMLElement) =>
  cells(container).filter(isOccupied).length;

const ghostCount = (container: HTMLElement) =>
  demoGrid(container).querySelectorAll("[data-vanishing]").length;

beforeEach(() => {
  setVisibility("visible");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetDocumentHiddenStore();
  setVisibility("visible");
});

describe("vanish demo script", () => {
  it("is a legal sequence where the oldest mark vanishes and the last move wins", () => {
    let state = createVanishDemoGame();
    const frames = [state];
    for (const cell of VANISH_DEMO_MOVES) {
      const next = makeMove(state, cell);
      if (next === null) throw new Error(`demo move to cell ${cell} rejected`);
      state = next;
      frames.push(state);
    }

    const before = frames[frames.length - 2];
    const after = frames[frames.length - 1];

    expect(before.board[VANISH_DEMO_MOVES[0]]).toBe(PlayerSymbol.X);
    expect(before.nextToRemove[PlayerSymbol.X]).toBe(VANISH_DEMO_MOVES[0]);
    expect(before.winner).toBeNull();

    expect(after.board[VANISH_DEMO_MOVES[0]]).toBeNull();
    expect(after.moves[PlayerSymbol.X]).toEqual([6, 7, 8]);
    expect(after.winner).toBe(PlayerSymbol.X);
    expect(after.winningCombination).toEqual([6, 7, 8]);
  });
});

describe("VanishDemo", () => {
  it("advances through the beats: marks land, the oldest ghosts, the line wins, then it loops", () => {
    vi.useFakeTimers();
    const { container } = render(<VanishDemo />);

    expect(occupiedCount(container)).toBe(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    for (const beat of VANISH_DEMO_BEATS.slice(0, -1)) advance(beat);

    expect(ghostCount(container)).toBe(1);
    expect(occupiedCount(container)).toBe(6);
    expect(cells(container)[0].getAttribute("aria-label") ?? "").toContain(
      "empty",
    );
    for (const index of [6, 7, 8]) {
      expect(cells(container)[index].getAttribute("aria-label")).toContain(
        "occupied by X",
      );
    }

    advance(600);
    expect(ghostCount(container)).toBe(0);
    expect(occupiedCount(container)).toBe(6);

    advance(VANISH_DEMO_BEATS[VANISH_DEMO_BEATS.length - 1] - 600);
    expect(occupiedCount(container)).toBe(0);

    advance(VANISH_DEMO_BEATS[0]);
    expect(occupiedCount(container)).toBe(1);
  });

  it("freezes on one still frame with the oldest mark ghosted when motion is reduced", () => {
    vi.useFakeTimers();
    stubReducedMotion(true);
    const { container } = render(<VanishDemo />);

    expect(vi.getTimerCount()).toBe(0);
    expect(ghostCount(container)).toBe(1);
    expect(occupiedCount(container)).toBe(6);
    expect(cells(container)[0].tagName).toBe("DIV");
    expect(cells(container)[0].querySelector("[data-vanishing]")).not.toBeNull();
    for (const index of [6, 7, 8]) {
      expect(cells(container)[index].getAttribute("aria-label")).toContain(
        "occupied by X",
      );
    }

    advance(60000);
    expect(ghostCount(container)).toBe(1);
    expect(occupiedCount(container)).toBe(6);
  });

  it("stops advancing while the tab is hidden and resumes when it is visible again", () => {
    vi.useFakeTimers();
    const { container } = render(<VanishDemo />);

    advance(VANISH_DEMO_BEATS[0]);
    expect(occupiedCount(container)).toBe(1);

    act(() => setVisibility("hidden"));
    advance(30000);
    expect(occupiedCount(container)).toBe(1);

    act(() => setVisibility("visible"));
    advance(VANISH_DEMO_BEATS[1]);
    expect(occupiedCount(container)).toBe(2);
  });

  it("clears its timer when it unmounts", () => {
    vi.useFakeTimers();
    const { unmount } = render(<VanishDemo />);

    advance(VANISH_DEMO_BEATS[0]);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hides the board from assistive tech and keeps it out of the tab order", () => {
    const { container } = render(<VanishDemo />);

    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.className).toContain("pointer-events-none");
    for (const el of cells(container)) {
      expect(el.getAttribute("tabindex")).toBe("-1");
    }
  });
});

describe("welcome step", () => {
  it("hosts the demo next to the headline and both actions", () => {
    const { container } = render(
      <WelcomeStep onStart={() => {}} onSkip={() => {}} />,
    );

    expect(demoGrid(container)).not.toBeNull();
    expect(
      container.querySelector("[data-vanish-demo]")?.closest("[aria-hidden]"),
    ).not.toBeNull();
    const view = within(container);
    expect(view.getByRole("heading", { level: 1 }).textContent).toContain(
      "oldest mark vanishes",
    );
    expect(view.getByRole("button", { name: "Get started" })).toBeTruthy();
    expect(
      view.getByRole("button", { name: "I know how to play" }),
    ).toBeTruthy();
    expect(view.getByRole("group", { name: "Language" })).toBeTruthy();
  });
});
