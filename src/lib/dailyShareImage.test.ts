import { beforeEach, describe, expect, it } from "vitest";
import { Color, PlayerSymbol, SymbolShape } from "@/game/constants";
import { freshGameState, type GameState } from "@/game/logic";
import { PALETTE } from "@/game/palette";
import { dailyPuzzlePosition } from "@/lib/dailyPuzzleLink";
import { setLocale } from "@/i18n/language";
import {
  dailyShareImageModel,
  renderDailyShareImagePng,
  type DailyShareCanvasLike,
  type DailyShareImageModel,
} from "./dailyShareImage";

interface RecordedOp {
  op: string;
  args: unknown[];
}

const recordingContext = () => {
  const calls: RecordedOp[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop as string];
      const value = (...args: unknown[]) => {
        calls.push({ op: String(prop), args });
      };
      t[prop as string] = value;
      return value;
    },
    set(_t, prop, value) {
      calls.push({ op: `set ${String(prop)}`, args: [value] });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
};

const EMPTY_BOARD: GameState["board"] = Array(9).fill(null);

const stateWith = (
  board: GameState["board"] = EMPTY_BOARD,
  overrides: Partial<GameState> = {},
): GameState => ({ ...freshGameState(), board, ...overrides });

const PNG_BLOB = new Blob(["png"], { type: "image/png" });

const fakeCanvas = (
  ctx: CanvasRenderingContext2D | null,
  blob: Blob | null = PNG_BLOB,
): DailyShareCanvasLike => ({
  width: 0,
  height: 0,
  getContext: () => ctx,
  toBlob: (callback: BlobCallback) => callback(blob),
});

const modelWith = (
  board: GameState["board"],
  overrides: Partial<GameState> = {},
  isoDate = "2026-12-27",
): DailyShareImageModel =>
  dailyShareImageModel(stateWith(board, overrides), isoDate);

const callsFor = (calls: RecordedOp[], op: string): RecordedOp[] =>
  calls.filter((call) => call.op === op);

const fillRects = (calls: RecordedOp[]): number[][] =>
  callsFor(calls, "fillRect").map((call) => call.args as number[]);

const strokeRects = (calls: RecordedOp[]): number[][] =>
  callsFor(calls, "strokeRect").map((call) => call.args as number[]);

const fillTexts = (calls: RecordedOp[]): unknown[] =>
  callsFor(calls, "fillText").map((call) => call.args[0]);

const strokeStyles = (calls: RecordedOp[]): unknown[] =>
  calls.filter((call) => call.op === "set strokeStyle").map((call) => call.args[0]);

const lineDashes = (calls: RecordedOp[]): unknown[] =>
  callsFor(calls, "setLineDash").map((call) => call.args[0]);

const dashedRings = (calls: RecordedOp[]): unknown[] =>
  lineDashes(calls).filter(
    (dash) => Array.isArray(dash) && dash[0] === 6 && dash[1] === 6,
  );

const squareCells = (calls: RecordedOp[]): number[][] =>
  fillRects(calls).filter(([, , w, h]) => w === h && w > 100);

beforeEach(() => {
  setLocale("en");
});

describe("dailyShareImageModel", () => {
  it("carries the nine cells, per-side vanish marks, side to move and the date", () => {
    const board: GameState["board"] = [
      PlayerSymbol.X,
      null,
      PlayerSymbol.O,
      null,
      PlayerSymbol.X,
      null,
      null,
      PlayerSymbol.O,
      null,
    ];
    const state = stateWith(board, {
      currentPlayer: PlayerSymbol.O,
      nextToRemove: { [PlayerSymbol.X]: 4, [PlayerSymbol.O]: 7 },
      players: {
        ...freshGameState().players,
        [PlayerSymbol.X]: {
          ...freshGameState().players[PlayerSymbol.X],
          color: Color.PURPLE,
          shape: SymbolShape.STAR,
        },
      },
    });

    const model = dailyShareImageModel(state, "2026-12-27");

    expect(model.cells).toEqual(board);
    expect(model.cells).toHaveLength(9);
    expect(
      model.cells.every(
        (cell) => cell === null || cell === PlayerSymbol.X || cell === PlayerSymbol.O,
      ),
    ).toBe(true);
    expect(model.nextToRemove).toEqual({
      [PlayerSymbol.X]: 4,
      [PlayerSymbol.O]: 7,
    });
    expect(model.currentPlayer).toBe(PlayerSymbol.O);
    expect(model.sides[PlayerSymbol.X]).toEqual({
      color: Color.PURPLE,
      shape: SymbolShape.STAR,
    });
    expect(model.sides[PlayerSymbol.O]).toEqual({
      color: Color.RED,
      shape: SymbolShape.O,
    });
    expect(model.dateLabel).toBe("2026-12-27");
    expect(model.turnLabel).toBe("O to move");
    expect(model.title).toBe("Tic Tac Toe — daily puzzle");
  });

  it("keeps only marks in the cells — no move, hint or solution data", () => {
    const board: GameState["board"] = [
      PlayerSymbol.X,
      null,
      null,
      null,
      PlayerSymbol.O,
      null,
      null,
      null,
      null,
    ];
    const model = modelWith(board, {
      nextToRemove: { [PlayerSymbol.X]: 0, [PlayerSymbol.O]: null },
    });

    expect(Object.keys(model).sort()).toEqual([
      "cells",
      "currentPlayer",
      "dateLabel",
      "nextToRemove",
      "sides",
      "title",
      "turnLabel",
    ]);
    for (const cell of model.cells) {
      expect(cell === null || cell === PlayerSymbol.X || cell === PlayerSymbol.O).toBe(true);
    }
  });

  it("reads a real daily position without leaking the forced win", async () => {
    const state = dailyPuzzlePosition("2026-12-27");
    if (state === null) throw new Error("expected a daily puzzle position");
    const model = dailyShareImageModel(state, "2026-12-27");

    expect(model.cells).toEqual(state.board);
    expect(model.currentPlayer).toBe(PlayerSymbol.X);
    expect(model.dateLabel).toBe("2026-12-27");

    const { ctx, calls } = recordingContext();
    const blob = await renderDailyShareImagePng(model, fakeCanvas(ctx));
    expect(blob).toBeInstanceOf(Blob);

    const flagged = [model.nextToRemove[PlayerSymbol.X], model.nextToRemove[PlayerSymbol.O]]
      .filter((index) => index !== null);
    expect(dashedRings(calls)).toHaveLength(flagged.length);
    expect(strokeRects(calls)).toHaveLength(9 + flagged.length);
  });
});

describe("renderDailyShareImagePng", () => {
  const model = (): DailyShareImageModel =>
    modelWith(
      [
        PlayerSymbol.X,
        null,
        PlayerSymbol.O,
        null,
        PlayerSymbol.X,
        null,
        PlayerSymbol.O,
        null,
        null,
      ],
      {
        nextToRemove: { [PlayerSymbol.X]: 0, [PlayerSymbol.O]: 6 },
        currentPlayer: PlayerSymbol.X,
      },
    );

  it("draws a 3x3 grid and resolves to a PNG blob", async () => {
    const { ctx, calls } = recordingContext();
    const canvas = fakeCanvas(ctx);

    const blob = await renderDailyShareImagePng(model(), canvas);

    expect(blob).toBeInstanceOf(Blob);
    expect(blob?.type).toBe("image/png");
    expect(canvas.width).toBeGreaterThan(0);
    expect(canvas.height).toBeGreaterThan(0);

    const cells = squareCells(calls);
    expect(cells).toHaveLength(9);
    expect(new Set(cells.map(([x]) => x)).size).toBe(3);
    expect(new Set(cells.map(([, y]) => y)).size).toBe(3);
  });

  it("prints the date and side-to-move line with the title", async () => {
    const { ctx, calls } = recordingContext();
    await renderDailyShareImagePng(model(), fakeCanvas(ctx));

    const texts = fillTexts(calls);
    expect(texts).toContain("Tic Tac Toe — daily puzzle");
    expect(texts).toContain("2026-12-27 · X to move");
  });

  it("strokes marks in the players' palette colours", async () => {
    const { ctx, calls } = recordingContext();
    await renderDailyShareImagePng(model(), fakeCanvas(ctx));

    const styles = strokeStyles(calls);
    expect(styles).toContain(PALETTE[Color.BLUE].markLight);
    expect(styles).toContain(PALETTE[Color.RED].markLight);
  });

  it("rings each side's next-to-vanish cell and nothing else", async () => {
    const { ctx, calls } = recordingContext();
    await renderDailyShareImagePng(model(), fakeCanvas(ctx));

    expect(dashedRings(calls)).toHaveLength(2);
    expect(lineDashes(calls)).toContainEqual([]);
    expect(strokeRects(calls)).toHaveLength(9 + 2);
  });

  it("leaves cells unringed when nothing is due to vanish", async () => {
    const quiet = modelWith(
      [PlayerSymbol.X, null, null, null, null, null, null, null, null],
      { currentPlayer: PlayerSymbol.X },
    );
    const { ctx, calls } = recordingContext();
    await renderDailyShareImagePng(quiet, fakeCanvas(ctx));

    expect(dashedRings(calls)).toHaveLength(0);
    expect(strokeRects(calls)).toHaveLength(9);
  });

  it("resolves null instead of throwing when the canvas has no 2d context", async () => {
    const blob = await renderDailyShareImagePng(model(), fakeCanvas(null));
    expect(blob).toBeNull();
  });

  it("resolves null when the canvas cannot encode a blob", async () => {
    const { ctx } = recordingContext();
    const blob = await renderDailyShareImagePng(model(), fakeCanvas(ctx, null));
    expect(blob).toBeNull();
  });

  it("resolves null when drawing itself fails", async () => {
    const canvas: DailyShareCanvasLike = {
      width: 0,
      height: 0,
      getContext: () => {
        throw new Error("no canvas");
      },
      toBlob: (callback: BlobCallback) => callback(PNG_BLOB),
    };
    const blob = await renderDailyShareImagePng(model(), canvas);
    expect(blob).toBeNull();
  });

  it("resolves null without a canvas when there is no document", async () => {
    const blob = await renderDailyShareImagePng(model());
    expect(blob).toBeNull();
  });
});
