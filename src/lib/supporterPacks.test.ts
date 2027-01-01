import { describe, expect, it } from "vitest";
import { AVAILABLE_COLORS, COLOR_RGB } from "@/game/constants";
import {
  PALETTE,
  PALETTE_THEMES,
  PREMIUM_PALETTE_THEME_IDS,
  hexToRgb,
} from "@/game/palette";
import { resolveSupporterCosmetics } from "./supporterCosmetics";
import {
  PROGRESS_KEY_PREFIX,
  TRANSIENT_PROGRESS_KEYS,
  createProgressBackup,
  parseProgressBackup,
} from "./progressBackup";
import {
  SUPPORTER_PACKS,
  SUPPORTER_STORAGE_KEY,
  SUPPORTER_THEME_STORAGE_KEY,
  SUPPORTER_ACTIVE_PACK_STORAGE_KEY,
  clearSupporterEntitlement,
  formatSupporterCode,
  grantSupporterCode,
  isPackUnlocked,
  parseSupporterCode,
  readSelectedSupporterTheme,
  readSupporterEntitlement,
  writeSelectedSupporterTheme,
} from "./supporterPacks";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
  return { storage, data };
}

describe("supporter pack model", () => {
  it("parses a checked entitlement code and grants named pack ids", () => {
    const code = formatSupporterCode(["premium-marks", "premium-themes"]);
    const parsed = parseSupporterCode(code);
    expect(parsed).toEqual({
      ok: true,
      packIds: ["premium-marks", "premium-themes"],
    });
  });

  it("refuses malformed codes without throwing", () => {
    const badCodes = [
      "",
      "   ",
      "not-a-code",
      "TTTS1.badpayload.00000000",
      "TTTS1..00000000",
      "TTT1.something.00000000",
      "TTTS2.abc.def",
    ];
    for (const bad of badCodes) {
      expect(() => parseSupporterCode(bad)).not.toThrow();
      expect(parseSupporterCode(bad)).toEqual({ ok: false });
    }
    const code = formatSupporterCode(["premium-marks"]);
    const tampered = `${code.slice(0, -1)}${code.endsWith("0") ? "1" : "0"}`;
    expect(parseSupporterCode(tampered)).toEqual({ ok: false });
  });

  it("grants packs into storage and reads them back", () => {
    const { storage } = memoryStorage();
    const result = grantSupporterCode(formatSupporterCode(["premium-themes"]), storage);
    expect(result).toEqual({ ok: true, packIds: ["premium-themes"] });
    const entitlement = readSupporterEntitlement(storage);
    expect(isPackUnlocked(entitlement, "premium-themes")).toBe(true);
    expect(isPackUnlocked(entitlement, "premium-marks")).toBe(false);
  });

  it("removing entitlement re-locks packs", () => {
    const { storage } = memoryStorage();
    grantSupporterCode(formatSupporterCode(["premium-marks", "premium-themes"]), storage);
    clearSupporterEntitlement(storage);
    const entitlement = readSupporterEntitlement(storage);
    expect(entitlement.packs).toEqual([]);
    expect(isPackUnlocked(entitlement, "premium-marks")).toBe(false);
    expect(isPackUnlocked(entitlement, "premium-themes")).toBe(false);
  });

  it("keeps entitlement inside the progress namespace but out of transfer codes", () => {
    expect(SUPPORTER_STORAGE_KEY.startsWith(PROGRESS_KEY_PREFIX)).toBe(true);
    expect(SUPPORTER_THEME_STORAGE_KEY.startsWith(PROGRESS_KEY_PREFIX)).toBe(true);
    expect(SUPPORTER_ACTIVE_PACK_STORAGE_KEY.startsWith(PROGRESS_KEY_PREFIX)).toBe(true);
    expect(TRANSIENT_PROGRESS_KEYS).not.toContain(SUPPORTER_STORAGE_KEY);
    expect(TRANSIENT_PROGRESS_KEYS).not.toContain(SUPPORTER_THEME_STORAGE_KEY);
    expect(TRANSIENT_PROGRESS_KEYS).not.toContain(SUPPORTER_ACTIVE_PACK_STORAGE_KEY);

    const { storage } = memoryStorage({
      "tic-tac-toe:guestId": "guest:old-1",
    });
    grantSupporterCode(formatSupporterCode(["premium-marks", "premium-themes"]), storage);
    writeSelectedSupporterTheme("sunset", storage);

    const parsed = parseProgressBackup(createProgressBackup(storage));
    expect(parsed).not.toBeNull();
    expect(parsed?.entries[SUPPORTER_STORAGE_KEY]).toBeUndefined();
    expect(parsed?.entries[SUPPORTER_THEME_STORAGE_KEY]).toBeUndefined();
    expect(parsed?.entries[SUPPORTER_ACTIVE_PACK_STORAGE_KEY]).toBeUndefined();
  });

  it("lists only the visible theme pack while retired mark entitlements stay parseable", () => {
    expect(SUPPORTER_PACKS.map((pack) => pack.id)).toEqual(["premium-themes"]);
    expect(parseSupporterCode(formatSupporterCode(["premium-marks", "premium-themes"]))).toEqual({
      ok: true,
      packIds: ["premium-marks", "premium-themes"],
    });
  });
});

describe("supporter cosmetics resolver", () => {
  it("resolves classic channels for missing or unreadable storage", () => {
    for (const storage of [
      null,
      memoryStorage({
        [SUPPORTER_THEME_STORAGE_KEY]: "sunset",
        [SUPPORTER_STORAGE_KEY]: "{broken",
      }).storage,
      memoryStorage({
        [SUPPORTER_THEME_STORAGE_KEY]: "not-a-theme",
        [SUPPORTER_STORAGE_KEY]: JSON.stringify({ v: 1, packs: ["premium-themes"] }),
      }).storage,
    ]) {
      const resolved = resolveSupporterCosmetics(storage);
      expect(resolved.theme).toBe(PALETTE_THEMES.classic);
      for (const color of AVAILABLE_COLORS) {
        expect(resolved.colorRgb[color]).toBe(COLOR_RGB[color]);
      }
    }
  });

  it("resolves a premium selection only while premium-themes is unlocked", () => {
    const { storage } = memoryStorage();
    writeSelectedSupporterTheme("sunset", storage);
    expect(resolveSupporterCosmetics(storage).theme).toBe(PALETTE_THEMES.classic);

    const legacyOnly = memoryStorage({
      [SUPPORTER_THEME_STORAGE_KEY]: "ocean",
      [SUPPORTER_STORAGE_KEY]: JSON.stringify({ v: 1, packs: ["premium-marks"] }),
    });
    expect(resolveSupporterCosmetics(legacyOnly.storage).theme).toBe(PALETTE_THEMES.classic);

    grantSupporterCode(
      formatSupporterCode(["premium-marks", "premium-themes"]),
      storage,
    );
    expect(resolveSupporterCosmetics(storage).theme).toBe(PALETTE_THEMES.sunset);
    const resolved = resolveSupporterCosmetics(storage);
    for (const color of AVAILABLE_COLORS) {
      expect(resolved.colorRgb[color]).toBe(
        hexToRgb(PALETTE_THEMES.sunset.colors[color].chip).join(" "),
      );
    }

    writeSelectedSupporterTheme("ocean", storage);
    expect(resolveSupporterCosmetics(storage).theme).toBe(PALETTE_THEMES.ocean);
  });
});

describe("premium palette themes", () => {
  it("keep the default palette untouched and exhaustive", () => {
    expect(Object.keys(PALETTE).sort()).toEqual([...AVAILABLE_COLORS].sort());
    expect(PALETTE_THEMES.classic.colors).toBe(PALETTE);
  });

  it("add premium theme entries with exhaustive color maps", () => {
    expect(PREMIUM_PALETTE_THEME_IDS.length).toBeGreaterThan(0);
    for (const id of PREMIUM_PALETTE_THEME_IDS) {
      const theme = PALETTE_THEMES[id];
      expect(theme.premium).toBe(true);
      expect(Object.keys(theme.colors).sort()).toEqual([...AVAILABLE_COLORS].sort());
      for (const color of AVAILABLE_COLORS) {
        expect(theme.colors[color].chip).toMatch(/^#[0-9a-f]{6}$/);
        expect(theme.colors[color].markLight).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });
});

describe("selected theme storage", () => {
  it("defaults to classic and round-trips a selected theme", () => {
    const { storage } = memoryStorage();
    expect(readSelectedSupporterTheme(storage)).toBe("classic");
    writeSelectedSupporterTheme("ocean", storage);
    expect(readSelectedSupporterTheme(storage)).toBe("ocean");
  });
});
