import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom") as {
  JSDOM: new (html: string, options?: { url?: string }) => { window: Window & typeof globalThis };
};
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
const g = globalThis as unknown as Record<string, unknown>;
const w = dom.window as unknown as Record<string, unknown>;
const installedKeys = [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLButtonElement",
  "HTMLInputElement",
  "Node",
  "Text",
  "DocumentFragment",
  "MutationObserver",
  "KeyboardEvent",
  "MouseEvent",
  "Event",
  "CustomEvent",
  "FocusEvent",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "Element",
  "SVGElement",
] as const;
const previous = new Map<string, PropertyDescriptor | undefined>();
for (const key of installedKeys) {
  previous.set(key, Object.getOwnPropertyDescriptor(g, key));
  const value = w[key];
  if (value !== undefined) {
    Object.defineProperty(g, key, {
      configurable: true,
      writable: true,
      value:
        typeof value === "function"
          ? (value as (...args: unknown[]) => unknown).bind(dom.window)
          : value,
    });
  }
}
const previousAct = Object.getOwnPropertyDescriptor(g, "IS_REACT_ACT_ENVIRONMENT");
g.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react");
const { AI_Difficulty, AI_MOVE_DELAY_MS, Color, SymbolShape } = await import("@/game/constants");
const { getDifficultyLabel } = await import("@/i18n/language");
const { useGameStats } = await import("@/hooks/useGameStats");
const { loadMatchHistory } = await import("@/lib/matchHistory");
const { QueueWarmup, WarmupInvite } = await import("./queuePlay");

afterEach(() => {
  cleanup();
});

afterAll(() => {
  for (const key of installedKeys) {
    const desc = previous.get(key);
    if (desc) {
      Object.defineProperty(g, key, desc);
    } else {
      delete g[key];
    }
  }
  if (previousAct) {
    Object.defineProperty(g, "IS_REACT_ACT_ENVIRONMENT", previousAct);
  } else {
    delete g.IS_REACT_ACT_ENVIRONMENT;
  }
  dom.window.close();
});

describe("WarmupInvite", () => {
  it("renders every difficulty radio in the 2x2 / 4-across grid and wires selection", () => {
    const onDifficultyChange = vi.fn();
    const onStart = vi.fn();

    render(
      <WarmupInvite
        difficulty={AI_Difficulty.NORMAL}
        color={Color.BLUE}
        onDifficultyChange={onDifficultyChange}
        onStart={onStart}
      />,
    );

    const group = screen.getByRole("radiogroup");
    const radios = within(group).getAllByRole("radio");

    expect(radios).toHaveLength(5);
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual([
      getDifficultyLabel(AI_Difficulty.EASY),
      getDifficultyLabel(AI_Difficulty.NORMAL),
      getDifficultyLabel(AI_Difficulty.HARD),
      getDifficultyLabel(AI_Difficulty.MASTER),
      getDifficultyLabel(AI_Difficulty.ADAPTIVE),
    ]);

    expect(group.className).toContain("grid-cols-2");
    expect(group.className).toContain("sm:grid-cols-4");
    expect(group.className).not.toContain("grid-cols-3");

    for (const radio of radios) {
      const label = radio.getAttribute("aria-label");
      const isNormal = label === getDifficultyLabel(AI_Difficulty.NORMAL);
      expect(radio.getAttribute("aria-checked")).toBe(isNormal ? "true" : "false");
    }

    fireEvent.click(screen.getByRole("radio", { name: getDifficultyLabel(AI_Difficulty.ADAPTIVE) }));
    expect(onDifficultyChange).toHaveBeenCalledTimes(1);
    expect(onDifficultyChange).toHaveBeenCalledWith(AI_Difficulty.ADAPTIVE);
  });
});

function QueueWarmupHarness({ onStop }: { onStop: () => void }) {
  const gameStats = useGameStats();
  return (
    <QueueWarmup
      player={{ displayName: "Ada", color: Color.BLUE, playerShape: SymbolShape.X }}
      difficulty={AI_Difficulty.EASY}
      gameStats={gameStats}
      handoff={false}
      onStop={onStop}
    />
  );
}

describe("QueueWarmup", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    vi.spyOn(Math, "random").mockReturnValue(0);
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("writes nothing to the Match Archive when the warm-up game ends", () => {
    const before = loadMatchHistory();

    render(<QueueWarmupHarness onStop={vi.fn()} />);

    const humanMove = (row: number, col: number) => {
      fireEvent.click(
        screen.getByRole("button", { name: `Row ${row} column ${col}, empty` }),
      );
      act(() => {
        vi.advanceTimersByTime(AI_MOVE_DELAY_MS);
      });
    };

    humanMove(3, 3);
    humanMove(3, 1);
    humanMove(2, 3);

    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
    expect(loadMatchHistory()).toEqual(before);
  });
});
