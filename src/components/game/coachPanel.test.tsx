"@vitest-environment jsdom";

import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CoachPanel } from "./coachPanel";
import { solve } from "@/game/solver";
import { createInitialGameState, type GameState } from "@/game/logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";

beforeAll(() => {
  solve(GameVariants.VANISH);
});

afterEach(() => {
  cleanup();
});

const vanishState = (humanSymbol: PlayerSymbol = PlayerSymbol.X): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );

describe("CoachPanel", () => {
  it("shows a forced win for human X when enabled", () => {
    render(
      <CoachPanel
        gameState={vanishState(PlayerSymbol.X)}
        humanSymbol={PlayerSymbol.X}
        enabled
        onToggle={() => {}}
      />,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Perfect play: forced win in");
  });

  it("toggles aria-pressed and calls onToggle when clicked", () => {
    const onToggle = vi.fn();
    function Harness() {
      const [enabled, setEnabled] = useState(true);
      return (
        <CoachPanel
          gameState={vanishState(PlayerSymbol.X)}
          humanSymbol={PlayerSymbol.X}
          enabled={enabled}
          onToggle={() => {
            onToggle();
            setEnabled((on) => !on);
          }}
        />
      );
    }
    render(<Harness />);
    const button = screen.getByRole("button", { name: "Coach" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain("Perfect play:");
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a forced loss for human O", () => {
    render(
      <CoachPanel
        gameState={vanishState(PlayerSymbol.O)}
        humanSymbol={PlayerSymbol.O}
        enabled
        onToggle={() => {}}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Perfect play: opponent has a forced win in",
    );
  });

  it("renders no status when disabled", () => {
    render(
      <CoachPanel
        gameState={vanishState(PlayerSymbol.X)}
        humanSymbol={PlayerSymbol.X}
        enabled={false}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "Coach" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
