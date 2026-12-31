export type NativeShareResult = "shared" | "dismissed" | "unsupported" | "failed";

export interface NativeShareData {
  url: string;
  title?: string;
  text?: string;
}

const isShareDismissal = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "name" in error &&
  error.name === "AbortError";

export function nativeShareSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

export async function nativeShare(data: NativeShareData): Promise<NativeShareResult> {
  if (!nativeShareSupported()) return "unsupported";
  try {
    await navigator.share(data);
    return "shared";
  } catch (error) {
    return isShareDismissal(error) ? "dismissed" : "failed";
  }
}
