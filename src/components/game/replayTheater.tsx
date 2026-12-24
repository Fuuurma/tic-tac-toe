import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Link2,
  Pause,
  Play as PlayIcon,
  SkipBack,
  SkipForward,
  Trash2,
} from "lucide-react";
import {
  COPY_FLASH_MS,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "@/game/constants";
import {
  applyMove,
  freshGameState,
  variantRules,
  type GameState,
  type Move,
} from "@/game/logic";
import {
  cellToCoord,
  formatMove,
  formatTranscript,
} from "@/game/notation";
import {
  deleteMatch,
  encodeReplayCode,
  filterMatches,
  loadMatchHistory,
  type ArchivedMatch,
} from "@/lib/matchHistory";
import { pickerTileClass } from "@/lib/pickerClasses";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type VariantFilter = "ALL" | GameVariant;

const VARIANT_FILTERS: readonly { value: VariantFilter; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: GameVariants.VANISH, label: "Vanish" },
  { value: GameVariants.MOVE, label: "Move" },
  { value: GameVariants.SLIDE, label: "Slide" },
];

const VARIANT_LABEL: Record<GameVariant, string> = {
  [GameVariants.VANISH]: "Vanish",
  [GameVariants.MOVE]: "Move",
  [GameVariants.SLIDE]: "Slide",
};

const AUTOPLAY_INTERVAL_MS = 700;

interface ReplayPly {
  state: GameState;
  token: string | null;
  evictedCell: number | null;
}

const replaySeedState = (variant: GameVariant): GameState => ({
  ...freshGameState(),
  gameStatus: GameStatus.ACTIVE,
  variant,
  turnDurationMs: null,
});

const evictedCellOf = (
  before: GameState,
  after: GameState,
  move: Move,
  variant: GameVariant,
): number | null => {
  if (move.from !== null) return null;
  if (!variantRules(variant).evictsOldest) return null;
  for (let cell = 0; cell < after.board.length; cell += 1) {
    if (before.board[cell] !== null && after.board[cell] === null) return cell;
  }
  return null;
};

const buildPlies = (match: ArchivedMatch): ReplayPly[] => {
  let state = replaySeedState(match.variant);
  let applied = true;
  const plies: ReplayPly[] = [{ state, token: null, evictedCell: null }];
  for (const move of match.moves) {
    const next = applied ? applyMove(state, move, 0) : null;
    if (next === null) {
      applied = false;
      plies.push({ state, token: formatMove(move), evictedCell: null });
      continue;
    }
    const evictedCell = evictedCellOf(state, next, move, match.variant);
    plies.push({
      state: next,
      token: formatMove(move, evictedCell),
      evictedCell,
    });
    state = next;
  }
  return plies;
};

const archiveResult = (match: ArchivedMatch): string => {
  if (match.forfeited) return "Forfeit";
  if (match.winner !== null) return `${match.winner} wins`;
  return "Draw";
};

const transcriptFor = (match: ArchivedMatch): string =>
  formatTranscript(
    {
      playerX: match.players.X || "Player X",
      playerO: match.players.O || "Player O",
      result: match.forfeited
        ? "Forfeit"
        : match.winner !== null
          ? `${match.winner} wins`
          : undefined,
      date: match.playedAt.slice(0, 10),
    },
    match.moves,
    match.variant,
  );

const replayLinkFor = (match: ArchivedMatch): string => {
  const code = encodeReplayCode(match);
  if (typeof window === "undefined") return `?replay=${code}`;
  return `${window.location.origin}${window.location.pathname}?replay=${code}`;
};

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const copyViaTextarea = (text: string): boolean => {
  const previousFocus = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  try {
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previousFocus instanceof HTMLElement) {
      previousFocus.focus({ preventScroll: true });
    }
  }
};

const copyText = async (text: string): Promise<boolean> => {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    return copyViaTextarea(text);
  }
  return copyViaTextarea(text);
};

export function ReplayTheater({
  initialMatches,
  initialMatchId,
}: {
  initialMatches?: readonly ArchivedMatch[];
  initialMatchId?: string;
} = {}) {
  const [matches, setMatches] = useState<ArchivedMatch[]>(() =>
    initialMatches !== undefined
      ? [...initialMatches]
      : loadMatchHistory(),
  );
  const [variantFilter, setVariantFilter] = useState<VariantFilter>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(
    initialMatchId ?? null,
  );
  const [plyIndex, setPlyIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState<{
    label: string;
    text: string;
  } | null>(null);
  const feedbackTimer = useRef<number | null>(null);
  const copyRequest = useRef(0);
  const theaterRef = useRef<HTMLElement>(null);
  const plyRef = useRef(0);
  const reducedMotion = prefersReducedMotion();

  const visibleMatches = useMemo(
    () =>
      variantFilter === "ALL"
        ? matches
        : filterMatches(matches, { variant: variantFilter }),
    [matches, variantFilter],
  );

  const activeMatch = useMemo(
    () =>
      visibleMatches.find((match) => match.id === selectedId) ??
      visibleMatches[0] ??
      null,
    [visibleMatches, selectedId],
  );

  const plies = useMemo(
    () => (activeMatch ? buildPlies(activeMatch) : []),
    [activeMatch],
  );
  const lastPly = Math.max(0, plies.length - 1);
  const ply = Math.min(plyIndex, lastPly);
  const current = plies[ply] ?? null;
  const transcript = useMemo(
    () => (activeMatch ? transcriptFor(activeMatch) : ""),
    [activeMatch],
  );
  const replayLink = useMemo(
    () => (activeMatch ? replayLinkFor(activeMatch) : ""),
    [activeMatch],
  );

  useEffect(() => {
    if (!playing || reducedMotion) return;
    const id = window.setInterval(() => {
      const currentPly = plyRef.current;
      if (currentPly >= lastPly) {
        setPlaying(false);
        return;
      }
      const next = currentPly + 1;
      plyRef.current = next;
      setPlyIndex(next);
      if (next >= lastPly) setPlaying(false);
    }, AUTOPLAY_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [playing, reducedMotion, lastPly]);

  useEffect(
    () => () => {
      copyRequest.current += 1;
      if (feedbackTimer.current !== null) {
        window.clearTimeout(feedbackTimer.current);
      }
    },
    [],
  );

  const clearFeedbackTimer = () => {
    if (feedbackTimer.current !== null) {
      window.clearTimeout(feedbackTimer.current);
      feedbackTimer.current = null;
    }
  };

  const showFeedback = (message: string, sticky = false) => {
    clearFeedbackTimer();
    setFeedback(message);
    if (sticky) return;
    feedbackTimer.current = window.setTimeout(() => {
      feedbackTimer.current = null;
      setFeedback(null);
    }, COPY_FLASH_MS);
  };

  const moveToPly = (next: number) => {
    const clamped = Math.max(0, Math.min(lastPly, next));
    plyRef.current = clamped;
    setPlyIndex(clamped);
    setPlaying(false);
  };

  const stepFromControl = (next: number) => {
    moveToPly(next);
    if (next <= 0 || next >= lastPly) {
      theaterRef.current?.focus({ preventScroll: true });
    }
  };

  const resetPlayback = () => {
    copyRequest.current += 1;
    plyRef.current = 0;
    setPlyIndex(0);
    setPlaying(false);
    setFallbackText(null);
  };

  const selectMatch = (id: string) => {
    if (id === activeMatch?.id) return;
    setSelectedId(id);
    resetPlayback();
    clearFeedbackTimer();
    setFeedback(null);
  };

  const changeVariantFilter = (next: VariantFilter) => {
    if (next === variantFilter) return;
    const nextVisible =
      next === "ALL" ? matches : filterMatches(matches, { variant: next });
    const keepId =
      activeMatch && nextVisible.some((match) => match.id === activeMatch.id)
        ? activeMatch.id
        : (nextVisible[0]?.id ?? null);
    setVariantFilter(next);
    setSelectedId(keepId);
    resetPlayback();
    clearFeedbackTimer();
    setFeedback(null);
  };

  const togglePlay = () => {
    if (!activeMatch || reducedMotion || lastPly === 0) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (ply >= lastPly) {
      plyRef.current = 0;
      setPlyIndex(0);
    }
    setPlaying(true);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    if (!activeMatch) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveToPly(ply - 1);
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      moveToPly(ply + 1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      moveToPly(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      moveToPly(lastPly);
      return;
    }
    if (
      event.key === " " ||
      event.key === "Spacebar" ||
      event.key === "Space" ||
      event.code === "Space"
    ) {
      event.preventDefault();
      togglePlay();
    }
  };

  const handleCopy = async (kind: "transcript" | "link") => {
    if (!activeMatch) return;
    const text = kind === "transcript" ? transcript : replayLink;
    setFallbackText(null);
    copyRequest.current += 1;
    const request = copyRequest.current;
    const copied = await copyText(text);
    if (request !== copyRequest.current) return;
    if (copied) {
      showFeedback(
        kind === "transcript" ? "Transcript copied." : "Replay link copied.",
      );
      return;
    }
    setFallbackText({
      label: kind === "transcript" ? "Transcript text" : "Replay link",
      text,
    });
    showFeedback("Couldn't copy. Select the text below.", true);
  };

  const handleDelete = () => {
    if (!activeMatch) return;
    const deletedId = activeMatch.id;
    const remaining = matches.filter((match) => match.id !== deletedId);
    deleteMatch(deletedId);
    setMatches(remaining);
    const nextVisible =
      variantFilter === "ALL"
        ? remaining
        : filterMatches(remaining, { variant: variantFilter });
    setSelectedId(nextVisible[0]?.id ?? null);
    resetPlayback();
    showFeedback("Match deleted.");
    if (nextVisible.length === 0) {
      theaterRef.current?.focus({ preventScroll: true });
    }
  };

  return (
    <section
      ref={theaterRef}
      aria-label="Replay theater"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="glass mx-auto flex w-full max-w-4xl flex-col gap-4 rounded-2xl p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">Replay Theater</h2>
      </header>

      {matches.length > 0 && (
        <div
          role="group"
          aria-label="Filter by variant"
          className="flex flex-wrap gap-2"
        >
          {VARIANT_FILTERS.map(({ value, label }) => {
            const selected = variantFilter === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                onClick={() => changeVariantFilter(value)}
                className={cn(
                  "min-h-11 rounded-lg border px-3 text-sm font-semibold",
                  pickerTileClass(selected),
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {activeMatch === null || current === null ? (
        <p className="rounded-xl border border-border/60 bg-background/40 p-4 text-sm text-muted-foreground">
          {variantFilter === "ALL" || matches.length === 0
            ? "No saved matches yet. Finished games will appear here for replay."
            : `No ${VARIANT_LABEL[variantFilter]} matches saved.`}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-muted-foreground">
              Saved matches
            </h3>
            <ul
              aria-label="Saved matches"
              className="flex max-h-72 flex-col gap-1.5 overflow-y-auto pr-1"
            >
              {visibleMatches.map((match) => {
                const selected = match.id === activeMatch.id;
                return (
                  <li key={match.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => selectMatch(match.id)}
                      className={cn(
                        "w-full rounded-xl border px-3 py-2 text-left text-sm",
                        pickerTileClass(selected),
                      )}
                    >
                      <span className="flex items-center justify-between gap-2 font-semibold">
                        <span>{VARIANT_LABEL[match.variant]}</span>
                        <span className="text-xs font-normal text-muted-foreground">
                          {archiveResult(match)}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {match.players.X || "Player X"} (X) vs{" "}
                        {match.players.O || "Player O"} (O) ·{" "}
                        {match.playedAt.slice(0, 10)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">
                {VARIANT_LABEL[activeMatch.variant]} ·{" "}
                {activeMatch.players.X || "Player X"} (X) vs{" "}
                {activeMatch.players.O || "Player O"} (O)
              </h3>
              <span className="text-xs text-muted-foreground">
                {archiveResult(activeMatch)}
              </span>
            </div>

            <div
              role="grid"
              aria-label="Replay board"
              className="glass-well mx-auto grid w-full max-w-[min(100%,22rem)] grid-rows-3 gap-2 rounded-2xl p-3"
            >
              {[0, 1, 2].map((row) => (
                <div key={row} role="row" className="grid grid-cols-3 gap-2">
                  {[0, 1, 2].map((col) => {
                    const index = row * 3 + col;
                    const value = current.state.board[index];
                    const coord = cellToCoord(index);
                    const isWinning =
                      current.state.winningCombination?.includes(index) ?? false;
                    const isLastMove = current.state.lastMoveIndex === index;
                    const isNextToVanish =
                      value !== null &&
                      current.state.winningCombination === null &&
                      current.state.nextToRemove[value] === index;
                    const labelParts = [`${coord}: ${value ?? "empty"}`];
                    if (isWinning) labelParts.push("winning line");
                    if (isLastMove) labelParts.push("last move");
                    if (isNextToVanish) labelParts.push("next to vanish");
                    return (
                      <div
                        key={index}
                        role="gridcell"
                        aria-label={labelParts.join(", ")}
                        data-cell={index}
                        data-mark={value ?? ""}
                        data-winning-line={isWinning ? "true" : undefined}
                        data-last-move={isLastMove ? "true" : undefined}
                        data-next-to-remove={isNextToVanish ? "true" : undefined}
                        className={cn(
                          "glass-cell relative flex aspect-square items-center justify-center rounded-xl text-3xl font-bold transition-colors sm:text-4xl",
                          isLastMove &&
                            "outline outline-2 outline-offset-2 outline-primary",
                          current.state.winningCombination !== null &&
                            !isWinning &&
                            "opacity-60",
                        )}
                      >
                        {isWinning && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 rounded-xl border-2 border-emerald-500 bg-emerald-500/15 ring-2 ring-emerald-500/50"
                          />
                        )}
                        {isNextToVanish && !isWinning && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 rounded-xl border-2 border-dashed border-amber-500/80 bg-amber-500/10 ring-2 ring-amber-500/35"
                          />
                        )}
                        {value !== null && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "relative z-10",
                              value === PlayerSymbol.X
                                ? "text-mark-blue"
                                : "text-mark-red",
                            )}
                          >
                            {value}
                          </span>
                        )}
                        {isLastMove && (
                          <span
                            aria-hidden="true"
                            className="absolute right-1.5 top-1.5 z-10 size-2 rounded-full bg-primary"
                          />
                        )}
                        {isNextToVanish && (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-1 left-1/2 z-10 h-1 w-6 -translate-x-1/2 rounded-full bg-amber-500"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
              <span className="font-semibold">
                Ply {ply} of {lastPly}
              </span>
              {current.token !== null && (
                <span className="font-mono text-xs text-muted-foreground">
                  Last move {current.token}
                </span>
              )}
              {current.evictedCell !== null && (
                <span className="text-xs text-amber-600 dark:text-amber-400">
                  Evicted {cellToCoord(current.evictedCell)}
                </span>
              )}
            </div>

            <div
              role="group"
              aria-label="Replay controls"
              className="flex flex-wrap items-center justify-center gap-1.5"
            >
              <Button
                type="button"
                variant="glass"
                size="sm"
                aria-label="First"
                onClick={() => stepFromControl(0)}
                disabled={ply === 0}
              >
                <SkipBack className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">First</span>
              </Button>
              <Button
                type="button"
                variant="glass"
                size="sm"
                aria-label="Previous"
                onClick={() => stepFromControl(ply - 1)}
                disabled={ply === 0}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Previous</span>
              </Button>
              <Button
                type="button"
                variant="glass"
                size="sm"
                aria-label={playing ? "Pause" : "Play"}
                onClick={togglePlay}
                disabled={lastPly === 0 || reducedMotion}
              >
                {playing ? (
                  <Pause className="size-4" aria-hidden="true" />
                ) : (
                  <PlayIcon className="size-4" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{playing ? "Pause" : "Play"}</span>
              </Button>
              <Button
                type="button"
                variant="glass"
                size="sm"
                aria-label="Next"
                onClick={() => stepFromControl(ply + 1)}
                disabled={ply >= lastPly}
              >
                <ChevronRight className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Next</span>
              </Button>
              <Button
                type="button"
                variant="glass"
                size="sm"
                aria-label="Last"
                onClick={() => stepFromControl(lastPly)}
                disabled={ply >= lastPly}
              >
                <SkipForward className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Last</span>
              </Button>
            </div>

            <div
              role="group"
              aria-label="Move tape"
              className="flex flex-wrap items-center gap-1.5"
            >
              {plies.map((item, index) => {
                const active = index === ply;
                return (
                  <button
                    key={`${activeMatch.id}-${index}`}
                    type="button"
                    aria-label={
                      index === 0
                        ? "Ply 0: Start position"
                        : `Ply ${index}: ${item.token}`
                    }
                    aria-current={active ? "step" : undefined}
                    data-ply={index}
                    onClick={() => moveToPly(index)}
                    className={cn(
                      "min-h-11 rounded-lg border px-2.5 font-mono text-xs",
                      pickerTileClass(active),
                    )}
                  >
                    {index === 0 ? "Start" : item.token}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Copy transcript"
                onClick={() => void handleCopy("transcript")}
              >
                <Copy className="size-4" aria-hidden="true" />
                <span>Copy transcript</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Copy replay link"
                onClick={() => void handleCopy("link")}
              >
                <Link2 className="size-4" aria-hidden="true" />
                <span>Copy replay link</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Delete"
                onClick={handleDelete}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                <span>Delete</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      <p role="status" aria-live="polite" className="min-h-5 text-sm">
        {feedback ?? ""}
      </p>

      {fallbackText && (
        <textarea
          readOnly
          aria-label={fallbackText.label}
          value={fallbackText.text}
          onFocus={(event) => event.currentTarget.select()}
          className="min-h-24 w-full rounded-lg border border-border bg-background px-2 py-1.5 font-mono text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
      )}
    </section>
  );
}
