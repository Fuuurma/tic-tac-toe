import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(new URL(import.meta.url).pathname), "..", "..");
const indexHtml = readFileSync(join(repoRoot, "index.html"), "utf8");
const publicDir = join(repoRoot, "public");
const SHARE_IMAGE_URL = "https://tic-tac-toe-1ou.pages.dev/og-image.png";

type Attrs = Record<string, string>;

const parseTags = (html: string): Attrs[] => {
  const tags: Attrs[] = [];
  for (const match of html.matchAll(/<(meta|link)\b([^>]*)>/gi)) {
    const attrs: Attrs = {};
    for (const attr of match[2]!.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g)) {
      attrs[attr[1]!.toLowerCase()] = attr[2]!;
    }
    attrs.__tag = match[1]!.toLowerCase();
    tags.push(attrs);
  }
  return tags;
};

const tags = parseTags(indexHtml);

const metaBy = (key: "property" | "name", value: string) =>
  tags.find((tag) => tag.__tag === "meta" && tag[key] === value);

const linkByRel = (rel: string) =>
  tags.find((tag) => tag.__tag === "link" && tag.rel === rel);

const pngSize = (file: string): { width: number; height: number } => {
  const buf = readFileSync(file);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
};

describe("share metadata", () => {
  it("declares canonical and og:url for the deployed site", () => {
    expect(linkByRel("canonical")?.href).toBe("https://tic-tac-toe-1ou.pages.dev/");
    expect(metaBy("property", "og:url")?.content).toBe("https://tic-tac-toe-1ou.pages.dev/");
  });

  it("declares an og image with alt text", () => {
    expect(metaBy("property", "og:image")?.content).toBe(SHARE_IMAGE_URL);
    expect(metaBy("property", "og:image:alt")?.content).toBeTruthy();
  });

  it("declares a twitter large-image card with the board image", () => {
    expect(metaBy("name", "twitter:card")?.content).toBe("summary_large_image");
    expect(metaBy("name", "twitter:image")?.content).toBe(SHARE_IMAGE_URL);
  });

  it("ships the og image as a 1200x630 PNG", () => {
    const file = join(publicDir, "og-image.png");
    expect(existsSync(file)).toBe(true);
    expect(pngSize(file)).toEqual({ width: 1200, height: 630 });
  });
});
