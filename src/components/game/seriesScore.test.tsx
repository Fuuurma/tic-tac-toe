"@vitest-environment jsdom";

import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { setLocale } from "@/i18n/language";
import { SeriesScore } from "./seriesScore";

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe("SeriesScore", () => {
  it("reads the tally from the host's side", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role="host" />);

    expect(screen.getByRole("status").textContent).toBe("Series: 2–1");
  });

  it("flips the tally for the guest", () => {
    render(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role="guest" />);

    expect(screen.getByRole("status").textContent).toBe("Series: 1–2");
  });

  it("renders nothing without a series, a role or any win", () => {
    const { container, rerender } = render(<SeriesScore series={undefined} role="host" />);
    expect(container.firstChild).toBeNull();

    rerender(<SeriesScore series={{ hostWins: 0, guestWins: 0 }} role="host" />);
    expect(container.firstChild).toBeNull();

    rerender(<SeriesScore series={{ hostWins: 2, guestWins: 1 }} role={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("retranslates on a locale switch", () => {
    render(<SeriesScore series={{ hostWins: 1, guestWins: 0 }} role="host" />);

    act(() => setLocale("es"));

    expect(screen.getByRole("status").textContent).toBe("Serie: 1–0");
  });
});
