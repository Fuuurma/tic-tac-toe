import { GameVariants, type GameVariant } from "@/game/constants";

const FOCUSED_SHARE_PARAMS = [
  "room",
  "puzzle",
  "position",
  "play",
  "replay",
] as const;

export function parseVariantParam(raw: string | null): GameVariant | null {
  if (raw === null) return null;
  return (
    (Object.values(GameVariants) as GameVariant[]).find(
      (variant) => variant === raw,
    ) ?? null
  );
}

export function landingVariantFromSearch(search: string): GameVariant | null {
  if (typeof search !== "string" || search.length === 0) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }
  for (const key of FOCUSED_SHARE_PARAMS) {
    if (params.get(key) !== null) return null;
  }
  return parseVariantParam(params.get("variant"));
}
