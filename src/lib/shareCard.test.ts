import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Color, PlayerSymbol } from "@/game/constants";
import { freshGameState, type GameState } from "@/game/logic";
import { CASING_LIGHT, PALETTE } from "@/game/palette";
import { drawCard, shareCardBlob, type ShareCardText } from "./shareCard";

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

const cardText = (overrides: Partial<ShareCardText> = {}): ShareCardText => ({
  headline: "Ada wins!",
  url: "https://example.com/?puzzle=vABC",
  appName: "Tic Tac Toe Disappear",
  ...overrides,
});

const draw = (state: GameState, text: ShareCardText = cardText()): RecordedOp[] => {
  const { ctx, calls } = recordingContext();
  drawCard(ctx, 600, 760, state, text, PALETTE);
  return calls;
};

const callsFor = (calls: RecordedOp[], op: string): RecordedOp[] =>
  calls.filter((call) => call.op === op);

const fillRects = (calls: RecordedOp[]): number[][] =>
  callsFor(calls, "fillRect").map((call) => call.args as number[]);

const fillTexts = (calls: RecordedOp[]): unknown[] =>
  callsFor(calls, "fillText").map((call) => call.args[0]);

const strokeStyles = (calls: RecordedOp[]): unknown[] =>
  calls.filter((call) => call.op === "set strokeStyle").map((call) => call.args[0]);

const fillStyles = (calls: RecordedOp[]): unknown[] =>
  calls.filter((call) => call.op === "set fillStyle").map((call) => call.args[0]);

describe("drawCard board", () => {
  it("draws nine square cells laid out as a 3x3 grid", () => {
    const cells = fillRects(draw(stateWith())).filter(([, , w, h]) => w === h);
    expect(cells).toHaveLength(9);
    expect(new Set(cells.map(([x]) => x)).size).toBe(3);
    expect(new Set(cells.map(([, y]) => y)).size).toBe(3);
  });

  it("fills an occupied cell with the player's chip colour", () => {
    const calls = draw(stateWith([PlayerSymbol.X, null, null, null, null, null, null, null, null]));
    expect(fillStyles(calls)).toContain(PALETTE[Color.BLUE].chip);
  });

  it("strokes a mark in the player's light mark colour", () => {
    const calls = draw(stateWith([PlayerSymbol.O, null, null, null, null, null, null, null, null]));
    expect(strokeStyles(calls)).toContain(PALETTE[Color.RED].markLight);
  });

  it("takes the yellow mark's casing from the palette", () => {
    const base = freshGameState();
    const state = stateWith([PlayerSymbol.X, null, null, null, null, null, null, null, null], {
      players: {
        ...base.players,
        [PlayerSymbol.X]: { ...base.players[PlayerSymbol.X], color: Color.YELLOW },
      },
    });
    expect(strokeStyles(draw(state))).toContain(CASING_LIGHT[Color.YELLOW]);
  });

  it("traces every subpath of a mark", () => {
    const xCalls = draw(stateWith([PlayerSymbol.X, null, null, null, null, null, null, null, null]));
    expect(callsFor(xCalls, "moveTo")).toHaveLength(2);
    expect(callsFor(xCalls, "lineTo")).toHaveLength(2);

    const oCalls = draw(stateWith([PlayerSymbol.O, null, null, null, null, null, null, null, null]));
    expect(callsFor(oCalls, "moveTo")).toHaveLength(1);
    expect(callsFor(oCalls, "arc")).toHaveLength(1);
  });

  it("rings the mark that vanishes next and only that one", () => {
    const board = [PlayerSymbol.X, null, null, null, null, null, null, null, null];
    const plain = callsFor(draw(stateWith(board)), "strokeRect").length;
    const calls = draw(
      stateWith(board, { nextToRemove: { [PlayerSymbol.X]: 0, [PlayerSymbol.O]: null } }),
    );
    expect(callsFor(calls, "strokeRect")).toHaveLength(plain + 1);
    const dashes = callsFor(calls, "setLineDash").map((call) => call.args[0]);
    expect(dashes).toContainEqual([6, 6]);
    expect(dashes).toContainEqual([]);
  });

  it("rings the due mark of each player when neither is null", () => {
    const board = [
      PlayerSymbol.X,
      null,
      PlayerSymbol.O,
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    const plain = callsFor(draw(stateWith(board)), "strokeRect").length;
    const calls = draw(
      stateWith(board, { nextToRemove: { [PlayerSymbol.X]: 0, [PlayerSymbol.O]: 2 } }),
    );
    expect(callsFor(calls, "strokeRect")).toHaveLength(plain + 2);
    const dashes = callsFor(calls, "setLineDash").map((call) => call.args[0]);
    expect(dashes.filter((d) => Array.isArray(d) && d[0] === 6 && d[1] === 6)).toHaveLength(2);
  });

  it("leaves marks unringed when nothing is due to vanish", () => {
    const calls = draw(stateWith([PlayerSymbol.X, null, null, null, null, null, null, null, null]));
    const dashes = callsFor(calls, "setLineDash").map((call) => call.args[0]);
    expect(dashes).not.toContainEqual([6, 6]);
  });

  it("draws no dashed ring when winningCombination is non-null even with nextToRemove set", () => {
    const board = [
      PlayerSymbol.X,
      PlayerSymbol.X,
      PlayerSymbol.X,
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    const calls = draw(
      stateWith(board, {
        winner: PlayerSymbol.X,
        winningCombination: [0, 1, 2],
        nextToRemove: { [PlayerSymbol.X]: 0, [PlayerSymbol.O]: null },
      }),
    );
    const dashes = callsFor(calls, "setLineDash").map((call) => call.args[0]);
    expect(dashes).not.toContainEqual([6, 6]);
  });

  it("draws the winning line in the winner's chip colour", () => {
    const state = stateWith(EMPTY_BOARD, {
      winner: PlayerSymbol.X,
      winningCombination: [0, 1, 2],
    });
    const calls = draw(state);
    expect(callsFor(calls, "moveTo")).toHaveLength(1);
    expect(callsFor(calls, "lineTo")).toHaveLength(2);
    expect(strokeStyles(calls)).toContain(PALETTE[Color.BLUE].chip);
  });

  it("draws no winning line without a winning combination", () => {
    const calls = draw(stateWith(EMPTY_BOARD, { winner: PlayerSymbol.X }));
    expect(callsFor(calls, "lineTo")).toHaveLength(0);
  });
});

describe("drawCard text", () => {
  it("prints the headline, the app name and the supplied url", () => {
    const texts = fillTexts(draw(stateWith()));
    expect(texts).toContain("Ada wins!");
    expect(texts).toContain("Tic Tac Toe Disappear");
    expect(texts).toContain("https://example.com/?puzzle=vABC");
  });

  it("prints whatever copy it is handed, so the card follows the locale", () => {
    const texts = fillTexts(
      draw(stateWith(), cardText({ headline: "¡Gana Ada!", appName: "Tic Tac Toe Disappear" })),
    );
    expect(texts).toContain("¡Gana Ada!");
  });

  it("is deterministic: equal inputs produce identical call sequences", () => {
    const state = stateWith([PlayerSymbol.X, null, PlayerSymbol.O, null, PlayerSymbol.X, null, PlayerSymbol.O, null, null], {
      nextToRemove: { [PlayerSymbol.X]: 0, [PlayerSymbol.O]: 2 },
    });
    expect(JSON.stringify(draw(state))).toBe(JSON.stringify(draw(state)));
  });
});

describe("shareCardBlob", () => {
  class FakeCanvas {
    width = 0;
    height = 0;
    getContext(): CanvasRenderingContext2D | null {
      return null;
    }
    toBlob(_callback: BlobCallback): void {}
  }

  beforeEach(() => {
    vi.stubGlobal("HTMLCanvasElement", FakeCanvas);
    vi.stubGlobal("document", { createElement: () => new FakeCanvas() });
    vi.spyOn(FakeCanvas.prototype, "getContext").mockImplementation(
      () =>
        new Proxy(
          {},
          {
            get: () => () => {},
            set: () => true,
          },
        ) as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(FakeCanvas.prototype, "toBlob").mockImplementation(
      (callback: BlobCallback) => {
        callback(new Blob(["png"], { type: "image/png" }));
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("resolves to a PNG blob", async () => {
    const blob = await shareCardBlob(stateWith(), cardText(), PALETTE);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeGreaterThan(0);
  });

  it("rejects when there is no DOM canvas to draw on", async () => {
    vi.stubGlobal("document", undefined);
    await expect(shareCardBlob(stateWith(), cardText(), PALETTE)).rejects.toThrow(
      "requires a DOM canvas",
    );
  });

  it("rejects when the canvas cannot produce a blob", async () => {
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation(
      (callback: BlobCallback) => {
        callback(null);
      },
    );
    await expect(shareCardBlob(stateWith(), cardText(), PALETTE)).rejects.toThrow();
  });
});
