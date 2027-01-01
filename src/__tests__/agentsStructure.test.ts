import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the path inventory in AGENTS.md: lint, tsc and vitest all pass on a wrong
 * path. Scoped to the "Project Structure" section, because the rest is prose that may
 * mention things that are not paths.
 */

const repoRoot = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");
const agents = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");

const structureSection = (() => {
  const start = agents.indexOf("## Project Structure");
  expect(start, "AGENTS.md should still have a Project Structure section").toBeGreaterThan(-1);
  const next = agents.indexOf("\n## ", start + 1);
  return agents.slice(start, next === -1 ? undefined : next);
})();

/** Inline-code spans that look like repo paths, e.g. `src/game/logic.ts`. */
const referencedPaths = [
  ...new Set(
    [...structureSection.matchAll(/`([^`]+)`/g)]
      .map((m) => m[1]!)
      // Trailing prose inside the backticks is not part of the path.
      .map((raw) => raw.split(/[ ,—]/)[0]!)
      .filter((p) => /^[./]|^[a-z0-9_-]+[/.]/.test(p) && !p.includes("*")),
  ),
];

describe("AGENTS.md project structure", () => {
  it("finds the paths it is meant to check", () => {
    // If the section format changes, this fails loudly rather than the checks
    // below silently passing on an empty list.
    expect(referencedPaths.length).toBeGreaterThan(5);
  });

  it.each(referencedPaths)("%s exists", (path) => {
    expect(
      existsSync(join(repoRoot, path)),
      `${path} is listed in AGENTS.md Project Structure but does not exist`,
    ).toBe(true);
  });

  it("still lists the directories the repo actually has", () => {
    // The other direction: a path that exists but is undocumented is a gap,
    // though a softer one. Only top-level src/ entries are required.
    for (const dir of ["src/game", "src/hooks", "src/components", "src/lib"]) {
      expect(existsSync(join(repoRoot, dir)), `${dir} should be documented`).toBe(true);
      expect(structureSection, `${dir} should be named in AGENTS.md`).toContain(dir);
    }
  });
});
