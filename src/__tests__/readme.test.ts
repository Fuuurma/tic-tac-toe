import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");
const readme = readFileSync(join(repoRoot, "README.md"), "utf8");

describe("README.md", () => {
  it("keeps the Before launch checklist", () => {
    expect(readme).toContain("## Before launch");
  });

  it("describes no sign-in mechanism", () => {
    expect(readme, 'README must agree with AGENTS.md\'s "Auth: None (guest-only)"').not.toMatch(/oauth/i);
  });
});
