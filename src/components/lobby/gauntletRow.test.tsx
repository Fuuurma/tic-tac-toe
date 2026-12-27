"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import {
  AI_Difficulty,
  GameModes,
  GameVariants,
  type GameVariant,
} from "@/game/constants";
import { LADDER_TIERS } from "@/game/ladder";
import { IDENTITY_STORAGE_KEYS } from "@/lib/identity";
import { recordLadderResult } from "@/lib/ladderProgress";
import { setLocale } from "@/i18n/language";
import { useGameStats } from "@/hooks/useGameStats";
import { GauntletRow } from "./gauntletRow";
import { LobbyForm } from "./lobbyForm";

const GUEST = "guest:gauntlet-ui";

const recordGame = ({
  won,
  variant = GameVariants.VANISH,
  tier = AI_Difficulty.EASY,
}: {
  won: boolean;
  variant?: GameVariant;
  tier?: AI_Difficulty;
}): void => {
  const { result, unmount } = renderHook(() => useGameStats());
  act(() => {
    const context = {
      gameMode: GameModes.VS_COMPUTER,
      aiDifficulty: tier,
      variant,
    };
    if (won) result.current.recordWin(context);
    else result.current.recordLoss(context);
  });
  unmount();
};

const renderRow = (variant: GameVariant = GameVariants.VANISH) => {
  const onPlay = vi.fn(() => true);
  render(<GauntletRow variant={variant} onPlay={onPlay} />);
  return onPlay;
};

const startRung = (variant: GameVariant = GameVariants.VANISH): void => {
  renderRow(variant);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Play Vanish gauntlet against Easy",
    }),
  );
  cleanup();
};

const tierItem = (name: string): HTMLElement => {
  const items = within(
    screen.getByRole("list", { name: "Gauntlet tiers" }),
  ).getAllByRole("listitem");
  const found = items.find((item) => item.textContent?.startsWith(name));
  if (!found) throw new Error(`missing tier ${name}`);
  return found;
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe("GauntletRow", () => {
  it("starts at the easiest tier with the later tiers locked", () => {
    renderRow();

    expect(screen.getByText("Gauntlet")).toBeTruthy();
    expect(screen.getByText("Vanish · next: Easy")).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Play Vanish gauntlet against Easy",
      }),
    ).toBeTruthy();
    expect(tierItem("Easy").textContent).toContain("up next");
    for (const tier of ["Normal", "Hard", "Master"]) {
      expect(tierItem(tier).textContent).toContain("locked");
    }
  });

  it("shows the saved rung and the beaten tiers from the ladder", () => {
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.EASY, true);
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.NORMAL, true);

    renderRow();

    expect(screen.getByText("Vanish · next: Hard")).toBeTruthy();
    expect(tierItem("Easy").textContent).toContain("beaten");
    expect(tierItem("Normal").textContent).toContain("beaten");
    expect(tierItem("Hard").textContent).toContain("up next");
    expect(tierItem("Master").textContent).toContain("locked");
  });

  it("keeps each variant's rung separate", () => {
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.EASY, true);

    renderRow(GameVariants.MOVE);

    expect(screen.getByText("Move · next: Easy")).toBeTruthy();
    expect(tierItem("Easy").textContent).toContain("up next");
  });

  it("shows a distinct completed state once Master is beaten", () => {
    for (const tier of LADDER_TIERS) {
      recordLadderResult(GameVariants.VANISH, tier, true);
    }

    renderRow();

    expect(screen.getByText("Gauntlet complete")).toBeTruthy();
    expect(screen.getByText("Every AI tier beaten in Vanish.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /gauntlet/i })).toBeNull();
    for (const tier of ["Easy", "Normal", "Hard", "Master"]) {
      expect(tierItem(tier).textContent).toContain("beaten");
    }
  });

  it("plays the exact next rung", () => {
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.EASY, true);
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.NORMAL, true);
    const onPlay = renderRow();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Play Vanish gauntlet against Hard",
      }),
    );

    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPlay).toHaveBeenCalledWith(AI_Difficulty.HARD);
  });

  it("advances the rung when the finished gauntlet game records the win", () => {
    startRung();
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.EASY, true);

    renderRow();

    expect(screen.getByText("Vanish · next: Normal")).toBeTruthy();
  });

  it("keeps the rung when the finished gauntlet game records a loss", () => {
    startRung();
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.EASY, false);

    renderRow();

    expect(screen.getByText("Vanish · next: Easy")).toBeTruthy();
  });

  it("does not move the rung for a stats win with no gauntlet game", () => {
    startRung();
    recordGame({ won: true });

    renderRow();

    expect(screen.getByText("Vanish · next: Easy")).toBeTruthy();
  });

  it("does not move the rung for separate wins at the tier and the variant", () => {
    startRung();
    recordGame({ won: true, variant: GameVariants.MOVE, tier: AI_Difficulty.EASY });
    recordGame({ won: true, variant: GameVariants.VANISH, tier: AI_Difficulty.HARD });

    renderRow();

    expect(screen.getByText("Vanish · next: Easy")).toBeTruthy();
  });

  it("does not move the rung for a free-play win with no rung in flight", () => {
    recordGame({ won: true });

    renderRow();

    expect(screen.getByText("Vanish · next: Easy")).toBeTruthy();
  });

  it("ignores a leftover pending rung marker from an older build", () => {
    window.localStorage.setItem(
      `tic-tac-toe:gauntlet-pending:${GUEST}`,
      JSON.stringify({
        variant: GameVariants.VANISH,
        tier: AI_Difficulty.EASY,
        tierWins: 0,
        variantWins: 0,
      }),
    );
    recordGame({ won: true });

    renderRow();

    expect(screen.getByText("Vanish · next: Easy")).toBeTruthy();
  });

  it("renders the Spanish copy", () => {
    setLocale("es");

    renderRow();

    expect(screen.getByText("Escalera")).toBeTruthy();
    expect(screen.getByText("Desaparecer · siguiente: Fácil")).toBeTruthy();
  });
});

describe("LobbyForm gauntlet wiring", () => {
  it("starts the next rung through the lobby start seam without a modal", () => {
    const onStart = vi.fn();
    render(<LobbyForm onStart={onStart} />);

    fireEvent.click(screen.getByRole("button", { name: "More modes" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Play Vanish gauntlet against Easy",
      }),
    );

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        gameMode: GameModes.VS_COMPUTER,
        variant: GameVariants.VANISH,
        aiDifficulty: AI_Difficulty.EASY,
        opponentType: "COMPUTER",
        gauntlet: true,
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
