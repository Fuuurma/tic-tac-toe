import { getBrowserStorage } from "@/lib/storage";

export const SUPPORTER_STORAGE_KEY = "tic-tac-toe:supporter-entitlement";
export const SUPPORTER_THEME_STORAGE_KEY = "tic-tac-toe:supporter-theme";
export const SUPPORTER_ACTIVE_PACK_STORAGE_KEY = "tic-tac-toe:supporter-active-pack";

export type SupporterPackId = "premium-marks" | "premium-themes";

export type SupporterPackKind = "marks" | "themes";

export type SupporterPack = {
  id: SupporterPackId;
  kind: SupporterPackKind;
  name: string;
  description: string;
};

export const SUPPORTER_PACKS: readonly SupporterPack[] = [
  {
    id: "premium-marks",
    kind: "marks",
    name: "Premium marks",
    description: "Extra mark shapes for every board.",
  },
  {
    id: "premium-themes",
    kind: "themes",
    name: "Premium themes",
    description: "Extra board color themes.",
  },
];

export const FREE_MARK_SHAPES = ["X", "O", "triangle", "square"] as const;
export const PREMIUM_MARK_SHAPES = ["diamond", "star", "crescent", "heart"] as const;

export type SupporterEntitlement = {
  v: 1;
  packs: SupporterPackId[];
};

export type ParseSupporterCodeResult =
  | { ok: true; packIds: SupporterPackId[] }
  | { ok: false };

const CODE_HEADER = "TTTS1";
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const CHECKSUM_PATTERN = /^[0-9a-f]{8}$/;
const EMPTY_ENTITLEMENT: SupporterEntitlement = { v: 1, packs: [] };

function checksumOf(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function encodeUtf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64UrlToUtf8(payload: string): string {
  if (!BASE64URL_PATTERN.test(payload) || payload.length % 4 === 1) {
    throw new Error("invalid base64url");
  }
  let base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i) & 0xff;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function isSupporterPackId(value: unknown): value is SupporterPackId {
  return value === "premium-marks" || value === "premium-themes";
}

function normalizePackIds(values: unknown): SupporterPackId[] | null {
  if (!Array.isArray(values)) return null;
  const out: SupporterPackId[] = [];
  for (const value of values) {
    if (!isSupporterPackId(value)) return null;
    if (!out.includes(value)) out.push(value);
  }
  if (out.length === 0) return null;
  return out;
}

export function formatSupporterCode(packIds: readonly SupporterPackId[]): string {
  const unique: SupporterPackId[] = [];
  for (const id of packIds) {
    if (isSupporterPackId(id) && !unique.includes(id)) unique.push(id);
  }
  const payload = encodeUtf8ToBase64Url(JSON.stringify({ v: 1, packs: unique }));
  return `${CODE_HEADER}.${payload}.${checksumOf(payload)}`;
}

export function parseSupporterCode(code: string): ParseSupporterCodeResult {
  try {
    if (typeof code !== "string") return { ok: false };
    const stripped = code.replace(/\s+/g, "");
    if (stripped.length === 0) return { ok: false };
    const parts = stripped.split(".");
    if (parts.length !== 3) return { ok: false };
    const [header, payload, checksum] = parts;
    if (header !== CODE_HEADER) return { ok: false };
    if (!CHECKSUM_PATTERN.test(checksum)) return { ok: false };
    if (checksumOf(payload) !== checksum) return { ok: false };
    const parsed: unknown = JSON.parse(decodeBase64UrlToUtf8(payload));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false };
    }
    const record = parsed as Record<string, unknown>;
    if (record.v !== 1) return { ok: false };
    const packIds = normalizePackIds(record.packs);
    if (!packIds) return { ok: false };
    return { ok: true, packIds };
  } catch {
    return { ok: false };
  }
}

function sanitizeEntitlement(value: unknown): SupporterEntitlement {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return EMPTY_ENTITLEMENT;
  }
  const record = value as Record<string, unknown>;
  if (record.v !== 1) return EMPTY_ENTITLEMENT;
  const packs = normalizePackIds(record.packs);
  return { v: 1, packs: packs ?? [] };
}

export function readSupporterEntitlement(
  storage: Storage | null = getBrowserStorage(),
): SupporterEntitlement {
  if (!storage) return EMPTY_ENTITLEMENT;
  try {
    const raw = storage.getItem(SUPPORTER_STORAGE_KEY);
    if (raw === null) return EMPTY_ENTITLEMENT;
    return sanitizeEntitlement(JSON.parse(raw));
  } catch {
    return EMPTY_ENTITLEMENT;
  }
}

export function writeSupporterEntitlement(
  entitlement: SupporterEntitlement,
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SUPPORTER_STORAGE_KEY, JSON.stringify(sanitizeEntitlement(entitlement)));
  } catch {
    return;
  }
}

export function clearSupporterEntitlement(
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(SUPPORTER_STORAGE_KEY);
  } catch {
    return;
  }
}

export function grantSupporterCode(
  code: string,
  storage: Storage | null = getBrowserStorage(),
): ParseSupporterCodeResult {
  const parsed = parseSupporterCode(code);
  if (!parsed.ok) return parsed;
  const current = readSupporterEntitlement(storage);
  const merged: SupporterPackId[] = [...current.packs];
  for (const id of parsed.packIds) {
    if (!merged.includes(id)) merged.push(id);
  }
  writeSupporterEntitlement({ v: 1, packs: merged }, storage);
  return parsed;
}

export function isPackUnlocked(
  entitlement: SupporterEntitlement,
  packId: SupporterPackId,
): boolean {
  return entitlement.packs.includes(packId);
}

export type SupporterThemeId = "classic" | "sunset" | "ocean";

export function isSupporterThemeId(value: unknown): value is SupporterThemeId {
  return value === "classic" || value === "sunset" || value === "ocean";
}

export function readSelectedSupporterTheme(
  storage: Storage | null = getBrowserStorage(),
): SupporterThemeId {
  if (!storage) return "classic";
  try {
    const raw = storage.getItem(SUPPORTER_THEME_STORAGE_KEY);
    return isSupporterThemeId(raw) ? raw : "classic";
  } catch {
    return "classic";
  }
}

export function writeSelectedSupporterTheme(
  themeId: SupporterThemeId,
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SUPPORTER_THEME_STORAGE_KEY, themeId);
  } catch {
    return;
  }
}

export function clearSelectedSupporterTheme(
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(SUPPORTER_THEME_STORAGE_KEY);
  } catch {
    return;
  }
}

export function readActiveSupporterPack(
  storage: Storage | null = getBrowserStorage(),
): SupporterPackId | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SUPPORTER_ACTIVE_PACK_STORAGE_KEY);
    return isSupporterPackId(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function writeActiveSupporterPack(
  packId: SupporterPackId,
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SUPPORTER_ACTIVE_PACK_STORAGE_KEY, packId);
  } catch {
    return;
  }
}

export function clearActiveSupporterPack(
  storage: Storage | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(SUPPORTER_ACTIVE_PACK_STORAGE_KEY);
  } catch {
    return;
  }
}
