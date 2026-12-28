import { useRef, useState } from "react";
import { Check, Link2 } from "lucide-react";
import type { GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { t, useStrings } from "@/i18n/language";
import { challengeShareUrl } from "@/lib/challengeLink";
import { cn } from "@/lib/utils";

const copyViaTextarea = (link: string): boolean => {
  try {
    const textarea = document.createElement("textarea");
    textarea.value = link;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    const previous = document.activeElement;
    document.body.appendChild(textarea);
    try {
      textarea.focus();
      textarea.select();
      return document.execCommand("copy");
    } finally {
      textarea.remove();
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    }
  } catch {
    return false;
  }
};

export const copyLink = async (link: string): Promise<boolean> => {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(link);
      return true;
    }
  } catch {
    return copyViaTextarea(link);
  }
  return copyViaTextarea(link);
};

export function ChallengeShareButton({
  state,
  gameState,
  beat,
  label,
}: {
  state?: GameState | null;
  gameState?: GameState | null;
  beat?: number;
  label?: string;
}) {
  useStrings();
  const resolved = state ?? gameState ?? null;
  const code = resolved ? encodePuzzle(resolved) : null;
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [fallbackLink, setFallbackLink] = useState<string | null>(null);
  const busyRef = useRef(false);

  const signature = `${code ?? ""}:${beat ?? ""}`;
  const [previousSignature, setPreviousSignature] = useState(signature);
  if (signature !== previousSignature) {
    setPreviousSignature(signature);
    setStatus("idle");
    setFallbackLink(null);
  }

  if (!code) return null;

  const handleClick = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    const link = challengeShareUrl(code, window.location.origin, beat);
    try {
      if (await copyLink(link)) {
        setFallbackLink(null);
        setStatus("copied");
      } else {
        setFallbackLink(link);
        setStatus("failed");
      }
    } finally {
      busyRef.current = false;
    }
  };

  const feedback =
    status === "copied"
      ? t("challengeShare.copied")
      : status === "failed"
        ? t("challengeShare.failed")
        : "";

  return (
    <div className="mt-1.5 flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none sm:min-h-0"
      >
        {status === "copied" ? (
          <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
        ) : (
          <Link2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
        )}
        {label ?? t("challengeShare.action")}
      </button>
      <span
        role="status"
        aria-live="polite"
        className={cn(
          "text-sm",
          status === "idle" && "sr-only",
          status === "failed" && "text-destructive",
          status === "copied" && "text-muted-foreground",
        )}
      >
        {feedback}
      </span>
      {status === "failed" && fallbackLink && (
        <input
          type="text"
          readOnly
          value={fallbackLink}
          aria-label={t("challengeShare.linkLabel")}
          onFocus={(event) => event.currentTarget.select()}
          className="min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 font-mono text-field text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none sm:min-h-0"
        />
      )}
    </div>
  );
}
