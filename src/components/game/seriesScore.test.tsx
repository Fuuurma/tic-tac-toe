"@vitest-environment jsdom";

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SeriesScore } from "./seriesScore";
import {
  Color,
  GameModes,
  GameStatus,
  PlayerSymbol,
} from "@/game/constants";
import { createInitialGameState } from "@/game/logic";
import type { GameState } from "@/game/logic";

function gameWith(
  gameStatus: GameStatus,
  winner: PlayerSymbol | null,
): GameState {
  return {
    ...createInitialGameState({
      gameMode: GameModes.ONLINE,
      playerXName: "Host",
      playerOName: "Guest",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
    }),
    gameStatus,
    winner,
  };
}

afterEach(() => {
  cleanup();
});

describe("SeriesScore", () => {
  it("shows the host perspective for the host role", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role="host" />);
    expect(screen.getByRole("status").textContent).toBe("Series: 2–1");
  });

  it("shows the guest perspective for the guest role", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role="guest" />);
    expect(screen.getByRole("status").textContent).toBe("Series: 1–2");
  });

  it("renders nothing when series is undefined", () => {
    render(<SeriesScore series={undefined} role="host" />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("renders nothing when the tally is zero", () => {
    render(<SeriesScore series={{ hostWins: 0, guestWins: 0 }} role="host" />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("renders nothing when role is null", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role={null} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("includes the just-finished round for the host on the finished screen", () => {
    render(
      <SeriesScore
        series={{ hostWins: 0, guestWins: 0 }}
        role="host"
        gameState={gameWith(GameStatus.COMPLETED, PlayerSymbol.X)}
        hostSymbol={PlayerSymbol.X}
        guestSymbol={PlayerSymbol.O}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Series: 1–0");
  });

  it("includes the just-finished round for the guest on the finished screen", () => {
    render(
      <SeriesScore
        series={{ hostWins: 0, guestWins: 0 }}
        role="guest"
        gameState={gameWith(GameStatus.COMPLETED, PlayerSymbol.X)}
        hostSymbol={PlayerSymbol.X}
        guestSymbol={PlayerSymbol.O}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Series: 0–1");
  });

  it("shows a decided round even before any tally is recorded", () => {
    render(
      <SeriesScore
        series={undefined}
        role="guest"
        gameState={gameWith(GameStatus.COMPLETED, PlayerSymbol.O)}
        hostSymbol={PlayerSymbol.X}
        guestSymbol={PlayerSymbol.O}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Series: 1–0");
  });

  it("does not add a round while the game is still active", () => {
    render(
      <SeriesScore
        series={{ hostWins: 1, guestWins: 0 }}
        role="host"
        gameState={gameWith(GameStatus.ACTIVE, null)}
        hostSymbol={PlayerSymbol.X}
        guestSymbol={PlayerSymbol.O}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Series: 1–0");
  });

  it("renders nothing for a completed draw with no decided round", () => {
    render(
      <SeriesScore
        series={{ hostWins: 0, guestWins: 0 }}
        role="host"
        gameState={gameWith(GameStatus.COMPLETED, null)}
        hostSymbol={PlayerSymbol.X}
        guestSymbol={PlayerSymbol.O}
      />,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });
});
