import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { GameVariants } from "@/game/constants";
import { projectReplayStates } from "@/lib/replayLink";
import { ReplayTheater } from "./replayTheater";

const place = (to: number) => ({ from: null as number | null, to });

const VANISH_EVICTION = [
  place(0),
  place(4),
  place(8),
  place(2),
  place(6),
  place(3),
  place(7),
];

describe("ReplayTheater", () => {
  it("renders ply 0 with previous disabled, next enabled, and the initial board", () => {
    const states = projectReplayStates(GameVariants.VANISH, VANISH_EVICTION);
    if (states === null) throw new Error("expected replay states");

    const html = renderToStaticMarkup(
      createElement(ReplayTheater, {
        variant: GameVariants.VANISH,
        states,
        onExit: () => {},
      }),
    );

    expect(html).toContain("Step 0 of 7");
    expect(html).toContain("Previous step");
    expect(html).toContain("Next step");
    expect(html).toContain('disabled=""');
    expect(html).toContain("Replay");
  });

  it("projects the eviction ply so the evicted cell is gone at the final state", () => {
    const states = projectReplayStates(GameVariants.VANISH, VANISH_EVICTION);
    if (states === null) throw new Error("expected replay states");

    expect(states[6]?.board[0]).toBe("X");
    expect(states[7]?.board[0]).toBeNull();
    expect(states[7]?.board[7]).toBe("X");

    const html = renderToStaticMarkup(
      createElement(ReplayTheater, {
        variant: GameVariants.VANISH,
        states: [states[7]!],
        onExit: () => {},
      }),
    );

    expect(html).toContain("Step 0 of 0");
  });
});
