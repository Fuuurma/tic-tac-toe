"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameVariants } from "@/game/constants";
import { projectReplayStates } from "@/lib/replayLink";
import { ReplayTheater } from "./replayTheater";

afterEach(cleanup);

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

const cellLabel = (index: number) => {
  const cells = screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label")?.startsWith("Row "));
  return cells[index]?.getAttribute("aria-label");
};

const setup = () => {
  const states = projectReplayStates(GameVariants.VANISH, VANISH_EVICTION);
  if (states === null) throw new Error("expected replay states");
  const onExit = vi.fn();
  render(
    <ReplayTheater variant={GameVariants.VANISH} states={states} onExit={onExit} />,
  );
  return { onExit };
};

describe("ReplayTheater", () => {
  it("starts at ply 0 with previous disabled and next enabled", () => {
    setup();

    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous step" })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByRole("button", { name: "Next step" })).toHaveProperty(
      "disabled",
      false,
    );
    expect(cellLabel(0)).toContain("Row 1 column 1, empty");
  });

  it("steps forward through the eviction ply and back", () => {
    setup();
    const next = screen.getByRole("button", { name: "Next step" });
    const previous = screen.getByRole("button", { name: "Previous step" });

    for (let ply = 1; ply <= 6; ply += 1) {
      fireEvent.click(next);
      expect(screen.getByText(`Step ${ply} of 7`)).toBeTruthy();
    }
    expect(cellLabel(0)).toContain("occupied by X");
    expect(cellLabel(7)).toContain("empty");

    fireEvent.click(next);
    expect(screen.getByText("Step 7 of 7")).toBeTruthy();
    expect(cellLabel(0)).toContain("empty");
    expect(cellLabel(7)).toContain("occupied by X");
    expect(next).toHaveProperty("disabled", true);
    expect(previous).toHaveProperty("disabled", false);

    fireEvent.click(previous);
    expect(screen.getByText("Step 6 of 7")).toBeTruthy();
    expect(cellLabel(0)).toContain("occupied by X");
    expect(cellLabel(7)).toContain("empty");
    expect(next).toHaveProperty("disabled", false);
  });

  it("returns to the lobby from the exit control", () => {
    const { onExit } = setup();

    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));

    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
