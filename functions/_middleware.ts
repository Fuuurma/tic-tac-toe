import {
  rewriteSharePreviewHtml,
  sharePreviewFor,
} from "../src/lib/sharePreview";

interface OgPreviewContext {
  request: Request;
  next: () => Promise<Response>;
}

export const onRequest = async (
  context: OgPreviewContext,
): Promise<Response> => {
  let url: URL;
  try {
    url = new URL(context.request.url);
  } catch {
    return context.next();
  }
  const preview = sharePreviewFor(url);
  if (preview === null) return context.next();
  const response = await context.next();
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return response;
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("cache-control", "public, max-age=3600");
  return new Response(rewriteSharePreviewHtml(html, preview), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
