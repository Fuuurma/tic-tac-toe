"@vitest-environment jsdom";

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { setLocale } from "@/i18n/language";
import { LanguageSwitcher } from "./languageSwitcher";

afterEach(() => {
  cleanup();
  setLocale("en");
});

describe("flag presentation", () => {
  it("keeps the language names accessible while showing only colored flag icons", () => {
    render(<LanguageSwitcher variant="flags" />);

    for (const name of ["English", "Español"]) {
      const option = screen.getByRole("button", { name });
      expect(option.textContent).toBe("");
      expect(option.querySelector("svg")).not.toBeNull();
    }
  });
});
