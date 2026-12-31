import { describe, expect, it } from "vitest";
import {
  bootAssetUrlsFromHtml,
  isPrecacheShellUrl,
  requiredShellAssetUrls,
  staticChunkClosureUrls,
} from "../../scripts/precache-policy.mjs";

describe("precache shell policy", () => {
  it.each([
    "/",
    "/favicon.svg",
    "/apple-touch-icon.png",
    "/icon-192.png",
    "/manifest.webmanifest",
    "/theme-init.js",
  ])("precaches the static shell URL %s", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(true);
  });

  it.each([
    "/assets/source-sans-3-latin-wght-normal-BqRLTx4X.woff2",
    "/assets/source-sans-3-latin-ext-wght-normal-C8iNium2.woff2",
    "/assets/syne-latin-wght-normal-BVsvWWA4.woff2",
    "/assets/syne-latin-ext-wght-normal-JjI8ZrW1.woff2",
  ])("precaches the latin font subset %s", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(true);
  });

  it.each(["cyrillic", "cyrillic-ext", "greek", "greek-ext", "vietnamese"])(
    "leaves the %s font subset out of the install precache",
    (subset) => {
      expect(
        isPrecacheShellUrl(
          `/assets/source-sans-3-${subset}-wght-normal-Hash1234.woff2`,
        ),
      ).toBe(false);
    },
  );

  it.each([
    "/icon-512.png",
    "/icon-maskable-512.png",
    "/privacy/",
    "/robots.txt",
    "/sitemap.xml",
  ])("leaves the non-boot public URL %s out of the install precache", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(false);
  });

  it.each([
    "/assets/solver.worker-BKjK6QsJ.js",
    "/assets/onlineGameSurface-CrHooEze.js",
    "/assets/replayTheater-oEYl5BIV.js",
    "/assets/preferencesSheet-Dzb2iWVH.js",
    "/assets/playerSettingsSheet-hEyhjgOf.js",
    "/assets/helpDrawer-DRfUAz97.js",
    "/assets/duelResult-BL7DV0MZ.js",
    "/assets/onboardingFlow-CsXWGqrp.js",
    "/assets/es-DjCAMdRu.js",
    "/assets/appearancePickers-BK9W8cuB.js",
    "/assets/backgroundPatternEngine-4Rftt0T4.js",
    "/assets/languageSwitcher-BClB5OMm.js",
  ])("leaves the deferred chunk %s out of the install precache", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(false);
    expect(
      isPrecacheShellUrl(urlPath, new Set(["/assets/index-Abcd1234.js"])),
    ).toBe(false);
  });

  it.each([
    "/assets/index-fwXgz6Uh.js",
    "/assets/index-B0WeBlzF.css",
    "/assets/icons-CaaPUHTl.js",
    "/assets/thinking-orbs-DVLmS4WO.js",
    "/assets/lobbyForm-DDT4oySo.js",
    "/assets/ctaStyle-DAv83I9f.js",
    "/assets/pickerClasses-Dtq4v7vE.js",
    "/assets/usePlayerCount-CEjuiRd6.js",
    "/assets/constants-D-caJmMx.js",
  ])("rejects the emitted chunk %s when it is not in the required set", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(false);
    expect(
      isPrecacheShellUrl(urlPath, new Set(["/assets/other-XyZ987.js"])),
    ).toBe(false);
  });

  it("admits exactly the asset URLs in the required set", () => {
    const required = new Set([
      "/assets/index-fwXgz6Uh.js",
      "/assets/index-B0WeBlzF.css",
      "/assets/icons-CaaPUHTl.js",
      "/assets/thinking-orbs-DVLmS4WO.js",
      "/assets/lobbyForm-DDT4oySo.js",
      "/assets/ctaStyle-DAv83I9f.js",
      "/assets/pickerClasses-Dtq4v7vE.js",
      "/assets/usePlayerCount-CEjuiRd6.js",
    ]);
    for (const urlPath of required) {
      expect(isPrecacheShellUrl(urlPath, required)).toBe(true);
    }
    expect(
      isPrecacheShellUrl("/assets/solver.worker-BKjK6QsJ.js", required),
    ).toBe(false);
    expect(
      isPrecacheShellUrl("/assets/lobbyForm-DDT4oySo.css", required),
    ).toBe(false);
  });

  it.each([
    "/assets/futureFeature-Abcd1234.js",
    "/assets/unknown-Abcd1234.css",
    "/og-image.png",
  ])("does not precache an unrecognised build artifact %s", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(false);
  });
});

describe("bootAssetUrlsFromHtml", () => {
  it("collects same-origin asset URLs from module scripts, modulepreloads and stylesheets", () => {
    const html = `<!doctype html><html><head>
<script src="/theme-init.js"></script>
<script type="module" crossorigin src="/assets/index-abc123.js"></script>
<script type='module' src='/assets/single-quo-def456.js'></script>
<link rel="modulepreload" crossorigin href="/assets/react-vendor-ghi789.js">
<link rel="modulepreload" href="/assets/icons-jkl012.js?v=2">
<link rel="stylesheet" crossorigin href="/assets/index-mno345.css">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="canonical" href="https://tic-tac-toe-1ou.pages.dev/">
</head></html>`;
    expect(bootAssetUrlsFromHtml(html)).toEqual(
      new Set([
        "/assets/index-abc123.js",
        "/assets/single-quo-def456.js",
        "/assets/react-vendor-ghi789.js",
        "/assets/icons-jkl012.js",
        "/assets/index-mno345.css",
      ]),
    );
  });

  it("ignores inline, external, protocol-relative and traversal references", () => {
    const html = `<head>
<script type="module">import "./inline.js"</script>
<script type="module" src="https://cdn.example.com/assets/ext-1.js"></script>
<script type="module" src="//cdn.example.com/assets/proto-2.js"></script>
<script type="module" src="/assets/../escape-3.js"></script>
<script type="text/javascript" src="/assets/not-module-4.js"></script>
<link rel="modulepreload" href="../assets/up-5.js">
<link rel="stylesheet" href="https://fonts.example.com/assets/font-6.css">
<link rel="preload" as="font" href="/assets/font-7.woff2">
<link rel="stylesheet" href="/assets/ok-8.css">
</head>`;
    expect(bootAssetUrlsFromHtml(html)).toEqual(new Set(["/assets/ok-8.css"]));
  });
});

describe("staticChunkClosureUrls", () => {
  it("follows static relative imports transitively without crossing dynamic imports", () => {
    const chunks = new Map([
      [
        "entry-a.js",
        `import { a } from "./shared-b.js";
import "./sideEffect-c.js";
export { d } from "./reexport-d.js";
const lazy = () => import("./lazy-e.js");
const lazyTpl = () => import(\`./lazyTpl-f.js\`);`,
      ],
      ["shared-b.js", `import "./deep-g.js";`],
      ["sideEffect-c.js", ``],
      ["reexport-d.js", `import h from "./deep-g.js";`],
      ["deep-g.js", ``],
      ["lazy-e.js", `import "./never-i.js";`],
      ["lazyTpl-f.js", ``],
      ["never-i.js", ``],
    ]);
    expect(staticChunkClosureUrls("entry-a.js", chunks)).toEqual(
      new Set([
        "/assets/entry-a.js",
        "/assets/shared-b.js",
        "/assets/sideEffect-c.js",
        "/assets/reexport-d.js",
        "/assets/deep-g.js",
      ]),
    );
  });

  it("ignores bare specifiers and resolves nested relative paths", () => {
    const chunks = new Map([
      [
        "entry-a.js",
        `import "react"; import x from "pkg/sub"; import y from "./nested/ok-b.js";`,
      ],
      ["nested/ok-b.js", `import z from "../sibling-c.js";`],
      ["sibling-c.js", ``],
    ]);
    expect(staticChunkClosureUrls("entry-a.js", chunks)).toEqual(
      new Set([
        "/assets/entry-a.js",
        "/assets/nested/ok-b.js",
        "/assets/sibling-c.js",
      ]),
    );
  });

  it("returns just the entry URL when its source is unknown", () => {
    expect(staticChunkClosureUrls("missing-a.js", new Map())).toEqual(
      new Set(["/assets/missing-a.js"]),
    );
  });
});

describe("requiredShellAssetUrls", () => {
  it("unions the boot HTML assets with the lobbyForm static closure", () => {
    const html = `<head>
<script type="module" src="/assets/index-aaa.js"></script>
<link rel="modulepreload" href="/assets/react-vendor-bbb.js">
<link rel="stylesheet" href="/assets/index-ccc.css">
</head>`;
    const chunks = new Map([
      ["index-aaa.js", `import "./indexOnly-jjj.js";`],
      ["indexOnly-jjj.js", ``],
      [
        "lobbyForm-fff.js",
        `import { x } from "./lobbyDep-ggg.js"; import("./deferredHhh.js");`,
      ],
      ["lobbyDep-ggg.js", `import "./shared-kkk.js";`],
      ["shared-kkk.js", ``],
      ["deferredHhh.js", ``],
    ]);
    expect(requiredShellAssetUrls(html, chunks)).toEqual(
      new Set([
        "/assets/index-aaa.js",
        "/assets/react-vendor-bbb.js",
        "/assets/index-ccc.css",
        "/assets/lobbyForm-fff.js",
        "/assets/lobbyDep-ggg.js",
        "/assets/shared-kkk.js",
      ]),
    );
  });

  it("returns only the boot HTML assets when no lobbyForm chunk is emitted", () => {
    const html = `<script type="module" src="/assets/index-aaa.js"></script>`;
    const chunks = new Map([
      ["index-aaa.js", `import "./dep-bbb.js";`],
      ["dep-bbb.js", ``],
    ]);
    expect(requiredShellAssetUrls(html, chunks)).toEqual(
      new Set(["/assets/index-aaa.js"]),
    );
  });
});
