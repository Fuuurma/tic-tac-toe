import { describe, expect, it } from "vitest";
import { isPrecacheShellUrl } from "../../scripts/precache-policy.mjs";

describe("precache shell policy", () => {
  it.each([
    "/",
    "/assets/index-B-IwBMYt.js",
    "/assets/index-D4Y6HxLY.css",
    "/assets/react-vendor-jLPDi9bH.js",
    "/assets/language-CHzxtQrT.js",
    "/assets/rolldown-runtime-DN1TCW_I.js",
    "/favicon.svg",
    "/apple-touch-icon.png",
    "/icon-192.png",
    "/manifest.webmanifest",
    "/theme-init.js",
  ])("precaches the boot shell URL %s", (urlPath) => {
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
    "/assets/icons-CSqEf2vZ.js",
    "/assets/thinking-orbs-Cpf6J2EC.js",
    "/assets/solver.worker-BKjK6QsJ.js",
    "/assets/onlineGameSurface-CrHooEze.js",
    "/assets/replayTheater-oEYl5BIV.js",
    "/assets/preferencesSheet-Dzb2iWVH.js",
    "/assets/playerSettingsSheet-hEyhjgOf.js",
    "/assets/helpDrawer-DRfUAz97.js",
    "/assets/duelResult-BL7DV0MZ.js",
  ])("leaves the deferred chunk %s out of the install precache", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(false);
  });

  it.each([
    "/assets/futureFeature-Abcd1234.js",
    "/assets/unknown-Abcd1234.css",
    "/og-image.png",
  ])("does not precache an unrecognised build artifact %s", (urlPath) => {
    expect(isPrecacheShellUrl(urlPath)).toBe(false);
  });
});
