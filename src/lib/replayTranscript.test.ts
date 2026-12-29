import { describe, expect, it } from "vitest";
import {
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "../game/constants";
import { type GameState, type Move } from "../game/logic";
import { encodeReplayCode } from "./replayCode";
import { buildReplayUrl, projectReplayStates, readReplayLink } from "./replayLink";
import { finishedRoundReplay, roundTranscript } from "./replayTranscript";

const placement = (to: number): Move => ({ from: null, to });
const shift = (from: number, to: number): Move => ({ from, to });

const VANISH_WIN: Move[] = [
  placement(0),
  placement(3),
  placement(1),
  placement(4),
  placement(2),
];

const VANISH_EVICTIONS: Move[] = [
  placement(0),
  placement(1),
  placement(4),
  placement(5),
  placement(7),
  placement(6),
  placement(2),
  placement(8),
];

const MOVE_ROUND: Move[] = [
  placement(0),
  placement(4),
  placement(7),
  placement(1),
  placement(5),
  placement(6),
  shift(0, 8),
];

const SLIDE_ROUND: Move[] = [
  placement(0),
  placement(4),
  placement(7),
  placement(1),
  placement(5),
  placement(6),
  shift(0, 3),
];

const finishedState = (
  variant: GameVariant,
  moves: readonly Move[],
  winner: PlayerSymbol | null = PlayerSymbol.X,
): GameState => {
  const states = projectReplayStates(variant, moves);
  if (states === null) throw new Error("fixture moves must replay cleanly");
  const state = states[states.length - 1]!;
  state.players[PlayerSymbol.X].username = "Ada";
  state.players[PlayerSymbol.O].username = "Bob";
  state.gameMode = GameModes.VS_FRIEND;
  state.gameStatus = GameStatus.COMPLETED;
  state.winner = winner;
  return state;
};

describe("finishedRoundReplay", () => {
  it("returns the replay for a finished local round", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_WIN);
    expect(finishedRoundReplay(state, GameModes.VS_FRIEND, VANISH_WIN)).toEqual({
      variant: GameVariants.VANISH,
      moves: VANISH_WIN,
      gameState: state,
    });
  });

  it("accepts a finished round against the computer", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_WIN);
    expect(
      finishedRoundReplay(state, GameModes.VS_COMPUTER, VANISH_WIN),
    ).not.toBeNull();
  });

  it("requires a complete reproducible history for an online round", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_WIN);
    state.gameMode = GameModes.ONLINE;
    expect(finishedRoundReplay(state, GameModes.ONLINE, VANISH_WIN)?.moves).toEqual(VANISH_WIN);
    expect(finishedRoundReplay(state, GameModes.ONLINE, undefined)).toBeNull();
    expect(finishedRoundReplay(state, GameModes.ONLINE, VANISH_WIN.slice(1))).toBeNull();
    expect(finishedRoundReplay(state, GameModes.ONLINE, [...VANISH_WIN.slice(0, 4), placement(8)])).toBeNull();
  });

  it("rejects a round that has not finished", () => {
    const live = finishedState(GameVariants.VANISH, VANISH_WIN);
    live.gameStatus = GameStatus.ACTIVE;
    live.winner = null;
    expect(finishedRoundReplay(live, GameModes.VS_FRIEND, VANISH_WIN)).toBeNull();

    const waiting = finishedState(GameVariants.VANISH, VANISH_WIN);
    waiting.gameStatus = GameStatus.WAITING;
    waiting.winner = null;
    expect(finishedRoundReplay(waiting, GameModes.VS_FRIEND, VANISH_WIN)).toBeNull();
  });

  it("rejects a missing or mismatched move list", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_WIN);
    expect(finishedRoundReplay(state, GameModes.VS_FRIEND, undefined)).toBeNull();
    expect(
      finishedRoundReplay(state, GameModes.VS_FRIEND, VANISH_WIN.slice(0, 3)),
    ).toBeNull();
  });

  it("rejects moves that do not reproduce the visible board", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_WIN);
    state.board[8] = PlayerSymbol.O;
    expect(finishedRoundReplay(state, GameModes.VS_FRIEND, VANISH_WIN)).toBeNull();
  });

  it("rejects a round whose claimed winner contradicts the moves", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_WIN);
    state.winner = PlayerSymbol.O;
    expect(finishedRoundReplay(state, GameModes.VS_FRIEND, VANISH_WIN)).toBeNull();

    const draw = finishedState(GameVariants.VANISH, VANISH_EVICTIONS, null);
    draw.winner = PlayerSymbol.X;
    expect(
      finishedRoundReplay(draw, GameModes.VS_FRIEND, VANISH_EVICTIONS),
    ).toBeNull();
  });

  it("accepts a forfeited round whose stored winner is not produced by the moves", () => {
    const forfeitMoves = VANISH_WIN.slice(0, 4);
    const state = finishedState(GameVariants.VANISH, forfeitMoves, PlayerSymbol.X);
    state.gameStatus = GameStatus.COMPLETED;
    state.winner = PlayerSymbol.X;
    state.forfeited = true;
    expect(
      finishedRoundReplay(state, GameModes.VS_FRIEND, forfeitMoves),
    ).not.toBeNull();
  });
});

describe("roundTranscript", () => {
  it("renders a finished Vanish round numbered by pair", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_WIN);
    expect(roundTranscript(state, VANISH_WIN, "2026-12-28")).toBe(
      [
        "Variant: VANISH",
        "Players: Ada (X) vs Bob (O)",
        "Result: X wins",
        "Date: 2026-12-28",
        "",
        "1. a1 a2",
        "2. b1 b2",
        "3. c1 ...",
      ].join("\n"),
    );
  });

  it("annotates Vanish evictions and reports a draw", () => {
    const state = finishedState(GameVariants.VANISH, VANISH_EVICTIONS, null);
    expect(roundTranscript(state, VANISH_EVICTIONS, "2026-12-28")).toBe(
      [
        "Variant: VANISH",
        "Players: Ada (X) vs Bob (O)",
        "Result: Draw",
        "Date: 2026-12-28",
        "",
        "1. a1 b1",
        "2. b2 c2",
        "3. b3 a3",
        "4. c1xa1 c3xb1",
      ].join("\n"),
    );
  });

  it("renders Move relocations as from->to without eviction marks", () => {
    const state = finishedState(GameVariants.MOVE, MOVE_ROUND);
    expect(roundTranscript(state, MOVE_ROUND, "2026-12-28")).toBe(
      [
        "Variant: MOVE",
        "Players: Ada (X) vs Bob (O)",
        "Result: X wins",
        "Date: 2026-12-28",
        "",
        "1. a1 b2",
        "2. b3 b1",
        "3. c2 a3",
        "4. a1->c3 ...",
      ].join("\n"),
    );
  });

  it("renders Slide relocations the same way", () => {
    const state = finishedState(GameVariants.SLIDE, SLIDE_ROUND);
    expect(roundTranscript(state, SLIDE_ROUND, "2026-12-28")).toBe(
      [
        "Variant: SLIDE",
        "Players: Ada (X) vs Bob (O)",
        "Result: X wins",
        "Date: 2026-12-28",
        "",
        "1. a1 b2",
        "2. b3 b1",
        "3. c2 a3",
        "4. a1->a2 ...",
      ].join("\n"),
    );
  });
});

describe("replay link round-trip", () => {
  it("restores the same variant and move sequence through the copied link", () => {
    const rounds: Array<{ variant: GameVariant; moves: Move[] }> = [
      { variant: GameVariants.VANISH, moves: VANISH_WIN },
      { variant: GameVariants.MOVE, moves: MOVE_ROUND },
      { variant: GameVariants.SLIDE, moves: SLIDE_ROUND },
    ];
    for (const { variant, moves } of rounds) {
      const url = buildReplayUrl(
        "https://ttt.example/play",
        encodeReplayCode({ variant, moves }),
      );
      const link = readReplayLink(new URL(url).search);
      expect(link.kind).toBe("ready");
      if (link.kind !== "ready") continue;
      expect(link.variant).toBe(variant);
      expect(link.moves).toEqual(moves);
    }
  });
});
