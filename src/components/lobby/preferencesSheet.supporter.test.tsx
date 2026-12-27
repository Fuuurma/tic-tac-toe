import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { PreferencesSheet } from "./preferencesSheet";
import {
  SUPPORTER_ACTIVE_PACK_STORAGE_KEY,
  SUPPORTER_STORAGE_KEY,
  SUPPORTER_THEME_STORAGE_KEY,
  clearActiveSupporterPack,
  clearSelectedSupporterTheme,
  clearSupporterEntitlement,
  formatSupporterCode,
  grantSupporterCode,
  readSupporterEntitlement,
} from "@/lib/supporterPacks";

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

describe("PreferencesSheet supporter packs", () => {
  it("shows the theme pack locked without an entitlement and drops the retired marks promise", () => {
    const html = renderToString(
      createElement(PreferencesSheet, {
        isOpen: true,
        onClose: () => {},
        onHowToPlay: () => {},
      }),
    );
    expect(html).toContain("Supporter packs");
    expect(html).toContain("Premium themes");
    expect(html).not.toContain("Premium marks");
    expect(html).not.toContain("data-pack-id=\"premium-marks\"");
    expect(html).toContain("Locked");
    expect(html).toContain("data-pack-locked=\"true\"");
    expect(html).not.toContain("data-pack-selected");
  });

  it("shows the code-entry seam as the grant path", () => {
    const html = renderToString(
      createElement(PreferencesSheet, {
        isOpen: true,
        onClose: () => {},
        onHowToPlay: () => {},
      }),
    );
    expect(html).toContain("Supporter code");
    expect(html).toContain("Enter code");
    expect(html).toContain(">Unlock<");
    expect(html.toLowerCase()).not.toContain("checkout");
    expect(html.toLowerCase()).not.toContain("payment");
    expect(html.toLowerCase()).not.toContain("account");
  });

  it("unlocks packs through a checked code and makes them selectable in storage", () => {
    const { storage } = memoryStorage();
    const code = formatSupporterCode(["premium-marks", "premium-themes"]);
    const result = grantSupporterCode(code, storage);
    expect(result.ok).toBe(true);
    const entitlement = readSupporterEntitlement(storage);
    expect(entitlement.packs).toEqual(["premium-marks", "premium-themes"]);
  });

  it("removing entitlement re-locks packs but does not alter game-in-progress storage", () => {
    const { storage } = memoryStorage({
      "tic-tac-toe:local-game-snapshot": '{"turn":1}',
    });
    grantSupporterCode(formatSupporterCode(["premium-marks", "premium-themes"]), storage);
    expect(readSupporterEntitlement(storage).packs.length).toBe(2);

    clearSupporterEntitlement(storage);
    clearSelectedSupporterTheme(storage);
    clearActiveSupporterPack(storage);

    expect(readSupporterEntitlement(storage).packs).toEqual([]);
    expect(storage.getItem(SUPPORTER_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(SUPPORTER_THEME_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(SUPPORTER_ACTIVE_PACK_STORAGE_KEY)).toBeNull();
    expect(storage.getItem("tic-tac-toe:local-game-snapshot")).toBe('{"turn":1}');
  });
});
