export declare function isPrecacheShellUrl(
  urlPath: string,
  requiredAssetUrls?: ReadonlySet<string>,
): boolean;
export declare function bootAssetUrlsFromHtml(html: string): Set<string>;
export declare function staticChunkClosureUrls(
  entryFileName: string,
  chunkSources: ReadonlyMap<string, string>,
): Set<string>;
export declare function requiredShellAssetUrls(
  html: string,
  chunkSources: ReadonlyMap<string, string>,
): Set<string>;
