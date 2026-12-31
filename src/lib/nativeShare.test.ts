import { afterEach, describe, expect, it, vi } from "vitest";
import { nativeShare, nativeShareSupported } from "./nativeShare";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("nativeShareSupported", () => {
  it("is false without a navigator global", () => {
    vi.stubGlobal("navigator", undefined);
    expect(nativeShareSupported()).toBe(false);
  });

  it("is false when navigator.share is missing or not a function", () => {
    vi.stubGlobal("navigator", {});
    expect(nativeShareSupported()).toBe(false);
    vi.stubGlobal("navigator", { share: "yes" });
    expect(nativeShareSupported()).toBe(false);
  });

  it("is true when navigator.share is a function", () => {
    vi.stubGlobal("navigator", { share: vi.fn() });
    expect(nativeShareSupported()).toBe(true);
  });
});

describe("nativeShare", () => {
  const data = { url: "https://example.test/?room=abc", title: "T", text: "X" };

  it("returns unsupported without calling anything when share is unavailable", async () => {
    vi.stubGlobal("navigator", {});
    await expect(nativeShare(data)).resolves.toBe("unsupported");
    vi.stubGlobal("navigator", undefined);
    await expect(nativeShare(data)).resolves.toBe("unsupported");
  });

  it("passes title, text and url through and returns shared on resolve", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { share });
    await expect(nativeShare(data)).resolves.toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith(data);
  });

  it("returns dismissed when the sheet is aborted", async () => {
    const abort = Object.assign(new Error("cancelled"), { name: "AbortError" });
    vi.stubGlobal("navigator", { share: vi.fn().mockRejectedValue(abort) });
    await expect(nativeShare(data)).resolves.toBe("dismissed");
  });

  it("returns dismissed for any rejection named AbortError", async () => {
    vi.stubGlobal("navigator", {
      share: vi.fn().mockRejectedValue({ name: "AbortError" }),
    });
    await expect(nativeShare(data)).resolves.toBe("dismissed");
  });

  it("returns failed for other rejections and non-error throws", async () => {
    vi.stubGlobal("navigator", {
      share: vi.fn().mockRejectedValue(new Error("denied")),
    });
    await expect(nativeShare(data)).resolves.toBe("failed");
    vi.stubGlobal("navigator", { share: vi.fn().mockRejectedValue("nope") });
    await expect(nativeShare(data)).resolves.toBe("failed");
    vi.stubGlobal("navigator", { share: vi.fn().mockRejectedValue({ name: "NotAllowedError" }) });
    await expect(nativeShare(data)).resolves.toBe("failed");
  });
});
