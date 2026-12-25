import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  buildAnalysisPosition,
  evaluateAnalysisPosition,
  type AnalysisPositionRejection,
  type AnalysisPositionSetup,
} from "@/game/analysisPosition";
import { getAIMove } from "@/game/ai";
import {
  AI_Difficulty,
  COLOR_RGB,
  Color,
  GAME_RULES,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
  oppositeSymbol,
  type GameVariant,
} from "@/game/constants";
import {
  applyMove,
  isGameActive,
  legalMoves,
  variantRules,
  type GameState,
  type Move,
} from "@/game/logic";
import { useSolverReady } from "@/hooks/useSolverReady";
import { useStrings } from "@/i18n/language";
import { pickerTileClass } from "@/lib/pickerClasses";
import { positionShareUrl } from "@/lib/positionLink";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { requestSolutions } from "@/lib/solverClient";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Board } from "./board";
import { SymbolShapeRenderer } from "./symbolShapeRenderer";

interface AnalysisLabStrings {
  title: string;
  setupHint: string;
  variantLabel: string;
  placeMarkLabel: string;
  sideToMoveLabel: string;
  removeLast: string;
  clear: string;
  playFromHere: string;
  copyPositionLink: string;
  copied: string;
  copyFailed: string;
  linkLabel: string;
  verdictLoading: string;
  verdictUnsupported: string;
  verdictInvalid: string;
  verdictWin: string;
  verdictLoss: string;
  verdictUndecided: string;
  noClock: string;
  yourMove: string;
  youWin: string;
  masterWins: string;
  resetToSetup: string;
  editSetup: string;
  badVariant: string;
  badCell: string;
  tooMany: string;
  overlap: string;
  parity: string;
  sideMoveInvalid: string;
  alreadyWon: string;
  cellEmpty: string;
  cellOccupied: string;
  cellOccupiedNext: string;
}

const DEFAULT_STRINGS: AnalysisLabStrings = {
  title: "Analysis Lab",
  setupHint:
    "Choose a rule and a mark, then tap empty cells in oldest-first order. Badge 1 is the oldest mark.",
  variantLabel: "Rules",
  placeMarkLabel: "Place mark",
  sideToMoveLabel: "Side to move",
  removeLast: "Remove last",
  clear: "Clear",
  playFromHere: "Play from here",
  copyPositionLink: "Copy position link",
  copied: "Position link copied.",
  copyFailed: "Couldn't copy the link. Select it below.",
  linkLabel: "Position link",
  verdictLoading: "Solver tables are loading; the position stays editable.",
  verdictUnsupported: "This position is not in the solver tables.",
  verdictInvalid: "Fix the setup to read the solver verdict.",
  verdictWin: "Win for {side} in {plies} plies.",
  verdictLoss: "Loss for {side} in {plies} plies.",
  verdictUndecided: "Undecided for {side}; no finite distance in plies.",
  noClock: "No turn clock in lab play, and Master never moves for you.",
  yourMove: "Your move as {side}.",
  youWin: "You win.",
  masterWins: "Master wins.",
  resetToSetup: "Reset to setup",
  editSetup: "Edit setup",
  badVariant: "Variant: this rule is not supported.",
  badCell: "Cell: a mark sits outside the board.",
  tooMany: "Too many marks: a side has more than three marks.",
  overlap: "Overlap: two marks share the same cell.",
  parity: "Parity: X can have at most one more mark than O.",
  sideMoveInvalid: "Side to move: this side cannot move next for these mark counts.",
  alreadyWon: "Already won: one side already has three in a row.",
  cellEmpty: "Row {row} column {col}, empty",
  cellOccupied: "Row {row} column {col}, occupied by {side}, queue order {order}",
  cellOccupiedNext:
    "Row {row} column {col}, occupied by {side}, queue order {order}, next to vanish",
};

export interface AnalysisLabSurfaceProps {
  initialSetup?: AnalysisPositionSetup;
  shareOrigin?: string;
  sharePathname?: string;
  strings?: Partial<AnalysisLabStrings>;
}

interface DraftState {
  variant: GameVariant;
  xQueue: number[];
  oQueue: number[];
  sideToMove: PlayerSymbol;
  placementSymbol: PlayerSymbol;
}

interface SetupCellInfo {
  symbol: PlayerSymbol;
  order: number;
  nextToVanish: boolean;
}

interface PlayRun {
  initialState: GameState;
  state: GameState;
  humanSymbol: PlayerSymbol;
  aiSymbol: PlayerSymbol;
}

type CopyOutcome =
  | { status: "copied"; link: string }
  | { status: "failed"; link: string };

const format = (
  template: string,
  vars: Record<string, string | number>,
): string =>
  template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    vars[key] === undefined ? "" : String(vars[key]),
  );

const draftFromSetup = (initialSetup?: AnalysisPositionSetup): DraftState => ({
  variant: initialSetup?.variant ?? GameVariants.VANISH,
  xQueue: [...(initialSetup?.xQueue ?? [])],
  oQueue: [...(initialSetup?.oQueue ?? [])],
  sideToMove: initialSetup?.sideToMove ?? PlayerSymbol.X,
  placementSymbol: PlayerSymbol.X,
});

const setupFromDraft = (draft: DraftState): AnalysisPositionSetup => ({
  variant: draft.variant,
  xQueue: [...draft.xQueue],
  oQueue: [...draft.oQueue],
  sideToMove: draft.sideToMove,
});

const requiredSideToMove = (xQueue: readonly number[], oQueue: readonly number[]): PlayerSymbol =>
  xQueue.length === oQueue.length ? PlayerSymbol.X : PlayerSymbol.O;

const bothAtCap = (xQueue: readonly number[], oQueue: readonly number[]): boolean =>
  xQueue.length === GAME_RULES.MAX_MOVES_PER_PLAYER &&
  oQueue.length === GAME_RULES.MAX_MOVES_PER_PLAYER;

const withRequiredSide = (draft: DraftState): DraftState =>
  bothAtCap(draft.xQueue, draft.oQueue)
    ? draft
    : {
        ...draft,
        sideToMove: requiredSideToMove(draft.xQueue, draft.oQueue),
      };

const initialTrail = (setup?: AnalysisPositionSetup): PlayerSymbol[] => {
  const trail: PlayerSymbol[] = [];
  let xLeft = setup?.xQueue.length ?? 0;
  let oLeft = setup?.oQueue.length ?? 0;
  while (xLeft > 0 || oLeft > 0) {
    if (xLeft > 0) {
      trail.push(PlayerSymbol.X);
      xLeft -= 1;
    }
    if (oLeft > 0) {
      trail.push(PlayerSymbol.O);
      oLeft -= 1;
    }
  }
  return trail;
};

const VALIDATION_KEY: Record<AnalysisPositionRejection, keyof AnalysisLabStrings> = {
  "bad-variant": "badVariant",
  "bad-cell": "badCell",
  "too-many-marks": "tooMany",
  "overlapping-cells": "overlap",
  "count-parity": "parity",
  "side-to-move": "sideMoveInvalid",
  "already-won": "alreadyWon",
};

const queueDetails = (draft: DraftState): (SetupCellInfo | null)[] => {
  const cells: (SetupCellInfo | null)[] = Array(GAME_RULES.BOARD_SIZE).fill(null);
  const evicts = variantRules(draft.variant).evictsOldest;
  const write = (symbol: PlayerSymbol, queue: readonly number[]) => {
    queue.forEach((cell, index) => {
      if (!Number.isInteger(cell) || cell < 0 || cell >= GAME_RULES.BOARD_SIZE) return;
      if (cells[cell] !== null) return;
      cells[cell] = {
        symbol,
        order: index + 1,
        nextToVanish:
          evicts && index === 0 && queue.length === GAME_RULES.MAX_MOVES_PER_PLAYER,
      };
    });
  };
  write(PlayerSymbol.X, draft.xQueue);
  write(PlayerSymbol.O, draft.oQueue);
  return cells;
};

const preparePlayState = (state: GameState, humanSymbol: PlayerSymbol): GameState => {
  const aiSymbol = oppositeSymbol(humanSymbol);
  return {
    ...state,
    turnDurationMs: null,
    turnTimeRemaining: undefined,
    turnDeadlineAt: undefined,
    aiDifficulty: AI_Difficulty.MASTER,
    players: {
      ...state.players,
      [humanSymbol]: {
        ...state.players[humanSymbol],
        username: "You",
        type: PlayerTypes.HUMAN,
      },
      [aiSymbol]: {
        ...state.players[aiSymbol],
        username: "Master",
        type: PlayerTypes.COMPUTER,
      },
    },
  };
};

function SetupBoard({
  draft,
  strings,
  onCellClick,
}: {
  draft: DraftState;
  strings: AnalysisLabStrings;
  onCellClick: (index: number) => void;
}) {
  const cells = queueDetails(draft);
  return (
    <div data-setup-board className="mx-auto flex w-full max-w-md flex-col gap-1.5 max-sm:px-4">
      <div className="no-touch-select relative mx-auto aspect-square w-full max-w-[var(--board-max)] glass-well rounded-2xl p-2.5 sm:p-3.5">
        <div
          role="group"
          aria-label="Analysis setup board"
          className="grid h-full w-full grid-rows-3 gap-1.5 sm:gap-2"
        >
          {[0, 1, 2].map((row) => (
            <div key={row} className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {[0, 1, 2].map((col) => {
                const index = row * 3 + col;
                const info = cells[index];
                const rowLabel = row + 1;
                const colLabel = col + 1;
                const label = info
                  ? format(info.nextToVanish ? strings.cellOccupiedNext : strings.cellOccupied, {
                      row: rowLabel,
                      col: colLabel,
                      side: info.symbol,
                      order: info.order,
                    })
                  : format(strings.cellEmpty, { row: rowLabel, col: colLabel });
                const color = info?.symbol === PlayerSymbol.O ? Color.RED : Color.BLUE;
                const shape = info ? PLAYER_CONFIG[info.symbol].defaultShape : undefined;
                return (
                  <button
                    key={index}
                    type="button"
                    aria-label={label}
                    aria-disabled={info !== null}
                    onClick={() => onCellClick(index)}
                    className={cn(
                      "relative flex aspect-square items-center justify-center rounded-xl transition-all duration-200",
                      "[&>*]:pointer-events-none",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                      !info && "glass-cell cursor-pointer hover:border-[rgb(var(--player-color)/0.5)] hover:bg-[rgb(var(--player-color)/0.1)] motion-safe:active:scale-[0.97]",
                      info && "cell-tint",
                      info?.nextToVanish &&
                        (info.symbol === PlayerSymbol.X
                          ? "border-2 border-blue-500/70 shadow-lg shadow-blue-500/30 animate-wiggle"
                          : "border-2 border-red-500/70 shadow-lg shadow-red-500/30 animate-wiggle"),
                    )}
                    style={
                      info
                        ? ({ "--cell-rgb": COLOR_RGB[color] } as CSSProperties)
                        : undefined
                    }
                  >
                    {info && shape && (
                      <SymbolShapeRenderer
                        shape={shape}
                        strokeWidth={7}
                        className={cn(
                          "h-3/5 w-3/5 transition-all duration-300 ease-out animate-pop-in",
                          info.nextToVanish && "animate-sos-blink",
                          info.symbol === PlayerSymbol.X ? "text-mark-blue" : "text-mark-red",
                        )}
                      />
                    )}
                    {info && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-full border text-[11px] font-bold tabular-nums",
                          info.nextToVanish
                            ? info.symbol === PlayerSymbol.X
                              ? "border-blue-500 bg-blue-500 text-white"
                              : "border-red-500 bg-red-500 text-white"
                            : "border-border bg-background/90 text-foreground",
                        )}
                      >
                        {info.order}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


const TILE_CLASS =
  "flex min-h-11 items-center justify-center rounded-lg border px-2 py-2 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1";

function RadioTiles<T extends string>({
  label,
  options,
  active,
  onChange,
  labelFor,
  columns,
}: {
  label: string;
  options: readonly T[];
  active: T;
  onChange: (option: T) => void;
  labelFor: (option: T) => string;
  columns: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn("grid gap-1.5", columns)}
        onKeyDown={handleRadioGroupKeyDown}
      >
        {options.map((option) => {
          const selected = active === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-label={labelFor(option)}
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(option)}
              className={cn(TILE_CLASS, pickerTileClass(selected))}
            >
              {labelFor(option)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AnalysisLabSurface({
  initialSetup,
  shareOrigin = "",
  sharePathname = "/",
  strings: stringOverrides,
}: AnalysisLabSurfaceProps) {
  const { t } = useStrings();
  const strings = useMemo(
    () => ({ ...DEFAULT_STRINGS, ...stringOverrides }),
    [stringOverrides],
  );
  const [draft, setDraft] = useState<DraftState>(() => draftFromSetup(initialSetup));
  const [editTrail, setEditTrail] = useState<PlayerSymbol[]>(() => initialTrail(initialSetup));
  const [mode, setMode] = useState<"setup" | "play">("setup");
  const [playRun, setPlayRun] = useState<PlayRun | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [copyOutcome, setCopyOutcome] = useState<CopyOutcome | null>(null);
  const copyBusyRef = useRef(false);
  const rootRef = useRef<HTMLElement>(null);
  const wasPlayRef = useRef(false);

  const setupForBuild = useMemo(() => setupFromDraft(draft), [draft]);
  const built = useMemo(() => buildAnalysisPosition(setupForBuild), [setupForBuild]);
  const validState = built.ok ? built.state : null;
  const solverReady = useSolverReady(draft.variant);

  useEffect(() => {
    requestSolutions([draft.variant]);
  }, [draft.variant]);

  useEffect(() => {
    if (mode === "play") {
      rootRef.current
        ?.querySelector<HTMLButtonElement>('[aria-keyshortcuts] button[tabindex="0"]')
        ?.focus();
    } else if (wasPlayRef.current) {
      rootRef.current
        ?.querySelector<HTMLButtonElement>("[data-setup-board] button")
        ?.focus();
    }
    wasPlayRef.current = mode === "play";
  }, [mode]);

  const evaluation = useMemo(
    () => (solverReady && validState ? evaluateAnalysisPosition(validState) : null),
    [solverReady, validState],
  );

  const shareLink = useMemo(
    () =>
      validState
        ? positionShareUrl(setupForBuild, shareOrigin, sharePathname)
        : null,
    [validState, setupForBuild, shareOrigin, sharePathname],
  );

  const validationMessage = !built.ok ? strings[VALIDATION_KEY[built.reason]] : null;
  const verdictText = !built.ok
    ? strings.verdictInvalid
    : !solverReady
      ? strings.verdictLoading
      : evaluation?.kind === "unsupported"
        ? strings.verdictUnsupported
        : evaluation?.kind === "evaluated"
          ? evaluation.outcome === "win"
            ? format(strings.verdictWin, {
                side: validState?.currentPlayer ?? PlayerSymbol.X,
                plies: evaluation.plies,
              })
            : evaluation.outcome === "loss"
              ? format(strings.verdictLoss, {
                  side: validState?.currentPlayer ?? PlayerSymbol.X,
                  plies: evaluation.plies,
                })
              : format(strings.verdictUndecided, {
                  side: validState?.currentPlayer ?? PlayerSymbol.X,
                })
          : strings.verdictLoading;

  const handleVariantChange = useCallback((variant: GameVariant) => {
    setDraft((current) => ({ ...current, variant }));
  }, []);

  const handlePlacementSymbol = useCallback((symbol: PlayerSymbol) => {
    setDraft((current) => ({ ...current, placementSymbol: symbol }));
  }, []);

  const handleSideToMove = useCallback((symbol: PlayerSymbol) => {
    setDraft((current) => ({ ...current, sideToMove: symbol }));
  }, []);

  const handleSetupCell = useCallback(
    (index: number) => {
      const occupied =
        draft.xQueue.includes(index) || draft.oQueue.includes(index);
      if (occupied) return;
      const queue = draft.placementSymbol === PlayerSymbol.X ? draft.xQueue : draft.oQueue;
      if (queue.length >= GAME_RULES.MAX_MOVES_PER_PLAYER) return;
      setDraft((current) => {
        const next =
          current.placementSymbol === PlayerSymbol.X
            ? { ...current, xQueue: [...current.xQueue, index] }
            : { ...current, oQueue: [...current.oQueue, index] };
        return withRequiredSide(next);
      });
      setEditTrail((current) => [...current, draft.placementSymbol]);
    },
    [draft],
  );

  const removeLast = useCallback(() => {
    const symbol = editTrail[editTrail.length - 1];
    if (symbol === undefined) return;
    setDraft((current) => {
      const next =
        symbol === PlayerSymbol.X
          ? { ...current, xQueue: current.xQueue.slice(0, -1) }
          : { ...current, oQueue: current.oQueue.slice(0, -1) };
      return withRequiredSide(next);
    });
    setEditTrail((current) => current.slice(0, -1));
  }, [editTrail]);

  const clear = useCallback(() => {
    setDraft((current) =>
      withRequiredSide({ ...current, xQueue: [], oQueue: [] }),
    );
    setEditTrail([]);
  }, []);

  const startPlay = useCallback(() => {
    if (!built.ok) return;
    const humanSymbol = built.state.currentPlayer;
    const aiSymbol = oppositeSymbol(humanSymbol);
    const initialState = preparePlayState(built.state, humanSymbol);
    setPlayRun({ initialState, state: initialState, humanSymbol, aiSymbol });
    setSelectedIndex(null);
    setMode("play");
  }, [built]);

  const resetPlay = useCallback(() => {
    setPlayRun((current) =>
      current === null ? current : { ...current, state: current.initialState },
    );
    setSelectedIndex(null);
  }, []);

  const editSetup = useCallback(() => {
    setMode("setup");
    setPlayRun(null);
    setSelectedIndex(null);
  }, []);

  const commitPlayMove = useCallback(
    (move: Move) => {
      setPlayRun((current) => {
        if (current === null || current.state.currentPlayer !== current.humanSymbol) {
          return current;
        }
        const afterHuman = applyMove(current.state, move);
        if (afterHuman === null) return current;
        let next = afterHuman;
        if (isGameActive(afterHuman)) {
          const reply = getAIMove(afterHuman, AI_Difficulty.MASTER, current.aiSymbol);
          if (reply !== null) {
            next = applyMove(afterHuman, reply) ?? afterHuman;
          }
        }
        return { ...current, state: next };
      });
      setSelectedIndex(null);
    },
    [],
  );

  const handlePlayCell = useCallback(
    (index: number) => {
      if (playRun === null || !isGameActive(playRun.state)) return;
      if (playRun.state.currentPlayer !== playRun.humanSymbol) return;
      const moves = legalMoves(playRun.state);
      if (selectedIndex !== null) {
        const relocation = moves.find(
          (move) => move.from === selectedIndex && move.to === index,
        );
        if (relocation) {
          commitPlayMove(relocation);
          return;
        }
        if (index === selectedIndex) {
          setSelectedIndex(null);
          return;
        }
      }
      const placement = moves.find((move) => move.from === null && move.to === index);
      if (placement) {
        commitPlayMove(placement);
        return;
      }
      if (
        playRun.state.board[index] === playRun.humanSymbol &&
        moves.some((move) => move.from === index)
      ) {
        setSelectedIndex(index);
      }
    },
    [commitPlayMove, playRun, selectedIndex],
  );

  const copyLink = useCallback(async () => {
    if (shareLink === null || copyBusyRef.current) return;
    copyBusyRef.current = true;
    setCopyOutcome(null);
    try {
      const clipboard =
        typeof navigator === "undefined" ? undefined : navigator.clipboard;
      if (!clipboard || typeof clipboard.writeText !== "function") {
        setCopyOutcome({ status: "failed", link: shareLink });
        return;
      }
      try {
        await clipboard.writeText(shareLink);
        setCopyOutcome({ status: "copied", link: shareLink });
      } catch {
        setCopyOutcome({ status: "failed", link: shareLink });
      }
    } finally {
      copyBusyRef.current = false;
    }
  }, [shareLink]);

  const visibleCopyOutcome =
    copyOutcome !== null && copyOutcome.link === shareLink ? copyOutcome : null;

  const variantLabel = (variant: GameVariant): string => {
    if (variant === GameVariants.MOVE) return t("variant.move");
    if (variant === GameVariants.SLIDE) return t("variant.slide");
    return t("variant.vanish");
  };

  const sideOptions = [PlayerSymbol.X, PlayerSymbol.O] as const;
  const playState = playRun?.state ?? null;
  const playMoves =
    playRun !== null && playState !== null && isGameActive(playState) &&
    playState.currentPlayer === playRun.humanSymbol
      ? legalMoves(playState)
      : [];
  const selectableIndices = Array.from(
    new Set(
      playMoves
        .map((move) => move.from)
        .filter((from): from is number => from !== null),
    ),
  );
  const targetIndices =
    selectedIndex === null
      ? undefined
      : playMoves
          .filter((move) => move.from === selectedIndex)
          .map((move) => move.to);
  const terminal = playState !== null && !isGameActive(playState);
  const playStatus = playRun === null || playState === null
    ? ""
    : terminal
      ? playState.winner === playRun.humanSymbol
        ? strings.youWin
        : strings.masterWins
      : playState.currentPlayer === playRun.humanSymbol
        ? format(strings.yourMove, { side: playRun.humanSymbol })
        : "";
  const playColors = playState
    ? {
        [PlayerSymbol.X]: playState.players[PlayerSymbol.X].color,
        [PlayerSymbol.O]: playState.players[PlayerSymbol.O].color,
      }
    : null;
  const playShapes = playState
    ? {
        [PlayerSymbol.X]: playState.players[PlayerSymbol.X].shape,
        [PlayerSymbol.O]: playState.players[PlayerSymbol.O].shape,
      }
    : null;

  return (
    <section ref={rootRef} aria-label={strings.title} className="flex w-full flex-col gap-3">
      <div className="mx-auto flex w-full max-w-md flex-col gap-1 max-sm:px-4">
        <h2 className="text-xl font-bold tracking-tight text-foreground">{strings.title}</h2>
        <p className="text-sm leading-snug text-muted-foreground">
          {mode === "setup" ? strings.setupHint : strings.noClock}
        </p>
      </div>

      {mode === "setup" ? (
        <>
          <div className="mx-auto grid w-full max-w-md grid-cols-1 gap-2 max-sm:px-4">
            <RadioTiles
              label={strings.variantLabel}
              options={[GameVariants.VANISH, GameVariants.MOVE, GameVariants.SLIDE]}
              active={draft.variant}
              onChange={handleVariantChange}
              labelFor={variantLabel}
              columns="grid-cols-3"
            />
            <div className="grid grid-cols-2 gap-2">
              <RadioTiles
                label={strings.placeMarkLabel}
                options={sideOptions}
                active={draft.placementSymbol}
                onChange={handlePlacementSymbol}
                labelFor={(symbol) => `Place ${symbol}`}
                columns="grid-cols-2"
              />
              <RadioTiles
                label={strings.sideToMoveLabel}
                options={sideOptions}
                active={draft.sideToMove}
                onChange={handleSideToMove}
                labelFor={(symbol) => `${symbol} to move`}
                columns="grid-cols-2"
              />
            </div>
          </div>

          <div className="mx-auto w-full max-w-md max-sm:px-4">
            <div className="glass rounded-xl px-3 py-2">
              <p role="status" aria-live="polite" className="min-h-5 text-sm font-semibold text-foreground">
                {validationMessage ?? verdictText}
                {visibleCopyOutcome && (
                  <span
                    className={cn(
                      "block text-xs font-normal",
                      visibleCopyOutcome.status === "failed"
                        ? "text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {visibleCopyOutcome.status === "copied" ? strings.copied : strings.copyFailed}
                  </span>
                )}
              </p>
            </div>
          </div>

          <SetupBoard draft={draft} strings={strings} onCellClick={handleSetupCell} />

          <div className="mx-auto grid w-full max-w-md grid-cols-2 gap-2 max-sm:px-4">
            <Button type="button" variant="outline" className="w-full" onClick={removeLast} disabled={editTrail.length === 0}>
              {strings.removeLast}
            </Button>
            <Button type="button" variant="outline" className="w-full" onClick={clear} disabled={draft.xQueue.length === 0 && draft.oQueue.length === 0}>
              {strings.clear}
            </Button>
            <Button type="button" className="w-full" onClick={startPlay} disabled={!built.ok}>
              {strings.playFromHere}
            </Button>
            <Button type="button" variant="outline" className="w-full" onClick={copyLink} disabled={shareLink === null}>
              {strings.copyPositionLink}
            </Button>
          </div>
          {visibleCopyOutcome?.status === "failed" && (
            <div className="mx-auto w-full max-w-md max-sm:px-4">
              <input
                type="text"
                readOnly
                value={visibleCopyOutcome.link}
                aria-label={strings.linkLabel}
                onFocus={(event) => event.currentTarget.select()}
                className="min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none sm:min-h-0"
              />
            </div>
          )}
        </>
      ) : playRun !== null && playState !== null && playColors !== null && playShapes !== null ? (
        <>
          <div className="mx-auto w-full max-w-md max-sm:px-4">
            <p role="status" aria-live="polite" className="min-h-5 text-sm font-semibold text-foreground">
              {playStatus}
            </p>
          </div>
          <div className="mx-auto w-full max-w-md">
          <Board
            board={playState.board}
            colors={playColors}
            shapes={playShapes}
            winningCombination={playState.winningCombination}
            nextToRemove={playState.nextToRemove}
            previewPlayer={terminal ? undefined : playRun.humanSymbol}
            previewColor={terminal ? undefined : playColors[playRun.humanSymbol]}
            previewShape={terminal ? undefined : playShapes[playRun.humanSymbol]}
            disabled={terminal}
            disabledReason={terminal ? playStatus : undefined}
            selectableIndices={selectableIndices}
            selectedIndex={selectedIndex}
            targetIndices={targetIndices}
            targetsAreSlides={playState.variant === GameVariants.SLIDE}
            onCancelSelection={() => setSelectedIndex(null)}
            showVanish
            onCellClick={handlePlayCell}
          />
          </div>
          <div className="mx-auto grid w-full max-w-md grid-cols-2 gap-2 max-sm:px-4">
            {terminal && (
              <Button type="button" className="w-full" onClick={resetPlay}>
                {strings.resetToSetup}
              </Button>
            )}
            <Button type="button" variant="outline" className={terminal ? "w-full" : "col-span-2 w-full"} onClick={editSetup}>
              {strings.editSetup}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
