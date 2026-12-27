"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameVariants } from "@/game/constants";
import { buildTables } from "@/game/solver";
import { installWorkerMessage } from "@/lib/solverClient";
import { OpeningCompass } from "./openingCompass";

class MockWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  postMessage() {}
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("OpeningCompass solver readiness", () => {
  it("fills openings and replies as each variant's tables arrive", () => {
    vi.stubGlobal("Worker", MockWorker);
    render(<OpeningCompass />);

    expect(screen.queryByTestId("opening-cell-0")).toBeNull();

    act(() => {
      installWorkerMessage(
        GameVariants.VANISH,
        buildTables(GameVariants.VANISH).tables,
      );
    });

    expect(screen.getByTestId("opening-cell-0")).toBeTruthy();
    fireEvent.click(screen.getByTestId("opening-cell-4"));
    expect(screen.getAllByTestId(/^reply-\d+$/)).toHaveLength(8);

    fireEvent.click(screen.getByRole("radio", { name: "Move" }));
    expect(screen.queryByTestId("opening-cell-0")).toBeNull();

    act(() => {
      installWorkerMessage(
        GameVariants.MOVE,
        buildTables(GameVariants.MOVE).tables,
      );
    });

    expect(
      screen.getByTestId("opening-cell-0").getAttribute("data-outcome"),
    ).toBe("draw");
  }, 30_000);
});
