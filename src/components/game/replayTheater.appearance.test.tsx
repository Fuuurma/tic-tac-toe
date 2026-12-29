"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import type { ArchivedMatch } from "@/lib/matchHistory";
import { replayForArchivedMatch } from "@/lib/matchHistory";
import { SHAPE_GEOMETRY, toSvgPath } from "@/game/shapeGeometry";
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

const APPEARANCE = {
  [PlayerSymbol.X]: { color: Color.PURPLE, shape: SymbolShape.STAR },
  [PlayerSymbol.O]: { color: Color.GRAY, shape: SymbolShape.HEART },
} as const;

const COLOR_CLASS: Record<Color, string> = {
  [Color.BLUE]: "text-mark-blue",
  [Color.GREEN]: "text-mark-green",
  [Color.YELLOW]: "text-mark-yellow",
  [Color.ORANGE]: "text-mark-orange",
  [Color.RED]: "text-mark-red",
  [Color.PINK]: "text-mark-pink",
  [Color.PURPLE]: "text-mark-purple",
  [Color.GRAY]: "text-mark-gray",
};

const shapePath = (shape: SymbolShape): string =>
  SHAPE_GEOMETRY[shape].paths.map(toSvgPath).join(" ");

const archivedOnlineMatch = (): ArchivedMatch => ({
  id: "archived-online-appearance",
  playedAt: "2026-12-20T10:00:00.000Z",
  variant: GameVariants.VANISH,
  mode: GameModes.ONLINE,
  players: { X: "Ada", O: "Bob" },
  appearance: APPEARANCE,
  winner: PlayerSymbol.X,
  moves: VANISH_EVICTION,
});

const cellButtons = () =>
  screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label")?.startsWith("Row "));

const SHAPE_LABEL: Record<PlayerSymbol, string> = {
  [PlayerSymbol.X]: "Star",
  [PlayerSymbol.O]: "Heart",
};

const markOwner = (label: string): PlayerSymbol | null => {
  if (label.includes(`occupied by ${SHAPE_LABEL[PlayerSymbol.X]}`)) return PlayerSymbol.X;
  if (label.includes(`occupied by ${SHAPE_LABEL[PlayerSymbol.O]}`)) return PlayerSymbol.O;
  return null;
};

const expectMarksMatchAppearance = () => {
  const seen: PlayerSymbol[] = [];
  for (const cell of cellButtons()) {
    const owner = markOwner(cell.getAttribute("aria-label") ?? "");
    if (owner === null) continue;
    seen.push(owner);
    const appearance = APPEARANCE[owner];
    const svg = cell.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("class")).toContain(COLOR_CLASS[appearance.color]);
    const paths = Array.from(svg?.querySelectorAll("path") ?? []);
    const ds = paths.map((path) => path.getAttribute("d"));
    expect(ds).toContain(shapePath(appearance.shape));
  }
  return seen;
};

describe("ReplayTheater archived appearance", () => {
  it("renders each player's archived color and shape at every ply through the final board", () => {
    const replay = replayForArchivedMatch(archivedOnlineMatch());
    if (replay === null) throw new Error("expected replay");

    const onExit = vi.fn();
    render(
      <ReplayTheater variant={replay.variant} states={replay.states} onExit={onExit} />,
    );

    expect(replay.states).toHaveLength(VANISH_EVICTION.length + 1);
    expect(screen.getByText(`Step 0 of ${VANISH_EVICTION.length}`)).toBeTruthy();
    expect(expectMarksMatchAppearance()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText(`Step 1 of ${VANISH_EVICTION.length}`)).toBeTruthy();
    expect(expectMarksMatchAppearance()).toEqual([PlayerSymbol.X]);

    fireEvent.click(screen.getByRole("button", { name: "Last step" }));
    expect(screen.getByText(`Step ${VANISH_EVICTION.length} of ${VANISH_EVICTION.length}`)).toBeTruthy();

    const finalSeen = expectMarksMatchAppearance();
    expect(finalSeen).toContain(PlayerSymbol.X);
    expect(finalSeen).toContain(PlayerSymbol.O);

    const final = replay.states[replay.states.length - 1];
    const occupied = cellButtons()
      .map((cell, index) => ({ index, owner: markOwner(cell.getAttribute("aria-label") ?? "") }))
      .filter((cell): cell is { index: number; owner: PlayerSymbol } => cell.owner !== null);
    const expectedOccupied = final.board
      .map((owner, index) => ({ index, owner }))
      .filter((cell): cell is { index: number; owner: PlayerSymbol } => cell.owner !== null);
    expect(occupied).toEqual(expectedOccupied);
  });
});
