import { describe, expect, it } from "vitest";
import { GameStatus, GameVariants, PlayerSymbol } from "@/game/constants";
import { isGameActive } from "@/game/logic";
import { encodeReplayCode } from "./replayCode";
import {
  NO_REPLAY_LINK,
  buildReplayUrl,
  projectReplayStates,
  readReplayLink,
} from "./replayLink";

const place = (to: number) => ({ from: null as number | null, to });

const VANISH_X_WIN = [place(0), place(3), place(1), place(4), place(2)];
const MOVE_RELOCATION = [
  place(5),
  place(0),
  place(7),
  place(8),
  place(2),
  place(6),
  { from: 5, to: 4 },
];
const SLIDE_RELOCATION = [
  place(4),
  place(0),
  place(2),
  place(6),
  place(8),
  place(5),
  { from: 4, to: 3 },
];

describe("projectReplayStates", () => {
  it("projects a finished Vanish line from the empty board through the winning ply", () => {
    const states = projectReplayStates(GameVariants.VANISH, VANISH_X_WIN);
    expect(states).not.toBeNull();
    if (states === null) return;
    expect(states).toHaveLength(VANISH_X_WIN.length + 1);
    expect(states[0]?.board).toEqual(Array(9).fill(null));
    expect(states[0]?.moveCount).toBe(0);
    expect(isGameActive(states[0]!)).toBe(true);
    const last = states[states.length - 1];
    expect(last?.winner).toBe(PlayerSymbol.X);
    expect(last?.winningCombination).toEqual([0, 1, 2]);
    expect(last?.gameStatus).toBe(GameStatus.COMPLETED);
    expect(last?.moveCount).toBe(5);
  });

  it("accepts a legal Move relocation", () => {
    const states = projectReplayStates(GameVariants.MOVE, MOVE_RELOCATION);
    expect(states).not.toBeNull();
    if (states === null) return;
    const last = states[states.length - 1];
    expect(last?.board[5]).toBeNull();
    expect(last?.board[4]).toBe(PlayerSymbol.X);
    expect(last?.moves[PlayerSymbol.X]).toEqual([7, 2, 4]);
  });

  it("accepts a legal Slide relocation", () => {
    const states = projectReplayStates(GameVariants.SLIDE, SLIDE_RELOCATION);
    expect(states).not.toBeNull();
    if (states === null) return;
    const last = states[states.length - 1];
    expect(last?.board[4]).toBeNull();
    expect(last?.board[3]).toBe(PlayerSymbol.X);
  });

  it("rejects an illegal relocation", () => {
    const illegalSlide = [
      place(0),
      place(4),
      place(2),
      place(6),
      place(8),
      place(5),
      { from: 0, to: 7 },
    ];
    expect(projectReplayStates(GameVariants.SLIDE, illegalSlide)).toBeNull();
  });

  it("rejects a move after the winning ply", () => {
    const afterWin = [...VANISH_X_WIN, place(5)];
    expect(projectReplayStates(GameVariants.VANISH, afterWin)).toBeNull();
  });
});

describe("readReplayLink", () => {
  it("returns absent when there is no replay param", () => {
    expect(readReplayLink("")).toBe(NO_REPLAY_LINK);
    expect(readReplayLink("?play=abc")).toBe(NO_REPLAY_LINK);
  });

  it("returns invalid for an empty, truncated or illegal code", () => {
    expect(readReplayLink("?replay=")).toEqual({ kind: "invalid" });
    expect(readReplayLink("?replay=%20")).toEqual({ kind: "invalid" });
    const code = encodeReplayCode({ variant: GameVariants.VANISH, moves: VANISH_X_WIN });
    expect(readReplayLink(`?replay=${code.slice(0, -2)}`)).toEqual({ kind: "invalid" });
    const illegal = encodeReplayCode({
      variant: GameVariants.SLIDE,
      moves: [
        place(0),
        place(4),
        place(2),
        place(6),
        place(8),
        place(5),
        { from: 0, to: 7 },
      ],
    });
    expect(readReplayLink(`?replay=${illegal}`)).toEqual({ kind: "invalid" });
  });

  it("returns a ready link with projected states for a finished Vanish line", () => {
    const code = encodeReplayCode({ variant: GameVariants.VANISH, moves: VANISH_X_WIN });
    const link = readReplayLink(`?replay=${code}`);
    expect(link.kind).toBe("ready");
    if (link.kind !== "ready") return;
    expect(link.variant).toBe(GameVariants.VANISH);
    expect(link.moves).toEqual(VANISH_X_WIN);
    expect(link.states).toHaveLength(6);
    expect(link.states[0]?.board).toEqual(Array(9).fill(null));
    expect(link.states[5]?.winner).toBe(PlayerSymbol.X);
  });
});

describe("buildReplayUrl", () => {
  it("replaces an existing replay param and preserves unrelated params and hash", () => {
    const url = buildReplayUrl(
      "https://example.com/?foo=1&replay=old&bar=2#frag",
      "newCode",
    );
    expect(url).toBe("https://example.com/?foo=1&bar=2&replay=newCode#frag");
  });
});
