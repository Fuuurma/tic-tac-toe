import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { localIsoDate, type GameVariant } from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { formatTranscript } from "@/game/notation";
import { encodeReplayCode } from "@/lib/replayCode";
import { buildReplayUrl } from "@/lib/replayLink";
import { t, useStrings } from "@/i18n/language";
import { cn } from "@/lib/utils";
import { copyLink } from "../challengeShareButton";
import { Button } from "../ui/button";

interface ReplayShareActionsProps {
  variant: GameVariant;
  moves: readonly Move[];
  gameState: GameState;
}

type CopyKind = "link" | "transcript";

export function ReplayShareActions({ variant, moves, gameState }: ReplayShareActionsProps) {
  useStrings();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [copiedKind, setCopiedKind] = useState<CopyKind | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const busyRef = useRef(false);

  const runCopy = async (kind: CopyKind) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const text =
      kind === "link"
        ? buildReplayUrl(
            `${window.location.origin}${window.location.pathname}`,
            encodeReplayCode({ variant, moves: [...moves] }),
          )
        : formatTranscript(
            {
              playerX: gameState.players.X.username,
              playerO: gameState.players.O.username,
              result: gameState.winner === null ? "Draw" : `${gameState.winner} wins`,
              date: localIsoDate(),
            },
            moves,
            variant,
          );
    try {
      if (await copyLink(text)) {
        setFallbackText(null);
        setCopiedKind(kind);
        setStatus("copied");
      } else {
        setFallbackText(text);
        setCopiedKind(kind);
        setStatus("failed");
      }
    } finally {
      busyRef.current = false;
    }
  };

  const feedback =
    status === "copied"
      ? t("replay.copied")
      : status === "failed"
        ? t("replay.copyFailed")
        : "";

  return (
    <div className="mt-2 flex flex-col items-center gap-1.5">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => void runCopy("link")}
        >
          {status === "copied" && copiedKind === "link" ? (
            <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
          ) : (
            <Copy className="size-3.5" aria-hidden="true" />
          )}
          {t("replay.copyLink")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11 px-3 text-muted-foreground"
          onClick={() => void runCopy("transcript")}
        >
          {status === "copied" && copiedKind === "transcript" ? (
            <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
          ) : (
            <Copy className="size-3.5" aria-hidden="true" />
          )}
          {t("replay.copyTranscript")}
        </Button>
      </div>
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
      {status === "failed" && fallbackText && (
        <textarea
          readOnly
          value={fallbackText}
          aria-label={t("replay.copyFallbackLabel")}
          onFocus={(event) => event.currentTarget.select()}
          rows={copiedKind === "transcript" ? 4 : 2}
          className="min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 font-mono text-field text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
        />
      )}
    </div>
  );
}
