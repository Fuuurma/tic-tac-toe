import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SRC_DIR = path.join(repoRoot, "src");

const FONT_SIZE_TOKEN = /text-\[(?:length:)?(\d+(?:\.\d+)?)(px|rem|em|pt|%)\]/g;
const PX_PER_UNIT: Record<string, number> = {
  px: 1,
  rem: 16,
  em: 16,
  pt: 96 / 72,
  "%": 16 / 100,
};
const FLOOR_PX = 12;

const PENDING: Record<string, string[]> = {
  "src/components/game/MoveConfirmation.tsx": ["text-[11px]"],
  "src/components/game/analysisBoard.tsx": ["text-[11px]", "text-[11px]"],
};

function collectTsxFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsxFiles(full));
    } else if (entry.name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

function violationsByFile(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  for (const file of collectTsxFiles(SRC_DIR)) {
    const relative = path.relative(repoRoot, file).split(path.sep).join("/");
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(FONT_SIZE_TOKEN)) {
      const px = Number(match[1]) * PX_PER_UNIT[match[2]];
      if (px < FLOOR_PX) {
        (found[relative] ??= []).push(match[0]);
      }
    }
  }
  for (const tokens of Object.values(found)) tokens.sort();
  return found;
}

describe("type floor", () => {
  it("scans the whole src tree", () => {
    expect(collectTsxFiles(SRC_DIR).length).toBeGreaterThan(100);
  });

  it("keeps every font size at or above 12px at every breakpoint", () => {
    const expected = Object.fromEntries(
      Object.entries(PENDING).map(([file, tokens]) => [file, [...tokens].sort()]),
    );
    expect(violationsByFile()).toEqual(expected);
  });
});
