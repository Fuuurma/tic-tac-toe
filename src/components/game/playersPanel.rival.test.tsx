"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PlayersPanel } from "./playersPanel";
import { createInitialGameState, type GameState } from "@/game/logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  PlayerSymbol,
} from "@/game/constants";
import { RIVAL_START_LEVEL } from "@/game/rival";
import { setLocale } from "@/i18n/language";

vi.mock("thinking-orbs", () => ({
  ThinkingOrb: () => null,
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
  setLocale("en");
});

afterEach(() => {
  cleanup();
  setLocale("en");
});

const computerState = ({
  aiDifficulty = AI_Difficulty.ADAPTIVE,
  rivalLevel,
}: {
  aiDifficulty?: AI_Difficulty;
  rivalLevel?: number;
} = {}): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      playerXName: "Ada",
      playerOName: "CPU",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      aiDifficulty,
      rivalLevel,
    },
    0,
  );

const renderPanel = (gameState: GameState, aiDifficulty: AI_Difficulty) =>
  render(
    <PlayersPanel
      gameState={gameState}
      gameMode={GameModes.VS_COMPUTER}
      aiDifficulty={aiDifficulty}
      message=""
      onExit={vi.fn()}
    />,
  );

describe("PlayersPanel Rival card", () => {
  it("shows the round's level in the computer card text and accessible name", () => {
    renderPanel(computerState({ rivalLevel: 4 }), AI_Difficulty.ADAPTIVE);

    const cards = screen.getAllByRole("group", { name: /Rival 4/ });
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toContain("Rival 4");
  });

  it("keeps the Rival level wording in Spanish", () => {
    setLocale("es");
    renderPanel(computerState({ rivalLevel: 4 }), AI_Difficulty.ADAPTIVE);

    const cards = screen.getAllByRole("group", { name: /Rival 4/ });
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toContain("Rival 4");
  });

  it("falls back to the start level when the state carries none", () => {
    renderPanel(computerState(), AI_Difficulty.ADAPTIVE);

    expect(
      screen.getAllByRole("group", {
        name: new RegExp(`Rival ${RIVAL_START_LEVEL}`),
      }),
    ).toHaveLength(1);
  });

  it("never shows a level on non-Rival tiers", () => {
    renderPanel(
      computerState({ aiDifficulty: AI_Difficulty.HARD, rivalLevel: 4 }),
      AI_Difficulty.HARD,
    );

    expect(screen.getByRole("group", { name: /, Hard(,|$)/ })).toBeTruthy();
    expect(screen.queryByText(/Rival/)).toBeNull();
  });
});
