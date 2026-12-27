import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AVAILABLE_COLORS,
  COLOR_RGB,
  Color,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import { PALETTE_THEMES, PREMIUM_PALETTE_THEME_IDS } from "@/game/palette";
import { setLocale } from "@/i18n/language";
import { resetInstallPromptForTests } from "@/lib/installPrompt";
import {
  SUPPORTER_STORAGE_KEY,
  SUPPORTER_THEME_STORAGE_KEY,
  clearSupporterEntitlement,
  formatSupporterCode,
  grantSupporterCode,
  readSelectedSupporterTheme,
  writeSelectedSupporterTheme,
} from "@/lib/supporterPacks";
import { encodeSupporterRedemptionCode } from "@/lib/supporterRedemption";

interface JsdomWindow {
  document: Document;
  navigator: Navigator;
  HTMLElement: typeof HTMLElement;
  HTMLDialogElement: typeof HTMLDialogElement;
  Element: typeof Element;
  Node: typeof Node;
  DocumentFragment: typeof DocumentFragment;
  SVGElement: typeof SVGElement;
  Event: typeof Event;
  MouseEvent: typeof MouseEvent;
  KeyboardEvent: typeof KeyboardEvent;
  PointerEvent: typeof PointerEvent;
  localStorage: Storage;
  sessionStorage: Storage;
  getComputedStyle: typeof getComputedStyle;
  requestAnimationFrame: typeof requestAnimationFrame;
  cancelAnimationFrame: typeof cancelAnimationFrame;
  close: () => void;
}

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom") as {
  JSDOM: new (
    html: string,
    options: { url: string; pretendToBeVisual: boolean },
  ) => { window: JsdomWindow };
};
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://127.0.0.1:3110/",
  pretendToBeVisual: true,
});
const domWindow = dom.window;
Object.defineProperty(globalThis, "window", { value: domWindow, configurable: true });
Object.defineProperty(globalThis, "document", { value: domWindow.document, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: domWindow.navigator, configurable: true });
Object.defineProperty(globalThis, "HTMLElement", { value: domWindow.HTMLElement, configurable: true });
Object.defineProperty(globalThis, "HTMLDialogElement", {
  value: domWindow.HTMLDialogElement,
  configurable: true,
});
Object.defineProperty(globalThis, "Element", { value: domWindow.Element, configurable: true });
Object.defineProperty(globalThis, "Node", { value: domWindow.Node, configurable: true });
Object.defineProperty(globalThis, "DocumentFragment", {
  value: domWindow.DocumentFragment,
  configurable: true,
});
Object.defineProperty(globalThis, "SVGElement", { value: domWindow.SVGElement, configurable: true });
Object.defineProperty(globalThis, "Event", { value: domWindow.Event, configurable: true });
Object.defineProperty(globalThis, "MouseEvent", { value: domWindow.MouseEvent, configurable: true });
Object.defineProperty(globalThis, "KeyboardEvent", {
  value: domWindow.KeyboardEvent,
  configurable: true,
});
Object.defineProperty(globalThis, "PointerEvent", {
  value: domWindow.PointerEvent,
  configurable: true,
});
Object.defineProperty(globalThis, "localStorage", {
  value: domWindow.localStorage,
  configurable: true,
});
Object.defineProperty(globalThis, "sessionStorage", {
  value: domWindow.sessionStorage,
  configurable: true,
});
Object.defineProperty(globalThis, "getComputedStyle", {
  value: domWindow.getComputedStyle.bind(domWindow),
  configurable: true,
});
Object.defineProperty(globalThis, "requestAnimationFrame", {
  value: domWindow.requestAnimationFrame.bind(domWindow),
  configurable: true,
});
Object.defineProperty(globalThis, "cancelAnimationFrame", {
  value: domWindow.cancelAnimationFrame.bind(domWindow),
  configurable: true,
});

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const { cleanup, fireEvent, render } = await import("@testing-library/react");
const { PreferencesSheet } = await import("@/components/lobby/preferencesSheet");
const { Board } = await import("./board");

const colors = { [PlayerSymbol.X]: Color.BLUE, [PlayerSymbol.O]: Color.RED };
const shapes = {
  [PlayerSymbol.X]: SymbolShape.X,
  [PlayerSymbol.O]: SymbolShape.O,
};
const nextToRemove = { [PlayerSymbol.X]: null, [PlayerSymbol.O]: null };
const onCellClick = () => {};

function boardProps(
  overrides: Partial<ComponentProps<typeof Board>> = {},
): ComponentProps<typeof Board> {
  return {
    board: [PlayerSymbol.X, null, null, null, null, null, null, null, null],
    colors,
    shapes,
    winningCombination: null,
    nextToRemove,
    disabled: false,
    onCellClick,
    ...overrides,
  };
}

const indexCss = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

function cssBlock(selectorLine: string): string {
  const start = indexCss.indexOf(selectorLine);
  expect(start).toBeGreaterThanOrEqual(0);
  return indexCss.slice(start, indexCss.indexOf("}", start));
}

function cssToken(block: string, name: string): string | undefined {
  return block
    .match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6}|transparent)\\s*;`))?.[1]
    ?.toLowerCase();
}

beforeEach(() => {
  window.localStorage.clear();
  setLocale("en");
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  resetInstallPromptForTests();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.restoreAllMocks();
});

describe("Board supporter theme", () => {
  it.each([
    ["sunset", "59 111 212", "232 74 58"],
    ["ocean", "26 143 181", "224 106 106"],
  ] as const)(
    "renders unlocked %s channels on marks, winning cells and preview",
    (themeId, blueRgb, redRgb) => {
      grantSupporterCode(formatSupporterCode(["premium-themes"]));
      writeSelectedSupporterTheme(themeId);
      const { container } = render(
        <Board
          {...boardProps({
            board: [
              PlayerSymbol.X,
              PlayerSymbol.X,
              PlayerSymbol.X,
              null,
              null,
              null,
              null,
              null,
              null,
            ],
            winningCombination: [0, 1, 2],
            previewColor: Color.RED,
          })}
        />,
      );
      expect(container.querySelector(`[data-palette-theme="${themeId}"]`)).not.toBeNull();
      const group = container.querySelector('[role="group"]') as HTMLElement;
      expect(group.style.getPropertyValue("--player-color")).toBe(redRgb);
      const winningCell = container.querySelectorAll("button")[0] as HTMLElement;
      expect(winningCell.style.getPropertyValue("--cell-rgb")).toBe(blueRgb);
      expect(winningCell.style.getPropertyValue("--player-color")).toBe(blueRgb);
    },
  );

  it("falls back to classic for absent, locked or malformed premium storage", () => {
    const scenarios = [
      () => {
        writeSelectedSupporterTheme("sunset");
      },
      () => {
        writeSelectedSupporterTheme("ocean");
        window.localStorage.setItem(
          SUPPORTER_STORAGE_KEY,
          JSON.stringify({ v: 1, packs: ["premium-marks"] }),
        );
      },
      () => {
        window.localStorage.setItem(SUPPORTER_THEME_STORAGE_KEY, "sunset");
        window.localStorage.setItem(SUPPORTER_STORAGE_KEY, "{broken");
      },
    ];
    for (const setup of scenarios) {
      cleanup();
      window.localStorage.clear();
      setup();
      const { container } = render(<Board {...boardProps({ previewColor: Color.RED })} />);
      expect(container.querySelector('[data-palette-theme="classic"]')).not.toBeNull();
      const group = container.querySelector('[role="group"]') as HTMLElement;
      expect(group.style.getPropertyValue("--player-color")).toBe(COLOR_RGB[Color.RED]);
      const cell = container.querySelectorAll("button")[0] as HTMLElement;
      expect(cell.style.getPropertyValue("--cell-rgb")).toBe(COLOR_RGB[Color.BLUE]);
    }
  });

  it("keeps a mounted board's theme through storage changes and re-resolves on the next mount", () => {
    grantSupporterCode(formatSupporterCode(["premium-themes"]));
    writeSelectedSupporterTheme("sunset");
    const props = boardProps({ previewColor: Color.RED });
    const mounted = render(<Board {...props} />);
    expect(mounted.container.querySelector('[data-palette-theme="sunset"]')).not.toBeNull();
    const cell = mounted.container.querySelectorAll("button")[0] as HTMLElement;
    expect(cell.style.getPropertyValue("--cell-rgb")).toBe("59 111 212");

    clearSupporterEntitlement();
    writeSelectedSupporterTheme("ocean");
    mounted.rerender(<Board {...props} disabled />);
    expect(mounted.container.querySelector('[data-palette-theme="sunset"]')).not.toBeNull();
    expect(cell.style.getPropertyValue("--cell-rgb")).toBe("59 111 212");

    mounted.unmount();
    const lockedRemount = render(<Board {...props} />);
    expect(lockedRemount.container.querySelector('[data-palette-theme="classic"]')).not.toBeNull();
    lockedRemount.unmount();

    grantSupporterCode(formatSupporterCode(["premium-themes"]));
    const unlockedRemount = render(<Board {...props} />);
    expect(unlockedRemount.container.querySelector('[data-palette-theme="ocean"]')).not.toBeNull();
    expect(
      (unlockedRemount.container.querySelectorAll("button")[0] as HTMLElement).style.getPropertyValue(
        "--cell-rgb",
      ),
    ).toBe("26 143 181");
  });

  it("keeps classic channels equal to the current palette values", () => {
    const { container } = render(
      <Board
        {...boardProps({
          board: [
            PlayerSymbol.X,
            PlayerSymbol.X,
            PlayerSymbol.X,
            null,
            null,
            null,
            null,
            null,
            null,
          ],
          winningCombination: [0, 1, 2],
          previewColor: Color.RED,
        })}
      />,
    );
    expect(container.querySelector('[data-palette-theme="classic"]')).not.toBeNull();
    const group = container.querySelector('[role="group"]') as HTMLElement;
    expect(group.style.getPropertyValue("--player-color")).toBe(COLOR_RGB[Color.RED]);
    const winningCell = container.querySelectorAll("button")[0] as HTMLElement;
    expect(winningCell.style.getPropertyValue("--cell-rgb")).toBe(COLOR_RGB[Color.BLUE]);
    expect(winningCell.style.getPropertyValue("--player-color")).toBe(COLOR_RGB[Color.BLUE]);
  });

  it.each(PREMIUM_PALETTE_THEME_IDS)(
    "stylesheet theme overrides mirror PALETTE_THEMES for %s",
    (themeId) => {
      const theme = PALETTE_THEMES[themeId];
      const light = cssBlock(`\n[data-palette-theme="${themeId}"] {`);
      const dark = cssBlock(`\n:root[data-theme="dark"] [data-palette-theme="${themeId}"] {`);
      for (const color of AVAILABLE_COLORS) {
        expect(cssToken(light, `color-${color}-500`)).toBe(theme.colors[color].chip);
        expect(cssToken(light, `color-mark-${color}`)).toBe(theme.colors[color].markLight);
        expect(cssToken(dark, `color-mark-${color}`)).toBe(theme.colors[color].chip);
      }
      expect(cssToken(light, "mark-casing-yellow")).toBe(theme.casingLight[Color.YELLOW]);
      expect(cssToken(dark, "mark-casing-yellow")).toBe("transparent");
    },
  );

  it("Preferences no longer advertises Premium marks or an active-pack selection", () => {
    render(<PreferencesSheet isOpen onClose={() => {}} onHowToPlay={() => {}} />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Supporter packs");
    expect(text).toContain("Premium themes");
    expect(text).not.toContain("Premium marks");
    expect(document.querySelector('[data-pack-id="premium-marks"]')).toBeNull();
    expect(document.querySelector('[data-pack-id="premium-themes"]')).not.toBeNull();
    expect(document.querySelector("[data-pack-selected]")).toBeNull();
    const sunset = document.querySelector('[data-theme-id="sunset"]') as HTMLButtonElement;
    expect(sunset.disabled).toBe(true);
  });

  it("renders every supporter string in Spanish without the old English copy", () => {
    grantSupporterCode(formatSupporterCode(["premium-marks", "premium-themes"]));
    setLocale("es");
    render(<PreferencesSheet isOpen onClose={() => {}} onHowToPlay={() => {}} />);
    const text = document.body.textContent ?? "";
    for (const english of [
      "Supporter packs",
      "Cosmetic packs for your board",
      "Premium marks",
      "Extra mark shapes for every board.",
      "Premium themes",
      "Extra board color themes.",
      "Selected",
      "Unlocked",
      "Locked",
      "Board theme",
      "Classic",
      "Sunset",
      "Ocean",
      "Supporter code",
      "Enter code",
      "Unlock",
      "Remove entitlement",
      "Supporter packs removed.",
      "That code didn’t work",
    ]) {
      expect(text, english).not.toContain(english);
    }
    for (const spanish of [
      "Packs de apoyo",
      "Temas premium",
      "Desbloqueado",
      "Tema del tablero",
      "Clásico",
      "Atardecer",
      "Océano",
      "Código de apoyo",
      "Desbloquear",
      "Quitar acceso",
    ]) {
      expect(text, spanish).toContain(spanish);
    }
    const input = document.querySelector("#supporter-code") as HTMLInputElement;
    expect(input.placeholder).toBe("Escribe el código");
    expect(input.placeholder).not.toBe("Enter code");
  });

  it("shows the supporter code error notice in Spanish", () => {
    setLocale("es");
    render(<PreferencesSheet isOpen onClose={() => {}} onHowToPlay={() => {}} />);
    const input = document.querySelector("#supporter-code") as HTMLInputElement;
    const unlock = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Desbloquear",
    ) as HTMLButtonElement;
    fireEvent.change(input, { target: { value: "not-a-code" } });
    fireEvent.click(unlock);
    expect(document.body.textContent).toContain(
      "Ese código no funcionó. Compruébalo e inténtalo de nuevo.",
    );
    expect(document.body.textContent).not.toContain("That code didn’t work");
  });

  it("shows the supporter code success notice in Spanish", () => {
    setLocale("es");
    render(<PreferencesSheet isOpen onClose={() => {}} onHowToPlay={() => {}} />);
    const input = document.querySelector("#supporter-code") as HTMLInputElement;
    const unlock = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Desbloquear",
    ) as HTMLButtonElement;
    const code = encodeSupporterRedemptionCode("premium-themes") ?? "";
    expect(code).toMatch(/^SUP1/);
    fireEvent.change(input, { target: { value: code } });
    expect(input.value).toBe(code);
    fireEvent.click(unlock);
    expect(document.body.textContent).toContain("Pack de apoyo desbloqueado.");
    expect(document.body.textContent).not.toContain("Supporter pack unlocked.");
    expect(document.body.textContent).toContain("Desbloqueado");
  });

  it("stores a chosen theme by canonical id and applies it to a newly mounted board", () => {
    grantSupporterCode(formatSupporterCode(["premium-themes"]));
    const prefs = render(<PreferencesSheet isOpen onClose={() => {}} onHowToPlay={() => {}} />);
    const sunset = document.querySelector('[data-theme-id="sunset"]') as HTMLButtonElement;
    expect(sunset.disabled).toBe(false);
    fireEvent.click(sunset);
    expect(readSelectedSupporterTheme()).toBe("sunset");
    prefs.unmount();
    const board = render(<Board {...boardProps()} />);
    expect(board.container.querySelector('[data-palette-theme="sunset"]')).not.toBeNull();
  });
});
