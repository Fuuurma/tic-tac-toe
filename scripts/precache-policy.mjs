const STATIC_SHELL_URLS = new Set([
  "/",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/manifest.webmanifest",
  "/theme-init.js",
]);

const LATIN_FONT_SUBSET = /-(?:latin|latin-ext)-wght-[^-]+-[^/]+\.woff2$/;

const ELEMENT_RE = /<(script|link)\b[^>]*>/gi;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g;
const FROM_EDGE_RE = /\bfrom\s*["'](\.[^"']+)["']/g;
const IMPORT_EDGE_RE = /\bimport\s*["'](\.[^"']+)["']/g;
const LOBBY_ENTRY_RE = /^lobbyForm-.*\.js$/;

export function isPrecacheShellUrl(urlPath, requiredAssetUrls = new Set()) {
  if (STATIC_SHELL_URLS.has(urlPath)) return true;
  if (!urlPath.startsWith("/assets/")) return false;

  const fileName = urlPath.slice("/assets/".length);
  if (fileName.length === 0 || fileName.includes("/")) return false;
  if (fileName.endsWith(".woff2")) return LATIN_FONT_SUBSET.test(fileName);
  if (!/\.(?:js|css)$/.test(fileName)) return false;

  return requiredAssetUrls.has(urlPath);
}

function tagAttributes(tag) {
  const attrs = new Map();
  for (const match of tag.matchAll(ATTR_RE)) {
    const raw = match[2];
    const first = raw[0];
    attrs.set(
      match[1].toLowerCase(),
      first === '"' || first === "'" ? raw.slice(1, -1) : raw,
    );
  }
  return attrs;
}

function assetPathFromRef(ref) {
  const value = ref.trim();
  if (value === "" || value.startsWith("#")) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.startsWith("//")) {
    return null;
  }
  const path = value.split("?")[0].split("#")[0];
  if (path.includes("..")) return null;
  const relative = path.replace(/^(\.\/)+/, "");
  const absolute = relative.startsWith("/") ? relative : `/${relative}`;
  return absolute.startsWith("/assets/") ? absolute : null;
}

export function bootAssetUrlsFromHtml(html) {
  const urls = new Set();
  for (const match of html.matchAll(ELEMENT_RE)) {
    const attrs = tagAttributes(match[0]);
    let ref;
    if (match[1].toLowerCase() === "script") {
      if (attrs.get("type")?.toLowerCase() === "module") {
        ref = attrs.get("src");
      }
    } else {
      const rel = (attrs.get("rel") ?? "").toLowerCase().split(/\s+/);
      if (rel.includes("modulepreload") || rel.includes("stylesheet")) {
        ref = attrs.get("href");
      }
    }
    const url = ref === undefined ? null : assetPathFromRef(ref);
    if (url !== null) urls.add(url);
  }
  return urls;
}

function staticImportSpecifiers(source) {
  const specifiers = [];
  for (const match of source.matchAll(FROM_EDGE_RE)) {
    specifiers.push(match[1]);
  }
  for (const match of source.matchAll(IMPORT_EDGE_RE)) {
    specifiers.push(match[1]);
  }
  return specifiers;
}

function resolveChunkSpecifier(importer, specifier) {
  const segments = importer.split("/").slice(0, -1);
  for (const segment of specifier.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join("/");
}

export function staticChunkClosureUrls(entryFileName, chunkSources) {
  const urls = new Set();
  const visited = new Set();
  const pending = [entryFileName];
  while (pending.length > 0) {
    const name = pending.pop();
    if (visited.has(name)) continue;
    visited.add(name);
    urls.add(`/assets/${name}`);
    const source = chunkSources.get(name);
    if (source === undefined) continue;
    for (const specifier of staticImportSpecifiers(source)) {
      const target = resolveChunkSpecifier(name, specifier);
      if (!visited.has(target)) pending.push(target);
    }
  }
  return urls;
}

export function requiredShellAssetUrls(html, chunkSources) {
  const urls = bootAssetUrlsFromHtml(html);
  for (const name of chunkSources.keys()) {
    const fileName = name.split("/").pop();
    if (fileName !== undefined && LOBBY_ENTRY_RE.test(fileName)) {
      for (const url of staticChunkClosureUrls(name, chunkSources)) {
        urls.add(url);
      }
    }
  }
  return urls;
}
