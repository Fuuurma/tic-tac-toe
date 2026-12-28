"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ProgressTransferSheet } from "./progressTransferSheet";
import { PreferencesSheet } from "./preferencesSheet";
import { createProgressBackup, parseProgressBackup } from "@/lib/progressBackup";
import { resetInstallPromptForTests } from "@/lib/installPrompt";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
}

const snapshot = () => {
  const entries: Record<string, string> = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key !== null) entries[key] = window.localStorage.getItem(key) ?? "";
  }
  return entries;
};

const renderSheet = (
  props: {
    copyText?: (text: string) => Promise<boolean>;
    onRestored?: (count: number) => void;
  } = {},
) =>
  render(
    <ProgressTransferSheet
      open
      onClose={vi.fn()}
      title="Transfer progress"
      copyText={props.copyText ?? vi.fn().mockResolvedValue(true)}
      onRestored={props.onRestored ?? vi.fn()}
    />,
  );

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  resetInstallPromptForTests();
});

describe("ProgressTransferSheet", () => {
  it("reveals the current progress only for manual copying", async () => {
    window.localStorage.setItem("tic-tac-toe:guestId", "guest:current");
    window.localStorage.setItem(
      "tic-tac-toe:stats:guest:current",
      JSON.stringify({ wins: 3 }),
    );

    renderSheet({ copyText: vi.fn().mockResolvedValue(false) });
    expect(screen.queryByLabelText("Your transfer code")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    const code = (await screen.findByLabelText("Your transfer code")).textContent ?? "";
    const parsed = parseProgressBackup(code);
    expect(parsed?.guestId).toBe("guest:current");
    expect(parsed?.entries["tic-tac-toe:stats:guest:current"]).toBe(
      JSON.stringify({ wins: 3 }),
    );
  });

  it("copies the code and announces it", async () => {
    window.localStorage.setItem("tic-tac-toe:guestId", "guest:current");
    const copyText = vi.fn().mockResolvedValue(true);

    renderSheet({ copyText });
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));

    expect(copyText).toHaveBeenCalledTimes(1);
    expect(parseProgressBackup(copyText.mock.calls[0][0])?.guestId).toBe("guest:current");
    expect(await screen.findByText("Code copied.")).toBeTruthy();
    expect(screen.queryByLabelText("Your transfer code")).toBeNull();
  });

  it("asks for a manual copy when the clipboard is refused", async () => {
    renderSheet({ copyText: vi.fn().mockResolvedValue(false) });

    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));

    expect(
      await screen.findByText("Could not copy. Select the code and copy it by hand."),
    ).toBeTruthy();
  });

  it("rejects an invalid code without writing anything", () => {
    window.localStorage.setItem("tic-tac-toe:guestId", "guest:current");
    window.localStorage.setItem("tic-tac-toe:theme", "dark");
    const before = snapshot();

    renderSheet();
    fireEvent.change(screen.getByLabelText("Paste a transfer code"), {
      target: { value: "TTT1.broken.00000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Restore progress" }));

    expect(screen.getByRole("alert").textContent).toBe(
      "That code is not valid. Check it and try again.",
    );
    expect(snapshot()).toEqual(before);
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });

  it("confirms a valid code, applies the writes and reports the count", async () => {
    window.localStorage.setItem("tic-tac-toe:guestId", "guest:sender");
    window.localStorage.setItem("tic-tac-toe:displayName", "Sender");
    window.localStorage.setItem(
      "tic-tac-toe:stats:guest:sender",
      JSON.stringify({ wins: 5 }),
    );
    window.localStorage.setItem("tic-tac-toe:theme", "dark");
    const code = createProgressBackup(window.localStorage);

    window.localStorage.clear();
    window.localStorage.setItem("tic-tac-toe:guestId", "guest:receiver");
    window.localStorage.setItem("tic-tac-toe:displayName", "Receiver");
    window.localStorage.setItem("tic-tac-toe:theme", "light");
    const onRestored = vi.fn();

    renderSheet({ onRestored });
    fireEvent.change(screen.getByLabelText("Paste a transfer code"), {
      target: { value: code },
    });
    fireEvent.click(screen.getByRole("button", { name: "Restore progress" }));

    expect(
      await screen.findByRole("dialog", {
        name: "Replace this device's progress?",
      }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(onRestored).toHaveBeenCalledWith(2));
    expect(
      window.localStorage.getItem("tic-tac-toe:stats:guest:receiver"),
    ).toBe(JSON.stringify({ wins: 5 }));
    expect(window.localStorage.getItem("tic-tac-toe:theme")).toBe("dark");
    expect(window.localStorage.getItem("tic-tac-toe:guestId")).toBe(
      "guest:receiver",
    );
    expect(window.localStorage.getItem("tic-tac-toe:displayName")).toBe(
      "Receiver",
    );
  });

  it("explains when storage is unavailable and shows no code", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("denied");
    });

    renderSheet();

    expect(
      screen.getByText(
        "Progress transfer is not available because this browser is not letting the app store data.",
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Your transfer code")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy code" })).toBeNull();
  });

  it("opens the transfer sheet from the Preferences record group", async () => {
    render(
      <PreferencesSheet isOpen onClose={vi.fn()} onHowToPlay={vi.fn()} />,
    );

    expect(
      screen.queryByRole("dialog", { name: "Transfer progress" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Data and privacy" }));
    fireEvent.click(screen.getByRole("button", { name: "Transfer progress" }));

    expect(
      await screen.findByRole("dialog", { name: "Transfer progress" }),
    ).toBeTruthy();
  });
});
