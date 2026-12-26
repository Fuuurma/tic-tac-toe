import { GAME_RULES } from "@/game/constants";
import type { GameState } from "@/game/logic";
import { CASING_LIGHT, PALETTE } from "@/game/palette";
import { SHAPE_GEOMETRY, type ShapePath } from "@/game/shapeGeometry";

export const CARD_WIDTH = 600;
export const CARD_HEIGHT = 760;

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
const HEADLINE_SIZE = 32;
const APP_NAME_SIZE = 17;
const URL_SIZE = 13;

type SharePalette = typeof PALETTE;

export interface ShareCardText {
  headline: string;
  url: string;
  appName: string;
}

const FONT_STACK = "system-ui, -apple-system, sans-serif";

const cellRect = (originX: number, originY: number, index: number) => ({
  x: originX + (index % BOARD_SIDE) * (CELL_SIZE + CELL_GAP),
  y: originY + Math.floor(index / BOARD_SIDE) * (CELL_SIZE + CELL_GAP),
  w: CELL_SIZE,
  h: CELL_SIZE,
});

const boardOrigin = (width: number) => ({
  x: (width - (CELL_SIZE * BOARD_SIDE + CELL_GAP * (BOARD_SIDE - 1))) / 2,
  y: BOARD_TOP,
});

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
  state: GameState,
  index: number,
  cell: { x: number; y: number; w: number; h: number },
  palette: SharePalette,
): void => {
  const symbol = state.board[index];
  if (symbol === null) return;
  const player = state.players[symbol];
  const geometry = SHAPE_GEOMETRY[player.shape];
  const scale = (cell.w * MARK_SCALE) / 100;
  const originX = cell.x + cell.w / 2 - 50 * scale;
  const originY = cell.y + cell.h / 2 - 50 * scale;
  const stroke = MARK_UNITS * geometry.weight * scale;
  const casing = CASING_LIGHT[player.color];

  for (const path of geometry.paths) {
    ctx.beginPath();
    tracePath(ctx, path, originX, originY, scale);
    if (casing) {
      ctx.strokeStyle = casing;
      ctx.lineWidth = stroke + CASING_EXTRA;
      ctx.stroke();
    }
    ctx.strokeStyle = palette[player.color].markLight;
    ctx.lineWidth = stroke;
    ctx.stroke();
  }

  if (state.winningCombination === null && state.nextToRemove[symbol] === index) {
    ctx.strokeStyle = palette[player.color].chip;
    ctx.lineWidth = 3;
    ctx.setLineDash(CUE_DASH);
    ctx.strokeRect(
      cell.x + CUE_INSET,
      cell.y + CUE_INSET,
      cell.w - CUE_INSET * 2,
      cell.h - CUE_INSET * 2,
    );
    ctx.setLineDash([]);
  }
};

const drawWinningLine = (
  ctx: CanvasRenderingContext2D,
  state: GameState,
  origin: { x: number; y: number },
  palette: SharePalette,
): void => {
  if (state.winningCombination === null || state.winner === null) return;
  const centers = state.winningCombination.map((index) => {
    const cell = cellRect(origin.x, origin.y, index);
    return [cell.x + cell.w / 2, cell.y + cell.h / 2] as const;
  });
  ctx.beginPath();
  ctx.moveTo(centers[0][0], centers[0][1]);
  ctx.lineTo(centers[1][0], centers[1][1]);
  ctx.lineTo(centers[2][0], centers[2][1]);
  ctx.strokeStyle = palette[state.players[state.winner].color].chip;
  ctx.lineWidth = 6;
  ctx.stroke();
};

export const drawCard = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: GameState,
  text: ShareCardText,
  palette: SharePalette = PALETTE,
): void => {
  const origin = boardOrigin(width);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = palette.gray.markLight;
  ctx.font = `700 ${HEADLINE_SIZE}px ${FONT_STACK}`;
  ctx.fillText(text.headline, width / 2, PADDING + HEADLINE_SIZE / 2, width - PADDING * 2);

  ctx.fillStyle = palette.gray.chip;
  ctx.font = `500 ${APP_NAME_SIZE}px ${FONT_STACK}`;
  ctx.fillText(text.appName, width / 2, PADDING + HEADLINE_SIZE + 22, width - PADDING * 2);

  for (let index = 0; index < GAME_RULES.BOARD_SIZE; index += 1) {
    const cell = cellRect(origin.x, origin.y, index);
    const mark = state.board[index];
    ctx.fillStyle = mark === null ? "#ffffff" : palette[state.players[mark].color].chip;
    ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
    ctx.strokeStyle = palette.gray.chip;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cell.x, cell.y, cell.w, cell.h);
    drawMark(ctx, state, index, cell, palette);
  }

  drawWinningLine(ctx, state, origin, palette);

  ctx.fillStyle = palette.gray.markLight;
  ctx.font = `${URL_SIZE}px ${FONT_STACK}`;
  ctx.fillText(text.url, width / 2, height - PADDING / 2, width - PADDING * 2);
};

export const shareCardBlob = async (
  state: GameState,
  text: ShareCardText,
  palette: SharePalette = PALETTE,
): Promise<Blob> => {
  if (typeof document === "undefined") {
    throw new Error("shareCardBlob requires a DOM canvas");
  }
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("shareCardBlob requires a 2d canvas context");
  drawCard(ctx, CARD_WIDTH, CARD_HEIGHT, state, text, palette);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("shareCardBlob could not encode the card");
  return blob;
};
