import {
  Color,
  GAME_RULES,
  PlayerSymbol,
  type SymbolShape,
} from "@/game/constants";
import type { GameState } from "@/game/logic";
import { CASING_LIGHT, PALETTE, hexToRgb } from "@/game/palette";
import { SHAPE_GEOMETRY, type ShapePath } from "@/game/shapeGeometry";
import { t } from "@/i18n/language";

export interface DailyShareSide {
  color: Color;
  shape: SymbolShape;
}

export interface DailyShareImageModel {
  cells: readonly (PlayerSymbol | null)[];
  nextToRemove: Record<PlayerSymbol, number | null>;
  currentPlayer: PlayerSymbol;
  sides: Record<PlayerSymbol, DailyShareSide>;
  title: string;
  dateLabel: string;
  turnLabel: string;
}

export interface DailyShareCanvasLike {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
  toBlob(callback: BlobCallback, type?: string): void;
}

const CARD_WIDTH = 600;
const CARD_HEIGHT = 760;
const PADDING = 40;
const BOARD_SIDE = 3;
const CELL_GAP = 12;
const CELL_SIZE = (CARD_WIDTH - PADDING * 2 - CELL_GAP * (BOARD_SIDE - 1)) / BOARD_SIDE;
const BOARD_TOP = 190;
const MARK_SCALE = 0.86;
const MARK_UNITS = 7;
const CASING_EXTRA = 4;
const CUE_INSET = 6;
const CUE_DASH: [number, number] = [6, 6];
const TILE_RADIUS = 18;
const WELL_RADIUS = 22;
const WELL_PADDING = 12;
const SURFACE_TINT_ALPHA = 0.06;
const WELL_TINT_ALPHA = 0.12;
const TILE_TINT_ALPHA = 0.08;
const LIGHT_TILE = "#ffffff";
const TITLE_SIZE = 32;
const SUBTITLE_SIZE = 18;
const FONT_STACK = "system-ui, -apple-system, sans-serif";

export const dailyShareImageModel = (
  state: GameState,
  isoDate: string,
): DailyShareImageModel => ({
  cells: state.board.slice(),
  nextToRemove: {
    [PlayerSymbol.X]: state.nextToRemove[PlayerSymbol.X],
    [PlayerSymbol.O]: state.nextToRemove[PlayerSymbol.O],
  },
  currentPlayer: state.currentPlayer,
  sides: {
    [PlayerSymbol.X]: {
      color: state.players[PlayerSymbol.X].color,
      shape: state.players[PlayerSymbol.X].shape,
    },
    [PlayerSymbol.O]: {
      color: state.players[PlayerSymbol.O].color,
      shape: state.players[PlayerSymbol.O].shape,
    },
  },
  title: t("daily.shareTitle"),
  dateLabel: isoDate,
  turnLabel: t("challengeComposer.turn", {
    side: t(state.currentPlayer === PlayerSymbol.X ? "shape.x" : "shape.o"),
  }),
});

const cellRect = (index: number) => ({
  x: PADDING + (index % BOARD_SIDE) * (CELL_SIZE + CELL_GAP),
  y: BOARD_TOP + Math.floor(index / BOARD_SIDE) * (CELL_SIZE + CELL_GAP),
  w: CELL_SIZE,
  h: CELL_SIZE,
});

const compositeOnLightTile = (hex: string, alpha: number): string =>
  `#${hexToRgb(hex)
    .map((channel) => Math.round(255 * (1 - alpha) + channel * alpha).toString(16).padStart(2, "0"))
    .join("")}`;

const alphaColor = (hex: string, alpha: number): string =>
  `rgba(${hexToRgb(hex).join(", ")}, ${alpha})`;

const traceRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void => {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.rect(x, y, w, h);
};

const fillRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void => {
  traceRoundedRect(ctx, x, y, w, h, radius);
  ctx.fill();
};

const strokeRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void => {
  traceRoundedRect(ctx, x, y, w, h, radius);
  ctx.stroke();
};

const tracePath = (
  ctx: CanvasRenderingContext2D,
  path: ShapePath,
  originX: number,
  originY: number,
  scale: number,
): void => {
  for (const command of path) {
    switch (command[0]) {
      case "M":
        ctx.moveTo(originX + command[1] * scale, originY + command[2] * scale);
        break;
      case "L":
        ctx.lineTo(originX + command[1] * scale, originY + command[2] * scale);
        break;
      case "C":
        ctx.bezierCurveTo(
          originX + command[1] * scale,
          originY + command[2] * scale,
          originX + command[3] * scale,
          originY + command[4] * scale,
          originX + command[5] * scale,
          originY + command[6] * scale,
        );
        break;
      case "A":
        ctx.arc(
          originX + command[1] * scale,
          originY + command[2] * scale,
          command[3] * scale,
          command[4],
          command[5],
        );
        break;
      case "Z":
        ctx.closePath();
        break;
    }
  }
};

const drawMark = (
  ctx: CanvasRenderingContext2D,
  model: DailyShareImageModel,
  index: number,
  cell: { x: number; y: number; w: number; h: number },
): void => {
  const symbol = model.cells[index];
  if (symbol !== PlayerSymbol.X && symbol !== PlayerSymbol.O) return;
  const side = model.sides[symbol];
  const geometry = SHAPE_GEOMETRY[side.shape];
  const scale = (cell.w * MARK_SCALE) / 100;
  const originX = cell.x + cell.w / 2 - 50 * scale;
  const originY = cell.y + cell.h / 2 - 50 * scale;
  const stroke = MARK_UNITS * geometry.weight * scale;
  const casing = CASING_LIGHT[side.color];

  for (const path of geometry.paths) {
    ctx.beginPath();
    tracePath(ctx, path, originX, originY, scale);
    if (casing) {
      ctx.strokeStyle = casing;
      ctx.lineWidth = stroke + CASING_EXTRA;
      ctx.stroke();
    }
    ctx.strokeStyle = PALETTE[side.color].markLight;
    ctx.lineWidth = stroke;
    ctx.stroke();
  }

  if (model.nextToRemove[symbol] === index) {
    ctx.strokeStyle = CASING_LIGHT[side.color] ?? PALETTE[side.color].markLight;
    ctx.lineWidth = 4;
    ctx.setLineDash(CUE_DASH);
    strokeRoundedRect(
      ctx,
      cell.x + CUE_INSET,
      cell.y + CUE_INSET,
      cell.w - CUE_INSET * 2,
      cell.h - CUE_INSET * 2,
      TILE_RADIUS - CUE_INSET,
    );
    ctx.setLineDash([]);
  }
};

const drawDailyShareImage = (
  ctx: CanvasRenderingContext2D,
  model: DailyShareImageModel,
): void => {
  ctx.fillStyle = compositeOnLightTile(PALETTE.gray.chip, SURFACE_TINT_ALPHA);
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = PALETTE.gray.markLight;
  ctx.font = `700 ${TITLE_SIZE}px ${FONT_STACK}`;
  ctx.fillText(model.title, CARD_WIDTH / 2, PADDING + TITLE_SIZE / 2, CARD_WIDTH - PADDING * 2);

  ctx.fillStyle = PALETTE.gray.chip;
  ctx.font = `500 ${SUBTITLE_SIZE}px ${FONT_STACK}`;
  ctx.fillText(
    `${model.dateLabel} · ${model.turnLabel}`,
    CARD_WIDTH / 2,
    PADDING + TITLE_SIZE + SUBTITLE_SIZE + 18,
    CARD_WIDTH - PADDING * 2,
  );

  const boardSpan = CARD_WIDTH - PADDING * 2;
  const wellSize = boardSpan + WELL_PADDING * 2;
  ctx.fillStyle = compositeOnLightTile(PALETTE.gray.chip, WELL_TINT_ALPHA);
  fillRoundedRect(
    ctx,
    PADDING - WELL_PADDING,
    BOARD_TOP - WELL_PADDING,
    wellSize,
    wellSize,
    WELL_RADIUS,
  );
  ctx.strokeStyle = alphaColor(PALETTE.gray.chip, 0.18);
  ctx.lineWidth = 1;
  strokeRoundedRect(
    ctx,
    PADDING - WELL_PADDING,
    BOARD_TOP - WELL_PADDING,
    wellSize,
    wellSize,
    WELL_RADIUS,
  );

  for (let index = 0; index < GAME_RULES.BOARD_SIZE; index += 1) {
    const cell = cellRect(index);
    const mark = model.cells[index];
    const side =
      mark === PlayerSymbol.X || mark === PlayerSymbol.O ? model.sides[mark] : null;
    ctx.fillStyle = side
      ? compositeOnLightTile(PALETTE[side.color].chip, TILE_TINT_ALPHA)
      : LIGHT_TILE;
    fillRoundedRect(ctx, cell.x, cell.y, cell.w, cell.h, TILE_RADIUS);
    ctx.strokeStyle = alphaColor(PALETTE.gray.chip, side ? 0.28 : 0.2);
    ctx.lineWidth = 1.5;
    strokeRoundedRect(ctx, cell.x, cell.y, cell.w, cell.h, TILE_RADIUS);
    drawMark(ctx, model, index, cell);
  }
};

const createShareCanvas = (): DailyShareCanvasLike | null =>
  typeof document === "undefined" ? null : document.createElement("canvas");

const canvasToBlob = (canvas: DailyShareCanvasLike): Promise<Blob | null> =>
  new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch {
      resolve(null);
    }
  });

export const renderDailyShareImagePng = async (
  model: DailyShareImageModel,
  canvas?: DailyShareCanvasLike | null,
): Promise<Blob | null> => {
  try {
    const target = canvas ?? createShareCanvas();
    if (target === null) return null;
    target.width = CARD_WIDTH;
    target.height = CARD_HEIGHT;
    const ctx = target.getContext("2d");
    if (ctx === null) return null;
    drawDailyShareImage(ctx, model);
    return await canvasToBlob(target);
  } catch {
    return null;
  }
};
