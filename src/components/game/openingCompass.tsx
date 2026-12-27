import { useMemo, useState } from "react";
import { GameVariants, type GameVariant } from "@/game/constants";
import {
  buildOpeningAtlas,
  evaluateReplies,
  symmetryOf,
  type OpeningOutcome,
  type OpeningSymmetry,
} from "@/game/openings";
import {
  summarizeVariantMastery,
  type OpeningMasteryStore,
} from "@/lib/openingMastery";
import { useSolverReady } from "@/hooks/useSolverReady";
import { pickerTileClass } from "@/lib/pickerClasses";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { cn } from "@/lib/utils";

export interface OpeningCompassLabels {
  title: string;
  variantGroup: string;
  openingsGroup: string;
  vanish: string;
  move: string;
  slide: string;
  win: string;
  draw: string;
  loss: string;
  edge: string;
  corner: string;
  center: string;
  plies: string;
  optimal: string;
  trap: string;
  repliesTitle: string;
  replyHint: string;
  played: string;
  won: string;
  masterySummary: string;
  selectedSummary: string;
  optimalReplies: string;
}

export interface OpeningCompassProps {
  initialVariant?: GameVariant;
  mastery?: OpeningMasteryStore;
  onSelectOpening?: (variant: GameVariant, cell: number) => void;
  labels?: Partial<OpeningCompassLabels>;
}

const DEFAULT_LABELS: OpeningCompassLabels = {
  title: "Opening compass",
  variantGroup: "Rules",
  openingsGroup: "Opening squares",
  vanish: "Vanish",
  move: "Move",
  slide: "Slide",
  win: "Win",
  draw: "Draw",
  loss: "Loss",
  edge: "Edge",
  corner: "Corner",
  center: "Center",
  plies: "{count} plies",
  optimal: "Optimal",
  trap: "Trap",
  repliesTitle: "O replies to {cell}",
  replyHint: "Select a square to see how O replies.",
  played: "Played {count}",
  won: "Won {count}",
  masterySummary: "Explored {explored} of {total} squares, won {won}",
  selectedSummary: "{cell} opening: {outcome}",
  optimalReplies: "{count} optimal for O",
};

const VARIANTS: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];

const ROW_WORDS: readonly string[] = ["top", "middle", "bottom"];
const COL_WORDS: readonly string[] = ["left", "center", "right"];

const OUTCOME_GLYPH: Record<OpeningOutcome, string> = {
  win: "▲",
  draw: "●",
  loss: "▼",
};

const OUTCOME_TONE: Record<OpeningOutcome, string> = {
  win: "text-emerald-600 dark:text-emerald-400",
  draw: "text-muted-foreground",
  loss: "text-destructive",
};

const fill = (
  template: string,
  vars: Record<string, string | number>,
): string =>
  Object.entries(vars).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, String(value)),
    template,
  );

const cellPosition = (cell: number): string =>
  `${ROW_WORDS[Math.floor(cell / 3)] ?? ""} ${COL_WORDS[cell % 3] ?? ""}`.trim();

export function OpeningCompass({
  initialVariant = GameVariants.VANISH,
  mastery,
  onSelectOpening,
  labels: labelOverrides,
}: OpeningCompassProps) {
  const labels: OpeningCompassLabels = { ...DEFAULT_LABELS, ...labelOverrides };
  const [variant, setVariant] = useState<GameVariant>(initialVariant);
  const [selectedCell, setSelectedCell] = useState<number | null>(null);

  const solverReady = useSolverReady(variant);
  const atlas = useMemo(
    () => buildOpeningAtlas(variant),
    [variant, solverReady],
  );
  const replies = useMemo(
    () =>
      selectedCell === null || !solverReady
        ? []
        : evaluateReplies(variant, selectedCell),
    [variant, selectedCell, solverReady],
  );
  const masterySummary = useMemo(
    () => (mastery ? summarizeVariantMastery(mastery, variant) : null),
    [mastery, variant],
  );

  const variantLabel = (value: GameVariant): string => {
    if (value === GameVariants.MOVE) return labels.move;
    if (value === GameVariants.SLIDE) return labels.slide;
    return labels.vanish;
  };

  const outcomeLabel = (outcome: OpeningOutcome): string => {
    if (outcome === "win") return labels.win;
    if (outcome === "loss") return labels.loss;
    return labels.draw;
  };

  const symmetryLabel = (symmetry: OpeningSymmetry): string => {
    if (symmetry === "edge") return labels.edge;
    if (symmetry === "corner") return labels.corner;
    return labels.center;
  };

  const selectVariant = (next: GameVariant) => {
    setVariant(next);
    setSelectedCell(null);
  };

  const selectCell = (cell: number) => {
    setSelectedCell(cell);
    onSelectOpening?.(variant, cell);
  };

  const selectedOpening =
    selectedCell === null
      ? null
      : (atlas.openings[selectedCell] ?? null);
  const optimalCount = replies.filter((reply) => reply.isOptimal).length;

  const announcement =
    selectedOpening === null
      ? labels.replyHint
      : `${fill(labels.selectedSummary, {
          cell: cellPosition(selectedOpening.cell),
          outcome: outcomeLabel(selectedOpening.outcome),
        })}${
          selectedOpening.plies !== null
            ? ` (${fill(labels.plies, { count: selectedOpening.plies })})`
            : ""
        }. ${fill(labels.optimalReplies, { count: optimalCount })}`;

  return (
    <section aria-label={labels.title} className="flex flex-col gap-4">
      <div>
        <h2 className="text-base font-semibold text-foreground">
          {labels.title}
        </h2>
        <div
          role="radiogroup"
          aria-label={labels.variantGroup}
          onKeyDown={handleRadioGroupKeyDown}
          className="mt-2 grid grid-cols-3 gap-2"
        >
          {VARIANTS.map((value) => {
            const active = variant === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-label={variantLabel(value)}
                aria-checked={active}
                data-state={active ? "active" : "inactive"}
                data-variant={value}
                tabIndex={active ? 0 : -1}
                onClick={() => selectVariant(value)}
                className={cn(
                  "flex min-h-11 items-center justify-center rounded-lg border px-2 py-2 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
                  pickerTileClass(active, "strong"),
                )}
              >
                {variantLabel(value)}
              </button>
            );
          })}
        </div>
        {masterySummary !== null && (
          <p
            data-testid="mastery-summary"
            className="mt-2 text-sm text-muted-foreground"
          >
            {fill(labels.masterySummary, {
              explored: masterySummary.exploredCount,
              total: masterySummary.totalCells,
              won: masterySummary.wonCount,
            })}
          </p>
        )}
      </div>

      <div
        role="group"
        aria-label={labels.openingsGroup}
        data-testid="opening-grid"
        className="grid grid-cols-3 gap-2"
      >
        {atlas.openings.map((opening) => {
          const record = mastery?.[variant]?.[opening.cell];
          const played = record?.played ?? 0;
          const wins = record?.wins ?? 0;
          const selected = selectedCell === opening.cell;
          const position = cellPosition(opening.cell);
          const pliesText =
            opening.plies !== null
              ? fill(labels.plies, { count: opening.plies })
              : null;
          const ariaLabel = [
            position,
            symmetryLabel(opening.symmetry),
            outcomeLabel(opening.outcome),
            pliesText,
            played > 0 ? fill(labels.played, { count: played }) : null,
            wins > 0 ? fill(labels.won, { count: wins }) : null,
          ]
            .filter((part) => part !== null)
            .join(", ");
          return (
            <button
              key={opening.cell}
              type="button"
              data-testid={`opening-cell-${opening.cell}`}
              data-cell={opening.cell}
              data-outcome={opening.outcome}
              aria-label={ariaLabel}
              aria-pressed={selected}
              onClick={() => selectCell(opening.cell)}
              className={cn(
                "relative flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-3 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
                selected
                  ? "border-primary bg-primary/10 shadow-sm"
                  : "border-border/70 bg-background/50 hover:border-primary/40 hover:bg-muted/60",
              )}
            >
              <span
                aria-hidden="true"
                className="text-xs leading-tight text-muted-foreground"
              >
                {position}
              </span>
              <span
                className={cn(
                  "flex items-baseline gap-1 text-base font-bold",
                  OUTCOME_TONE[opening.outcome],
                )}
              >
                <span aria-hidden="true" className="text-xs">
                  {OUTCOME_GLYPH[opening.outcome]}
                </span>
                <span>{outcomeLabel(opening.outcome)}</span>
              </span>
              <span className="flex items-center gap-1.5 text-xs leading-tight text-muted-foreground">
                <span>{symmetryLabel(opening.symmetry)}</span>
                {pliesText !== null && (
                  <span className="font-medium tabular-nums">{pliesText}</span>
                )}
              </span>
              {played > 0 && (
                <span
                  data-testid={`mastery-badge-${opening.cell}`}
                  className="mt-0.5 rounded-md bg-primary/15 px-1.5 py-px text-xs font-medium tabular-nums text-foreground"
                >
                  {fill(labels.played, { count: played })}
                  {wins > 0 ? ` · ${fill(labels.won, { count: wins })}` : ""}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {announcement}
      </p>

      {selectedOpening !== null && (
        <div data-testid="reply-panel">
          <h3 className="text-sm font-semibold text-foreground">
            {fill(labels.repliesTitle, {
              cell: cellPosition(selectedOpening.cell),
            })}
          </h3>
          <ol
            aria-label={fill(labels.repliesTitle, {
              cell: cellPosition(selectedOpening.cell),
            })}
            className="mt-2 flex flex-col gap-1.5"
          >
            {replies.map((reply) => {
              const trap = !reply.isOptimal && reply.outcome === "loss";
              const pliesText =
                reply.plies !== null
                  ? fill(labels.plies, { count: reply.plies })
                  : null;
              return (
                <li
                  key={reply.cell}
                  data-testid={`reply-${reply.cell}`}
                  data-optimal={reply.isOptimal}
                  data-outcome={reply.outcome}
                  data-trap={trap}
                  aria-label={[
                    cellPosition(reply.cell),
                    symmetryLabel(symmetryOf(reply.cell)),
                    outcomeLabel(reply.outcome),
                    pliesText,
                    reply.isOptimal ? labels.optimal : null,
                    trap ? labels.trap : null,
                  ]
                    .filter((part) => part !== null)
                    .join(", ")}
                  className={cn(
                    "flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 transition-colors",
                    reply.isOptimal
                      ? "border-primary/60 bg-primary/10"
                      : trap
                        ? "border-border/60 bg-muted/40"
                        : "border-border/60 bg-background/50",
                  )}
                >
                  <span className="w-24 shrink-0 text-sm font-medium text-foreground">
                    {cellPosition(reply.cell)}
                  </span>
                  <span
                    className={cn(
                      "flex items-baseline gap-1 text-sm font-semibold",
                      OUTCOME_TONE[reply.outcome],
                    )}
                  >
                    <span aria-hidden="true" className="text-xs">
                      {OUTCOME_GLYPH[reply.outcome]}
                    </span>
                    <span>{outcomeLabel(reply.outcome)}</span>
                  </span>
                  {pliesText !== null && (
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {pliesText}
                    </span>
                  )}
                  {reply.isOptimal && (
                    <span
                      data-badge="optimal"
                      className="ml-auto rounded-md bg-primary/15 px-1.5 py-0.5 text-xs font-semibold text-foreground"
                    >
                      {labels.optimal}
                    </span>
                  )}
                  {trap && (
                    <span
                      data-badge="trap"
                      className="ml-auto rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-semibold text-destructive"
                    >
                      {labels.trap}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
