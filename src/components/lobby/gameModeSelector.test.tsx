// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameModeSelector } from "./gameModeSelector";
import { GameModes } from "@/game/constants";

afterEach(cleanup);

describe("GameModeSelector", () => {
  it("keeps the full accessible mode name on each radio", () => {
    render(
      <GameModeSelector
        selectedMode={GameModes.VS_COMPUTER}
        onModeChange={vi.fn()}
      />,
    );

    const computerMode = screen.getByRole("radio", { name: "vs Computer" });
    expect(computerMode.getAttribute("aria-checked")).toBe("true");
    expect(computerMode.textContent).toContain("Computer");
    expect(screen.getAllByRole("radio")).toHaveLength(3);
  });

  it("explains an unavailable mode outside the fixed radio tiles", () => {
    const reason = "Online mode isn't available. Try again later.";
    render(
      <GameModeSelector
        selectedMode={GameModes.VS_COMPUTER}
        onModeChange={vi.fn()}
        disabledModes={{ [GameModes.ONLINE]: reason }}
      />,
    );

    const online = screen.getByRole("radio", { name: "Online" });
    fireEvent.click(online);

    const explanation = screen.getByRole("status");
    expect(explanation.textContent).toBe(reason);
    expect(explanation.closest('[role="radio"]')).toBeNull();
    expect(online.textContent).not.toContain(reason);
  });
});
