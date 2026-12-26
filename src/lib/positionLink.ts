import {
  buildAnalysisPosition,
  type AnalysisPositionRejection,
  type AnalysisPositionSetup,
} from "../game/analysisPosition";
import {
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "../game/constants";
import type { GameState } from "../game/logic";

export type PositionLinkRejection =
  | "empty"
  | "too-long"
  | "bad-version"
  | "malformed"
  | AnalysisPositionRejection;

export type PositionLinkDecode =
  | { ok: true; setup: AnalysisPositionSetup; state: GameState }
  | { ok: false; reason: PositionLinkRejection };

export type PositionLink =
  | { kind: "absent" }
  | { kind: "invalid"; reason: PositionLinkRejection }
  | { kind: "ready"; setup: AnalysisPositionSetup; state: GameState };

export const NO_POSITION_LINK: PositionLink = { kind: "absent" };

const VERSION = "v1";
const FIELD_COUNT = 5;
const MAX_CODE_LENGTH = 200;
const VARIANT_TAG: Record<GameVariant, string> = {
  [GameVariants.VANISH]: "V",
  [GameVariants.MOVE]: "M",
  [GameVariants.SLIDE]: "S",
};

const variantFromTag = (tag: string): GameVariant | undefined => {
  for (const variant of Object.values(GameVariants)) {
    if (VARIANT_TAG[variant] === tag) return variant;
  }
  return undefined;
};

const isSideTag = (field: string): field is PlayerSymbol =>
  field === PlayerSymbol.X || field === PlayerSymbol.O;

const cellFromChar = (char: string): number => {
  if (char >= "0" && char <= "8") return char.charCodeAt(0) - 48;
  return -1;
};

const queueFromField = (field: string): number[] => {
  const queue: number[] = [];
  for (const char of field) queue.push(cellFromChar(char));
  return queue;
};

const queueField = (queue: readonly number[]): string =>
  queue.map((cell) => String(cell)).join("");

export const encodeAnalysisPosition = (
  setup: AnalysisPositionSetup,
): string | null => {
  try {
    if (!buildAnalysisPosition(setup).ok) return null;
    const { variant, xQueue, oQueue, sideToMove } = setup;
    const tag = VARIANT_TAG[variant];
    if (tag === undefined) return null;
    return [
      VERSION,
      tag,
      queueField(xQueue),
      queueField(oQueue),
      sideToMove,
    ].join(".");
  } catch {
    return null;
  }
};

export const decodeAnalysisPosition = (
  code: string,
): PositionLinkDecode => {
  try {
    if (typeof code !== "string" || code.trim().length === 0) {
      return { ok: false, reason: "empty" };
    }
    if (code.length > MAX_CODE_LENGTH) {
      return { ok: false, reason: "too-long" };
    }
    const fields = code.split(".");
    if (fields[0] !== VERSION) {
      return { ok: false, reason: "bad-version" };
    }
    if (fields.length !== FIELD_COUNT) {
      return { ok: false, reason: "malformed" };
    }
    const [, variantTag, xField, oField, sideField] = fields;
    const variant = variantFromTag(variantTag);
    if (variant === undefined) {
      return { ok: false, reason: "bad-variant" };
    }
    if (!isSideTag(sideField)) {
      return { ok: false, reason: "side-to-move" };
    }
    const setup: AnalysisPositionSetup = {
      variant,
      xQueue: queueFromField(xField),
      oQueue: queueFromField(oField),
      sideToMove: sideField,
    };
    const built = buildAnalysisPosition(setup);
    if (!built.ok) return { ok: false, reason: built.reason };
    return { ok: true, setup, state: built.state };
  } catch {
    return { ok: false, reason: "malformed" };
  }
};

export const readPositionLink = (search: string): PositionLink => {
  const raw = new URLSearchParams(search).get("position");
  if (raw === null) return NO_POSITION_LINK;
  const decoded = decodeAnalysisPosition(raw.trim());
  if (!decoded.ok) {
    return { kind: "invalid", reason: decoded.reason };
  }
  return { kind: "ready", setup: decoded.setup, state: decoded.state };
};

export const positionShareUrl = (
  setup: AnalysisPositionSetup,
  origin: string,
  pathname: string,
): string | null => {
  const code = encodeAnalysisPosition(setup);
  return code === null
    ? null
    : `${origin}${pathname}?position=${encodeURIComponent(code)}`;
};
