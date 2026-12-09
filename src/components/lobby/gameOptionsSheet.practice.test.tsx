import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { builtinEnvironments } from "vitest/runtime";
import type { RenderResult } from "@testing-library/react";
import { LobbyForm } from "./lobbyForm";

let teardownEnvironment: (() => unknown) | undefined;

beforeAll(async () => {
  const env = await builtinEnvironments.jsdom.setup(globalThis, {});
  teardownEnvironment = () => env.teardown(globalThis);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
    };
  }
});

afterAll(async () => {
  await teardownEnvironment?.();
});

afterEach(cleanup);

beforeEach(() => {
  window.localStorage.clear();
});

const openOptions = (view: RenderResult) => {
  fireEvent.click(view.getByRole("button", { name: "Game options" }));
};

const cell = (view: RenderResult, name: string) =>
  view.getByRole("button", { name });

const OWN_MARK = "Row 1 column 1, occupied by X, pick up";
const OPPONENT_MARK = "Row 1 column 2, occupied by O";
const FAR_EMPTY = "Row 3 column 3, empty";
const DIAGONAL_EMPTY = "Row 2 column 2, empty";

const expectOptionsIntact = (
  view: RenderResult,
  variant: string,
  clock: string,
  onStart: ReturnType<typeof vi.fn>,
) => {
  expect(view.getByRole("radio", { name: variant }).getAttribute("aria-checked")).toBe("true");
  expect(view.getByRole("radio", { name: clock }).getAttribute("aria-checked")).toBe("true");
  expect(onStart).not.toHaveBeenCalled();
};

describe("GameOptionsSheet rule practice", () => {
  it("offers no practice action while Vanish is selected", () => {
    const view = render(<LobbyForm onStart={vi.fn()} />);
    openOptions(view);
    expect(view.queryByRole("button", { name: /Try the .* rule/ })).toBeNull();
  });

  it("Move: a nonadjacent empty cell completes the exercise and Back keeps the options", () => {
    const onStart = vi.fn();
    const view = render(<LobbyForm onStart={onStart} />);
    openOptions(view);
    fireEvent.click(view.getByRole("radio", { name: "Move" }));
    fireEvent.click(view.getByRole("radio", { name: "20 seconds" }));
    fireEvent.click(view.getByRole("button", { name: "Try the Move rule" }));

    fireEvent.click(cell(view, OPPONENT_MARK));
    expect(view.queryByText(/That's the Move rule/)).toBeNull();

    fireEvent.click(cell(view, OWN_MARK));
    fireEvent.click(cell(view, `${FAR_EMPTY}, move here`));
    expect(view.getByText(/That's the Move rule/)).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Back to options" }));
    expectOptionsIntact(view, "Move", "20 seconds", onStart);
  });

  it("Slide: a nonadjacent target cannot complete it, a diagonal slide can, and Back keeps the options", () => {
    const onStart = vi.fn();
    const view = render(<LobbyForm onStart={onStart} />);
    openOptions(view);
    fireEvent.click(view.getByRole("radio", { name: "Slide" }));
    fireEvent.click(view.getByRole("radio", { name: "20 seconds" }));
    fireEvent.click(view.getByRole("button", { name: "Try the Slide rule" }));

    fireEvent.click(cell(view, OPPONENT_MARK));
    expect(view.queryByText(/That's the Slide rule/)).toBeNull();

    fireEvent.click(cell(view, OWN_MARK));
    fireEvent.click(cell(view, FAR_EMPTY));
    expect(view.queryByText(/That's the Slide rule/)).toBeNull();
    expect(cell(view, OWN_MARK)).toBeTruthy();

    fireEvent.click(cell(view, OWN_MARK));
    fireEvent.click(cell(view, `${DIAGONAL_EMPTY}, slide here`));
    expect(view.getByText(/That's the Slide rule/)).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Back to options" }));
    expectOptionsIntact(view, "Slide", "20 seconds", onStart);
  });
});
