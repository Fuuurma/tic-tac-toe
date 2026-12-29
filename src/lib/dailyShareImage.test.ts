import { beforeEach, describe, expect, it } from "vitest";
import { Color, PlayerSymbol, SymbolShape } from "@/game/constants";
import { freshGameState, type GameState } from "@/game/logic";
import { PALETTE, hexToRgb } from "@/game/palette";
import { dailyPuzzlePosition } from "@/lib/dailyPuzzleLink";
import { en } from "@/i18n/en";
import { es } from "@/i18n/es";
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
  fillStyle?: unknown;
  strokeStyle?: unknown;
}

const recordingContext = () => {
  const calls: RecordedOp[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop as string];
      const value = (...args: unknown[]) => {
        calls.push({
          op: String(prop),
          args,
          fillStyle: t.fillStyle,
          strokeStyle: t.strokeStyle,
        });
      };
      t[prop as string] = value;
      return value;
    },
    set(t, prop, value) {
      t[prop as string] = value;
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

interface RoundRectOutcome {
  rect: number[];
  action: "fill" | "stroke";
  fillStyle?: unknown;
  strokeStyle?: unknown;
}

const roundRectOutcomes = (calls: RecordedOp[]): RoundRectOutcome[] =>
  calls.flatMap((call, index) => {
    if (call.op !== "roundRect") return [];
    const action = calls[index + 1];
    if (action?.op !== "fill" && action?.op !== "stroke") return [];
    return [{
      rect: call.args.slice(0, 4) as number[],
      action: action.op,
      fillStyle: action.fillStyle,
      strokeStyle: action.strokeStyle,
    }];
  });

const smallSquareOutcomes = (calls: RecordedOp[], action: "fill" | "stroke") =>
  roundRectOutcomes(calls).filter(
    (outcome) =>
      outcome.action === action &&
      outcome.rect[2] === outcome.rect[3] &&
      outcome.rect[2] > 100 &&
      outcome.rect[2] < 200,
  );

const sameRect = (a: number[], b: number[]): boolean =>
  a.every((value, index) => value === b[index]);

const filledCells = (calls: RecordedOp[]): RoundRectOutcome[] =>
  smallSquareOutcomes(calls, "fill");

const smallStrokedSquares = (calls: RecordedOp[]): RoundRectOutcome[] =>
  smallSquareOutcomes(calls, "stroke");

const strokedCellBorders = (calls: RecordedOp[]): RoundRectOutcome[] => {
  const cells = filledCells(calls);
  return smallStrokedSquares(calls).filter((outcome) =>
    cells.some((cell) => sameRect(cell.rect, outcome.rect)),
  );
};

const vanishRingOutcomes = (calls: RecordedOp[]): RoundRectOutcome[] => {
  const cells = filledCells(calls);
  return smallSquareOutcomes(calls, "stroke").filter(
    (outcome) => !cells.some((cell) => sameRect(cell.rect, outcome.rect)),
  );
};

const luminance = (hex: string): number => {
  const linear = (channel: number) =>
    (channel /= 255) <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = hexToRgb(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const ringContrastAgainstTile = (calls: RecordedOp[]): number[] => {
  const cells = filledCells(calls);
  return vanishRingOutcomes(calls).map((ring) => {
    const tile = cells.find(
      (cell) =>
        ring.rect[0] > cell.rect[0] &&
        ring.rect[1] > cell.rect[1] &&
        ring.rect[0] + ring.rect[2] < cell.rect[0] + cell.rect[2] &&
        ring.rect[1] + ring.rect[3] < cell.rect[1] + cell.rect[3],
    );
    if (
      tile === undefined ||
      typeof tile.fillStyle !== "string" ||
      typeof ring.strokeStyle !== "string"
    ) {
      return 0;
    }
    return contrast(ring.strokeStyle, tile.fillStyle);
  });
};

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
  filledCells(calls).map((outcome) => outcome.rect);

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
    expect(model.turnLabel).toBe("O's turn");
    expect(model.title).toBe("Tic Tac Toe: daily puzzle");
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
    expect(smallStrokedSquares(calls)).toHaveLength(9 + flagged.length);
    expect(vanishRingOutcomes(calls)).toHaveLength(flagged.length);
    for (const ratio of ringContrastAgainstTile(calls)) {
      expect(ratio).toBeGreaterThanOrEqual(3);
    }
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
    expect(texts).toContain("Tic Tac Toe: daily puzzle");
    expect(texts).toContain("2026-12-27 · X's turn");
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
    expect(smallStrokedSquares(calls)).toHaveLength(9 + 2);
    expect(strokedCellBorders(calls)).toHaveLength(9);
    expect(vanishRingOutcomes(calls)).toHaveLength(2);
  });

  it("keeps marked tiles light enough for the palette marks", async () => {
    const { ctx, calls } = recordingContext();
    await renderDailyShareImagePng(model(), fakeCanvas(ctx));

    const cells = filledCells(calls);
    const top = Math.min(...cells.map((cell) => cell.rect[1]));
    const left = Math.min(...cells.map((cell) => cell.rect[0]));
    const right = Math.max(...cells.map((cell) => cell.rect[0]));
    const xTile = cells.find((cell) => cell.rect[0] === left && cell.rect[1] === top);
    const oTile = cells.find((cell) => cell.rect[0] === right && cell.rect[1] === top);

    expect(typeof xTile?.fillStyle).toBe("string");
    expect(typeof oTile?.fillStyle).toBe("string");
    expect(xTile?.fillStyle).not.toBe(PALETTE[Color.BLUE].chip);
    expect(oTile?.fillStyle).not.toBe(PALETTE[Color.RED].chip);
    expect(contrast(PALETTE[Color.BLUE].markLight, String(xTile?.fillStyle))).toBeGreaterThanOrEqual(2.9);
    expect(contrast(PALETTE[Color.RED].markLight, String(oTile?.fillStyle))).toBeGreaterThanOrEqual(2.9);
  });

  it("leaves cells unringed when nothing is due to vanish", async () => {
    const quiet = modelWith(
      [PlayerSymbol.X, null, null, null, null, null, null, null, null],
      { currentPlayer: PlayerSymbol.X },
    );
    const { ctx, calls } = recordingContext();
    await renderDailyShareImagePng(quiet, fakeCanvas(ctx));

    expect(dashedRings(calls)).toHaveLength(0);
    expect(smallStrokedSquares(calls)).toHaveLength(9);
    expect(vanishRingOutcomes(calls)).toHaveLength(0);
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

describe("i18n copy punctuation", () => {
  it("contains no em dash in English or Spanish strings", () => {
    const offenders = [
      ...Object.entries(en).map(([key, value]) => `en ${key}: ${value}`),
      ...Object.entries(es).map(([key, value]) => `es ${key}: ${value}`),
    ].filter((entry) => entry.includes("—"));
    expect(offenders).toEqual([]);
  });
});
