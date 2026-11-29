"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SocialReactions } from "./socialReactions";
import type { Reaction } from "@/lib/social";
import { setLocale } from "@/i18n/language";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

afterEach(() => {
  cleanup();
  setLocale("en");
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const renderPanel = () =>
  render(<SocialReactions ready={false} reaction={null} send={() => true} />);

const trigger = () => screen.getByRole("button", { name: "Reactions" });
const picker = () => screen.queryByRole("group", { name: "Reactions" });

describe("SocialReactions", () => {
  it("re-renders its labels when the locale switches", () => {
    renderPanel();
    expect(screen.getByText("Reactions")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Mute reactions" }),
    ).toBeTruthy();

    act(() => setLocale("es"));

    expect(screen.getByText("Reacciones")).toBeTruthy();
    expect(screen.queryByText("Reactions")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Silenciar reacciones" }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Reacciones disponibles al conectar",
      }),
    );
    expect(screen.getByText(/¡Hola!/)).toBeTruthy();
  });

  it("reads as unmuted when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    renderPanel();

    const mute = screen.getByRole("button", { name: "Mute reactions" });
    expect(mute.getAttribute("aria-pressed")).toBe("false");
  });

  it("remembers the mute choice on the next mount", () => {
    const first = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Mute reactions" }));
    expect(
      screen.getByRole("button", { name: "Unmute reactions" }),
    ).toBeTruthy();
    first.unmount();

    renderPanel();
    expect(
      screen.getByRole("button", { name: "Unmute reactions" }),
    ).toBeTruthy();
  });

  it("still toggles when the mute write throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Mute reactions" }));
    expect(
      screen.getByRole("button", { name: "Unmute reactions" }),
    ).toBeTruthy();
  });
});

describe("SocialReactions picker", () => {
  const renderReady = (send: (id: Reaction) => boolean = () => true) =>
    render(<SocialReactions ready reaction={null} send={send} />);

  it("stays closed until the trigger is pressed", () => {
    renderReady();

    expect(picker()).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger());
    expect(picker()).not.toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
  });

  it("closes when the trigger is pressed again", () => {
    renderReady();

    fireEvent.click(trigger());
    expect(picker()).not.toBeNull();
    fireEvent.click(trigger());
    expect(picker()).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("reports its expanded state and controls the panel", () => {
    renderReady();

    const button = trigger();
    expect(button.getAttribute("aria-controls")).toBeNull();
    fireEvent.click(button);

    const panel = picker() as HTMLElement;
    expect(panel).not.toBeNull();
    expect(button.getAttribute("aria-controls")).toBe(panel.id);
  });

  it("names the trigger by availability", () => {
    render(<SocialReactions ready={false} reaction={null} send={() => true} />);

    expect(
      screen.getByRole("button", {
        name: "Reactions available when connected",
      }),
    ).toBeTruthy();
  });

  it("closes after a reaction choice and leaves one status notice", () => {
    const send = vi.fn(() => true);
    renderReady(send);

    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("button", { name: "👋 Hello!" }));

    expect(send).toHaveBeenCalledWith("hello");
    expect(picker()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Sent");
  });

  it("closes after a choice even when the send fails", () => {
    const send = vi.fn(() => false);
    renderReady(send);

    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("button", { name: "🍀 Good luck!" }));

    expect(send).toHaveBeenCalledWith("good_luck");
    expect(picker()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Could not send");
  });

  it("closes on an outside press without sending a reaction", () => {
    const send = vi.fn(() => true);
    render(
      <>
        <SocialReactions ready reaction={null} send={send} />
        <div data-testid="outside" />
      </>,
    );

    fireEvent.click(trigger());
    expect(picker()).not.toBeNull();

    fireEvent.click(screen.getByTestId("outside"));
    expect(picker()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("stays open when the press lands inside the panel", () => {
    renderReady();

    fireEvent.click(trigger());
    const panel = picker() as HTMLElement;
    fireEvent.click(panel);

    expect(picker()).not.toBeNull();
  });

  it("closes on Escape without letting the key reach a parent", () => {
    const onParentKeyDown = vi.fn();
    render(
      <div onKeyDown={onParentKeyDown}>
        <SocialReactions ready reaction={null} send={() => true} />
      </div>,
    );

    fireEvent.click(trigger());
    expect(picker()).not.toBeNull();

    fireEvent.keyDown(screen.getByRole("button", { name: "👋 Hello!" }), {
      key: "Escape",
    });

    expect(picker()).toBeNull();
    expect(onParentKeyDown).not.toHaveBeenCalled();
  });
});

describe("SocialReactions placement", () => {
  const rect = {
    top: 800,
    left: 350,
    width: 24,
    height: 24,
    right: 374,
    bottom: 824,
    x: 350,
    y: 800,
    toJSON: () => ({}),
  };

  function withGeometry({
    panelWidth = 192,
    panelHeight = 300,
    viewport = { width: 390, height: 900 },
  } = {}) {
    const rectSpy = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockReturnValue(rect as DOMRect);
    const width = vi
      .spyOn(HTMLElement.prototype, "offsetWidth", "get")
      .mockReturnValue(panelWidth);
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(panelHeight);
    const vw = vi
      .spyOn(document.documentElement, "clientWidth", "get")
      .mockReturnValue(viewport.width);
    const vh = vi
      .spyOn(document.documentElement, "clientHeight", "get")
      .mockReturnValue(viewport.height);
    return () =>
      [rectSpy, width, height, vw, vh].forEach((spy) => spy.mockRestore());
  }

  it("flips and shifts inside the viewport instead of hanging off right-0", () => {
    const restore = withGeometry();
    render(<SocialReactions ready reaction={null} send={() => true} />);
    fireEvent.click(trigger());

    const panel = picker() as HTMLElement;
    expect(panel.style.top).toBe("-306px");
    expect(panel.style.left).toBe("-160px");
    expect(panel.className).not.toContain("right-0");
    restore();
  });
});
