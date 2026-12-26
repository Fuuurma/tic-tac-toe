// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameModeSelector } from "./gameModeSelector";
import { GameModes } from "@/game/constants";
import { setLocale, t } from "@/i18n/language";

afterEach(() => {
  cleanup();
  setLocale("en");
});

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

  it("overlays the reason so controls below the grid do not move", () => {
    const reason = t("lobby.onlineOffline");
    const onModeChange = vi.fn();
    render(
      <GameModeSelector
        selectedMode={GameModes.VS_COMPUTER}
        onModeChange={onModeChange}
        disabledModes={{ [GameModes.ONLINE]: reason }}
      />,
    );

    const online = screen.getByRole("radio", { name: "Online" });
    expect(online.tabIndex).toBe(0);
    expect(online.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(online);

    const explanation = screen.getByRole("status");
    expect(explanation.textContent).toBe(reason);
    expect(explanation.className).toContain("absolute");
    expect(explanation.className).toContain("top-full");
    expect(explanation.className).toContain("pointer-events-none");
    expect(onModeChange).not.toHaveBeenCalled();
    expect(online.getAttribute("aria-describedby")).toBe(explanation.id);
  });

  it("keeps the same steady layout for the Spanish reason", () => {
    setLocale("es");
    const reason = t("lobby.onlineOffline");
    render(
      <GameModeSelector
        selectedMode={GameModes.VS_COMPUTER}
        onModeChange={vi.fn()}
        disabledModes={{ [GameModes.ONLINE]: reason }}
      />,
    );

    fireEvent.click(screen.getByRole("radio", { name: "En línea" }));

    const explanation = screen.getByRole("status");
    expect(explanation.textContent).toBe(reason);
    expect(explanation.className).toContain("absolute");
    expect(explanation.className).toContain("top-full");
  });
});
