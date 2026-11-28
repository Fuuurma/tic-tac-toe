import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");
const specPath = join(repoRoot, "PRODUCT-SPEC.md");
const spec = existsSync(specPath) ? readFileSync(specPath, "utf8") : null;
const readme = readFileSync(join(repoRoot, "README.md"), "utf8");

const REQUIRED_HEADINGS = [
  "## Players and product value",
  "## Player journeys",
  "## Design and release bar",
  "## Simplify first",
];

const markdownHeadings = (markdown: string): string[] =>
  markdown
    .split("\n")
    .filter((line) => /^#{1,6}\s+\S/.test(line))
    .map((line) => line.replace(/^#{1,6}\s+/, "").replace(/\s+#+\s*$/, "").trim());

const githubSlug = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/ /g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "");

const relativeLinks = (markdown: string): { path: string; anchor: string | null }[] => {
  const links: { path: string; anchor: string | null }[] = [];
  for (const match of markdown.matchAll(/\[[^\]]*\]\(\s*([^)\s]+)[^)]*\)/g)) {
    const target = match[1] ?? "";
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const hash = target.indexOf("#");
    const anchor = hash === -1 ? null : target.slice(hash + 1) || null;
    links.push({ path: hash === -1 ? target : target.slice(0, hash), anchor });
  }
  return links;
};

describe("PRODUCT-SPEC.md", () => {
  it("exists at the repo root", () => {
    expect(spec, "PRODUCT-SPEC.md is missing").not.toBeNull();
  });

  it("carries the four product sections", () => {
    for (const heading of REQUIRED_HEADINGS) {
      expect(spec, `PRODUCT-SPEC.md never mentions "${heading}"`).toContain(heading);
    }
  });

  it("links only to files and anchors that exist", () => {
    const broken: string[] = [];
    for (const { path, anchor } of relativeLinks(spec ?? "")) {
      const label = `${path}${anchor ? `#${anchor}` : ""}`;
      const filePath = resolve(repoRoot, path || "PRODUCT-SPEC.md");
      if (!existsSync(filePath)) {
        broken.push(`${label} (file missing)`);
        continue;
      }
      if (anchor) {
        const slugs = markdownHeadings(readFileSync(filePath, "utf8")).map(githubSlug);
        if (!slugs.includes(anchor)) {
          broken.push(`${label} (heading missing)`);
        }
      }
    }
    expect(broken, "PRODUCT-SPEC.md has links that do not resolve").toEqual([]);
  });
});

describe("README.md docs list", () => {
  it("links to PRODUCT-SPEC.md", () => {
    expect(readme).toContain("[PRODUCT-SPEC.md](PRODUCT-SPEC.md)");
  });
});
