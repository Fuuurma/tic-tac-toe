"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PlayersPanel } from "./playersPanel";
import { freshGameState, type GameState } from "@/game/logic";
import { GameStatus, PlayerSymbol, SymbolShape } from "@/game/constants";

vi.mock("thinking-orbs", () => ({ ThinkingOrb: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

afterEach(cleanup);

const shapedState = (): GameState => {
  const state = freshGameState();
  state.gameStatus = GameStatus.ACTIVE;
  state.players[PlayerSymbol.X].username = "Ada";
  state.players[PlayerSymbol.X].shape = SymbolShape.STAR;
  state.players[PlayerSymbol.O].username = "Grace";
  state.players[PlayerSymbol.O].shape = SymbolShape.HEART;
  return state;
};

const renderPanel = () =>
  render(
    <PlayersPanel gameState={shapedState()} message="" onExit={vi.fn()} />,
  );

describe("PlayersPanel player card shape label", () => {
  it("announces the star shape on the star card", () => {
    renderPanel();
    const card = screen.getByRole("group", { name: /Ada/ });
    expect(card.getAttribute("aria-label")).toContain("Star");
  });

  it("announces the heart shape on the heart card", () => {
    renderPanel();
    const card = screen.getByRole("group", { name: /Grace/ });
    expect(card.getAttribute("aria-label")).toContain("Heart");
  });
});
