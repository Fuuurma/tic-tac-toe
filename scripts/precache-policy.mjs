const STATIC_SHELL_URLS = new Set([
  "/",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/manifest.webmanifest",
  "/theme-init.js",
]);

const BOOT_CHUNK_PREFIXES = [
  "index-",
  "react-vendor-",
  "language-",
  "rolldown-runtime-",
  "icons-",
  "thinking-orbs-",
];

const LATIN_FONT_SUBSET = /-(?:latin|latin-ext)-wght-[^-]+-[^/]+\.woff2$/;

export function isPrecacheShellUrl(urlPath) {
  if (STATIC_SHELL_URLS.has(urlPath)) return true;
  if (!urlPath.startsWith("/assets/")) return false;

  const fileName = urlPath.slice("/assets/".length);
  if (fileName.length === 0 || fileName.includes("/")) return false;
  if (fileName.endsWith(".woff2")) return LATIN_FONT_SUBSET.test(fileName);
  if (!/\.(?:js|css)$/.test(fileName)) return false;

  return BOOT_CHUNK_PREFIXES.some((prefix) => fileName.startsWith(prefix));
}
