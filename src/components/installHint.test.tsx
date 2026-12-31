"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { InstallState } from "@/lib/installPrompt";
import {
  installOfferHandled,
  markInstallOfferHandled,
} from "@/lib/installPrompt";
import { setLocale } from "@/i18n/language";
import { InstallHint } from "./installHint";

const mocks = vi.hoisted(() => ({
  installState: { current: "unavailable" as InstallState },
  promptInstall: vi.fn(() => Promise.resolve(true)),
}));

vi.mock("@/lib/installPrompt", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/installPrompt")>();
  return {
    ...actual,
    useInstallPrompt: () => ({
      state: mocks.installState.current,
      promptInstall: mocks.promptInstall,
    }),
  };
});

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

const useIosUa = () => {
  vi.stubGlobal("navigator", {
    userAgent: IPHONE_UA,
    platform: "iPhone",
    maxTouchPoints: 5,
  });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;
  window.localStorage.clear();
  mocks.installState.current = "unavailable";
  mocks.promptInstall.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("InstallHint", () => {
  it("offers the native install once a local round finishes", () => {
    mocks.installState.current = "available";
    const view = render(<InstallHint roundFinished />);

    fireEvent.click(view.getByRole("button", { name: "Install app" }));

    expect(mocks.promptInstall).toHaveBeenCalledTimes(1);
    expect(installOfferHandled()).toBe(true);
  });

  it("stays hidden while the round is unfinished and appears when it ends", () => {
    mocks.installState.current = "available";
    const view = render(<InstallHint roundFinished={false} />);

    expect(view.queryByRole("button", { name: "Install app" })).toBeNull();

    view.rerender(<InstallHint roundFinished />);

    expect(view.getByRole("button", { name: "Install app" })).toBeTruthy();
  });

  it("never returns after a dismiss, even on remount", () => {
    mocks.installState.current = "available";
    const view = render(<InstallHint roundFinished />);

    fireEvent.click(view.getByRole("button", { name: "Not now" }));

    expect(view.queryByRole("button", { name: "Install app" })).toBeNull();

    view.unmount();
    const again = render(<InstallHint roundFinished />);

    expect(again.queryByRole("button", { name: "Install app" })).toBeNull();
    expect(installOfferHandled()).toBe(true);
  });

  it("stays hidden when the offer was already handled", () => {
    mocks.installState.current = "available";
    markInstallOfferHandled();

    const view = render(<InstallHint roundFinished />);

    expect(view.queryByRole("button", { name: "Install app" })).toBeNull();
  });

  it("stays hidden without an offer or once installed", () => {
    const view = render(<InstallHint roundFinished />);

    expect(view.queryByRole("button", { name: "Install app" })).toBeNull();

    mocks.installState.current = "installed";
    view.rerender(<InstallHint roundFinished />);

    expect(view.queryByRole("button", { name: "Install app" })).toBeNull();
  });

  it("shows the iOS guidance steps on iPhone and dismisses them for good", () => {
    useIosUa();
    mocks.installState.current = "unavailable";
    const view = render(<InstallHint roundFinished />);

    expect(view.getByText("Add to Home Screen")).toBeTruthy();
    expect(view.getByText("Tap the Share button in Safari.")).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Not now" }));
    view.unmount();

    const again = render(<InstallHint roundFinished />);

    expect(again.queryByText("Add to Home Screen")).toBeNull();
    expect(installOfferHandled()).toBe(true);
  });

  it("stays hidden on iOS once the app is installed", () => {
    useIosUa();
    mocks.installState.current = "installed";

    const view = render(<InstallHint roundFinished />);

    expect(view.queryByText("Add to Home Screen")).toBeNull();
  });
});
