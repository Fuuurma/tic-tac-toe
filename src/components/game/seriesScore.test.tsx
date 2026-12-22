"@vitest-environment jsdom";

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SeriesScore } from "./seriesScore";

afterEach(() => {
  cleanup();
});

describe("SeriesScore", () => {
  it("shows the host perspective for the host role", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role="host" />);
    expect(screen.getByRole("status").textContent).toBe("Series: 2–1");
  });

  it("shows the guest perspective for the guest role", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role="guest" />);
    expect(screen.getByRole("status").textContent).toBe("Series: 1–2");
  });

  it("renders nothing when series is undefined", () => {
    render(<SeriesScore series={undefined} role="host" />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("renders nothing when the tally is zero", () => {
    render(<SeriesScore series={{ hostWins: 0, guestWins: 0 }} role="host" />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("renders nothing when role is null", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role={null} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
