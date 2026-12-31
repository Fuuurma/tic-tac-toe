import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Clapperboard, Copy, Loader2, Share2 } from "lucide-react";
import { PlayerSymbol, type GameVariant } from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { encodeReplayCode } from "@/lib/replayCode";
import { nativeShare, nativeShareSupported } from "@/lib/nativeShare";
import { buildReplayUrl, projectReplayStates } from "@/lib/replayLink";
import { roundTranscript } from "@/lib/replayTranscript";
import { t, useStrings } from "@/i18n/language";
import { cn } from "@/lib/utils";
import { copyLink } from "../challengeShareButton";
import { Button } from "../ui/button";

const BackgroundPattern = lazy(() =>
  import("../backgroundPattern").then((m) => ({ default: m.BackgroundPattern })),
);
const ReplayTheater = lazy(() =>
  import("./replayTheater").then((m) => ({ default: m.ReplayTheater })),
);

interface ReplayShareActionsProps {
  variant: GameVariant;
  moves: readonly Move[];
  gameState: GameState;
  transcriptDate?: string;
  hideWatchReplay?: boolean;
}

type CopyKind = "link" | "transcript";

export function ReplayShareActions({ variant, moves, gameState, transcriptDate, hideWatchReplay }: ReplayShareActionsProps) {
  useStrings();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [copiedKind, setCopiedKind] = useState<CopyKind | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [theaterStates, setTheaterStates] = useState<GameState[] | null>(null);
  const theaterOpen = theaterStates !== null;
  const watchButtonRef = useRef<HTMLButtonElement>(null);
  const theaterOverlayRef = useRef<HTMLDivElement>(null);

  const openTheater = () => {
    const states = projectReplayStates(variant, moves);
    const final = states?.[states.length - 1];
    if (states === null || final === undefined) return;
    for (const state of states) {
      state.players = {
        [PlayerSymbol.X]: { ...gameState.players[PlayerSymbol.X] },
        [PlayerSymbol.O]: { ...gameState.players[PlayerSymbol.O] },
      };
    }
    final.winner = gameState.winner;
    final.gameStatus = gameState.gameStatus;
    if (gameState.forfeited !== undefined) final.forfeited = gameState.forfeited;
    setTheaterStates(states);
  };

  useEffect(() => {
    if (!theaterOpen) return;
    const overlay = theaterOverlayRef.current;
    const watchButton = watchButtonRef.current;
    overlay?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTheaterStates(null);
        return;
      }
      if (event.key !== "Tab" || overlay === null) return;
      const focusable = overlay.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const outside = active === null || !overlay.contains(active);
      const wrapBack = event.shiftKey
        ? active === first || active === overlay || outside
        : active === last || outside;
      if (!wrapBack) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      watchButton?.focus();
    };
  }, [theaterOpen]);

  const replayUrl = () =>
    buildReplayUrl(
      `${window.location.origin}${window.location.pathname}`,
      encodeReplayCode({ variant, moves: [...moves] }),
    );

  const canShare = nativeShareSupported();

  const runShareOrCopyLink = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    const url = replayUrl();
    try {
      if (canShare) {
        const result = await nativeShare({ url, title: t("share.title") });
        if (result === "shared") return;
      }
      if (await copyLink(url)) {
        setFallbackText(null);
        setCopiedKind("link");
        setStatus("copied");
      } else {
        setFallbackText(url);
        setCopiedKind("link");
        setStatus("failed");
      }
    } finally {
      busyRef.current = false;
    }
  };

  const runCopy = async (kind: CopyKind) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const text =
      kind === "link"
        ? replayUrl()
        : roundTranscript(gameState, moves, transcriptDate);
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
    <>
      <div className="mt-2 flex flex-col items-center gap-1.5">
        <div className="flex flex-wrap items-center justify-center gap-2">
          {!hideWatchReplay && (
            <Button
              ref={watchButtonRef}
              type="button"
              variant="glass"
              size="sm"
              className="min-h-11 px-3"
              onClick={openTheater}
            >
              <Clapperboard className="size-3.5" aria-hidden="true" />
              {t("replay.watch")}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11 px-3 text-muted-foreground"
            onClick={() => void runShareOrCopyLink()}
          >
            {canShare ? (
              <Share2 className="size-3.5" aria-hidden="true" />
            ) : status === "copied" && copiedKind === "link" ? (
              <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {canShare ? t("replay.shareLink") : t("replay.copyLink")}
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
      {!hideWatchReplay && theaterOpen &&
        createPortal(
          <div
            ref={theaterOverlayRef}
            role="dialog"
            aria-modal="true"
            aria-label={t("replay.title")}
            tabIndex={-1}
            className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-[image:var(--gradient-light)] outline-none dark:bg-[image:var(--gradient-dark)]"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-[1] dark:bg-[image:var(--bg-mask-dark)] dark:max-sm:bg-[image:var(--bg-mask-dark-phone)]"
            />
            <div className="relative z-10 flex min-h-full w-full flex-col">
              <div className="m-auto w-full max-w-md px-2 pt-[max(0.75rem,var(--inset-top))] pb-[max(1.25rem,var(--inset-bottom))]">
                <Suspense
                  fallback={
                    <div
                      role="status"
                      className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"
                    >
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      {t("app.loading")}
                    </div>
                  }
                >
                  <BackgroundPattern />
                  <ReplayTheater
                    variant={variant}
                    states={theaterStates}
                    exitLabel="replay.backToGame"
                    onExit={() => setTheaterStates(null)}
                  />
                </Suspense>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
