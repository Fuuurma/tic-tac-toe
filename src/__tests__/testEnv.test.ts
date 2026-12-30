import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = join(import.meta.dirname, "..", "..");
const VITEST = join(REPO, "node_modules", "vitest", "vitest.mjs");
const CANARY = "src/hooks/useGameStats.reset.test.tsx";

describe("test environment", () => {
  it("a React act suite stays green with NODE_ENV=production inherited", () => {
    let report: { success: boolean; numPassedTests: number };
    try {
      report = JSON.parse(
        execFileSync(process.execPath, [VITEST, "run", CANARY, "--reporter=json"], {
          cwd: REPO,
          env: { ...process.env, NODE_ENV: "production" },
          stdio: "pipe",
          timeout: 60_000,
        }).toString(),
      );
    } catch (error) {
      const out = String((error as { stdout?: Buffer }).stdout ?? error);
      expect.fail(
        `vitest run failed under NODE_ENV=production — the pin is gone or broken:\n${out.slice(-2000)}`,
      );
    }
    expect(report.success).toBe(true);
    expect(report.numPassedTests).toBeGreaterThan(0);
  }, 60_000);

  it("pins test and hook timeouts for worker contention", async () => {
    const config = (await import("../../vitest.config")).default;
    const test = "test" in config ? config.test : undefined;
    expect(test?.testTimeout).toBe(20_000);
    expect(test?.hookTimeout).toBe(30_000);
  });
});
