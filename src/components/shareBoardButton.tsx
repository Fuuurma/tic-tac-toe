import { useRef, useState } from "react";
import { Download, Share2 } from "lucide-react";
import type { GameState } from "@/game/logic";
import { encodePuzzle } from "@/game/puzzleCode";
import { t, useStrings } from "@/i18n/language";
import { shareCardBlob } from "@/lib/shareCard";
import { cn } from "@/lib/utils";

const FILE_NAME = "tic-tac-toe-board.png";

interface ShareBoardButtonProps {
  state: GameState | null | undefined;
  headline: string;
  url: string;
}

const isAbort = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "name" in error &&
  (error as { name?: unknown }).name === "AbortError";

const downloadCard = (blob: Blob): void => {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = FILE_NAME;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
};

export function ShareBoardButton({ state, headline, url }: ShareBoardButtonProps) {
  useStrings();
  const [failed, setFailed] = useState(false);
  const busyRef = useRef(false);
  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  const code = state ? encodePuzzle(state) : null;

  if (!state || code === null) return null;

  const handleClick = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setFailed(false);
    try {
      const blob = await shareCardBlob(state, {
        headline,
        url,
        appName: t("share.title"),
      });
      if (canShare) {
        try {
          await navigator.share({
            files: [new File([blob], FILE_NAME, { type: "image/png" })],
            title: t("share.title"),
            text: headline,
            url,
          });
          return;
        } catch (error) {
          if (isAbort(error)) return;
        }
      }
      downloadCard(blob);
    } catch {
      setFailed(true);
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <div className="mt-1.5 flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none sm:min-h-0"
      >
        {canShare ? (
          <Share2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
        ) : (
          <Download className="size-3.5 text-muted-foreground" aria-hidden="true" />
        )}
        {canShare ? t("share.button") : t("share.download")}
      </button>
      <span
        role="status"
        aria-live="polite"
        className={cn("text-xs", failed ? "text-destructive" : "sr-only")}
      >
        {failed ? t("share.failed") : ""}
      </span>
    </div>
  );
}
