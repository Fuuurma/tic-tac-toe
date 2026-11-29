"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { PlayersPanel } from "./playersPanel";
import { freshGameState, type GameState } from "@/game/logic";
import {
  AI_Difficulty,
  GameModes,
  GameStatus,
  PlayerSymbol,
  PlayerTypes,
} from "@/game/constants";
import { setLocale } from "@/i18n/language";

vi.mock("thinking-orbs", () => ({
  ThinkingOrb: () => <span data-testid="thinking-orb" />,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

beforeEach(() => {
  setLocale("es");
});

afterEach(() => {
  cleanup();
  setLocale("en");
});

const aiThinkingState = (): GameState => {
  const state = freshGameState();
  state.gameMode = GameModes.VS_COMPUTER;
  state.gameStatus = GameStatus.ACTIVE;
  state.moveCount = 1;
  state.currentPlayer = PlayerSymbol.O;
  state.players[PlayerSymbol.O].type = PlayerTypes.COMPUTER;
  state.players[PlayerSymbol.O].username = "CPU";
  return state;
};

const renderPanel = () =>
  render(
    <PlayersPanel
      gameState={aiThinkingState()}
      gameMode={GameModes.VS_COMPUTER}
      aiDifficulty={AI_Difficulty.HARD}
      message=""
      onExit={vi.fn()}
    />,
  );

describe("PlayersPanel accessibility — Spanish AI turn", () => {
  it("exposes the mode title as the screen's single level-one heading", () => {
    renderPanel();

    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe("Contra el ordenador");
  });

  it("keeps the difficulty tier outside the name's clamp and truncate", () => {
    renderPanel();

    const tier = screen.getByText("(Difícil)");
    expect(tier.closest('[class*="line-clamp"]')).toBeNull();
    expect(tier.closest('[class*="truncate"]')).toBeNull();

    const name = screen.getByText("CPU");
    expect(name.contains(tier)).toBe(false);
    expect(tier.parentElement).toBe(name.parentElement);
  });

  it("keeps the tier in the card's accessible name with the orb still mounted", () => {
    renderPanel();

    const card = screen.getByRole("group", { name: /Difícil/ });
    expect(within(card).getByTestId("thinking-orb")).toBeTruthy();
    expect(card.getAttribute("aria-label")).toContain("Difícil");
  });
});
