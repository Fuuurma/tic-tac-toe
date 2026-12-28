import { freezeRemaining, rebuildDeadline } from "@/game/turnClock";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AI_Difficulty,
  AI_MOVE_DELAY_MS,
  AI_MOVE_DELAY_JITTER_MS,
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  localIsoDate,
  oppositeSymbol,
  randomPlayerSymbol,
} from "@/game/constants";
import {
  type GameState,
  type Move,
  mustRelocate,
  variantOf,
  applyMove,
  createInitialGameState,
  freshGameState,
  isGameActive,
  isValidMove,
  makeMove,
  makeShift,
} from "@/game/logic";
import { getAIMove } from "@/game/ai";
import { dailyPuzzleMoves } from "@/game/dailyPuzzle";
import { selectionClick, selectionInteraction, selectionKey as selectionKeyFor, shiftTargets } from "@/lib/moveSelection";
import { decodeMoveLink } from "@/lib/moveLink";
import { puzzleGameState } from "@/lib/challengeLink";
import { restoreLocalGameClock, type LocalGameSnapshot } from "@/lib/localGameSnapshot";
import { loadRivalLevels } from "@/lib/rivalProgress";
import {
  commitLocalMove,
  startLocalTurnTimer,
  stopLocalTurnTimer,
} from "./localTurnTimer";

export interface LocalGameInput {
  gameMode: typeof GameModes.VS_COMPUTER | typeof GameModes.VS_FRIEND;
  playerName: string;
  opponentName: string;
  playerColor: Color;
  opponentColor: Color;
  playerShape?: SymbolShape;
  opponentShape?: SymbolShape;
  aiDifficulty?: AI_Difficulty;
  opponentType?: import("@/game/constants").PlayerType;
  variant?: import("@/game/constants").GameVariant;
  challenge?: boolean;
  dailyPuzzle?: boolean;
  turnDurationMs?: number | null;
  resume?: LocalGameSnapshot | null;
  seeded?: GameState | null;
  seededMoves?: Move[];
}

function buildInitialState(input: LocalGameInput, humanSymbol: PlayerSymbol): GameState {
  const variant = input.variant ?? GameVariants.VANISH;
  const rivalLevel =
    input.gameMode === GameModes.VS_COMPUTER &&
    input.aiDifficulty === AI_Difficulty.ADAPTIVE
      ? loadRivalLevels()[variant]
      : undefined;
  return createInitialGameState({
    gameMode: input.gameMode,
    playerXName: humanSymbol === PlayerSymbol.X ? input.playerName : input.opponentName,
    playerOName: humanSymbol === PlayerSymbol.O ? input.playerName : input.opponentName,
    playerColor: input.playerColor,
    opponentColor: input.opponentColor,
    playerShape: input.playerShape,
    opponentShape: input.opponentShape,
    humanSymbol,
    aiDifficulty: input.aiDifficulty,
    rivalLevel,
    opponentType: input.opponentType,
    variant: input.variant,
    challenge: input.challenge,
    initialMoves: input.dailyPuzzle
      ? (dailyPuzzleMoves(localIsoDate()) ?? undefined)
      : undefined,
    turnDurationMs: input.turnDurationMs,
  });
}

const friendSeededGameState = (
  state: GameState,
  input: LocalGameInput,
): GameState => {
  const human = state.currentPlayer;
  const other = oppositeSymbol(human);
  return {
    ...state,
    players: {
      ...state.players,
      [human]: {
        ...state.players[human],
        username: input.playerName,
        color: input.playerColor,
        shape: input.playerShape ?? state.players[human].shape,
        type: PlayerTypes.HUMAN,
      },
      [other]: {
        ...state.players[other],
        username: input.opponentName,
        color: input.opponentColor,
        shape: input.opponentShape ?? state.players[other].shape,
        type: PlayerTypes.HUMAN,
      },
    },
  };
};

const seededOpeningState = (input: LocalGameInput): GameState | null => {
  const seeded = input.seeded ?? null;
  if (seeded === null) return null;
  return input.gameMode === GameModes.VS_FRIEND
    ? friendSeededGameState(seeded, input)
    : seeded;
};

function resumedMoves(state: GameState): Move[] {
  if (!("playCode" in state) || typeof state.playCode !== "string") return [];
  const link = decodeMoveLink(state.playCode);
  if (!link || link.variant !== variantOf(state) || link.moves.length !== state.moveCount) return [];
  for (const symbol of [PlayerSymbol.X, PlayerSymbol.O]) {
    if (link.state.moves[symbol].join() !== state.moves[symbol].join()) return [];
  }
  return link.moves;
}

function timeoutMove(prev: GameState, to: number, next: GameState): Move {
  const marks = prev.moves[prev.currentPlayer];
  const removed = marks.find((cell) => next.board[cell] === null);
  const from = mustRelocate(prev) || removed !== marks[0] ? removed ?? null : null;
  return { from, to };
}

export function useLocalGame(input: LocalGameInput) {
  const resumed = input.resume ?? null;
  const seeded = input.seeded ?? null;
  const [humanSymbol, setHumanSymbol] = useState<PlayerSymbol>(() =>
    resumed
      ? resumed.humanSymbol
      : seeded
        ? seeded.currentPlayer
        : input.challenge
          ? PlayerSymbol.X
          : randomPlayerSymbol(),
  );
  const [{ gameState, moves }, setRound] = useState(() => ({
    gameState: resumed
      ? restoreLocalGameClock(resumed.gameState)
      : seededOpeningState(input) ?? buildInitialState(input, humanSymbol),
    moves: resumed ? resumedMoves(resumed.gameState) : input.seededMoves ?? [],
  }));
  const setGameState = useCallback((update: React.SetStateAction<GameState>, move?: Move) => {
    setRound((round) => {
      const prev = round.gameState;
      if (typeof update !== "function") return { gameState: update, moves: [] };
      const next = update(prev);
      if (next === prev) return round;
      if (next.moveCount === prev.moveCount || next.lastMoveIndex === null) {
        return { ...round, gameState: next };
      }
      const committed = move ?? timeoutMove(prev, next.lastMoveIndex, next);
      return { gameState: next, moves: [...round.moves, committed] };
    });
  }, []);
  const [roundId, setRoundId] = useState(0);
  const [paused, setPausedState] = useState(false);
  const pausedRef = useRef(false);
  const tickRef = useRef<number | null>(null);
  const aiTimeoutRef = useRef<number | null>(null);
  // Latest committed snapshot, read by the interval tick, cell clicks,
  // and the AI timeout: every move computes outside the state updater
  // (purity — StrictMode double-invokes updaters) off this ref, then
  // commits through commitLocalMove's `cur === prev` guard so a stale
  // decision can't clobber a newer commit. Synced in the post-render
  // effect near the bottom of the hook.
  const gameStateRef = useRef(gameState);
  const [selection, setSelection] = useState<{ key: string; from: number | null }>({
    key: "",
    from: null,
  });
  const key = selectionKeyFor(gameState, paused);
  if (selection.key !== key) {
    setSelection({ key, from: null });
  }
  const relocatePhase =
    selectionInteraction(gameState) &&
    gameState.players[gameState.currentPlayer].type === PlayerTypes.HUMAN;
  const selectedFrom = relocatePhase && selection.key === key ? selection.from : null;
  const selectableIndices: readonly number[] = relocatePhase
    ? gameState.moves[gameState.currentPlayer]
    : [];
  const targetIndices: readonly number[] | undefined =
    selectedFrom !== null ? shiftTargets(gameState, selectedFrom) : undefined;
  const cancelSelection = useCallback(() => {
    setSelection((cur) => (cur.from === null ? cur : { ...cur, from: null }));
  }, []);
  const gameIsActive = isGameActive(gameState);
  const currentPlayerType = gameState.players[gameState.currentPlayer].type;

  const stopTimer = useCallback(() => {
    stopLocalTurnTimer({ tickRef });
  }, []);

  const startTimer = useCallback(() => {
    startLocalTurnTimer({
      stateRef: gameStateRef,
      tickRef,
      pausedRef,
      setGameState,
    });
  }, [setGameState]);

  const handleCellClick = useCallback(
    (index: number) => {
      // Paused = game frozen (mid-game overlays); the board's disabled
      // prop is the UI gate, this is the hook-side seam (F225).
      if (pausedRef.current) return;
      const snapshot = gameStateRef.current;
      if (
        selectionInteraction(snapshot) &&
        snapshot.players[snapshot.currentPlayer].type === PlayerTypes.HUMAN
      ) {
        const click = selectionClick(snapshot, index, selection.from);
        if (click.kind === "pick") {
          setSelection((cur) => ({ ...cur, from: click.from }));
          return;
        }
        if (click.kind === "commit") {
          setGameState((cur) => {
            if (cur.players[cur.currentPlayer].type === PlayerTypes.COMPUTER) return cur;
            return makeShift(cur, click.from, click.to) ?? cur;
          }, { from: click.from, to: click.to });
          setSelection((cur) => ({ ...cur, from: null }));
          return;
        }
        if (click.kind === "ignore") return;
      }
      setGameState((prev) => {
        if (!isValidMove(prev, index, prev.currentPlayer)) return prev;
        if (prev.players[prev.currentPlayer].type === PlayerTypes.COMPUTER) return prev;
        const next = makeMove(prev, index);
        if (!next) return prev;
        return next;
      }, { from: null, to: index });
    },
    [selection.from, setGameState],
  );

  const handleReset = useCallback(() => {
    // Stop the timer first to prevent a stale interval tick from
    // decrementing the fresh game's turnTimeRemaining before the
    // active-game effect restarts the interval.
    stopTimer();
    if (aiTimeoutRef.current !== null) {
      window.clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    // Generate the new symbol once and update both the symbol state and
    // the game state together. Without this, humanSymbol would stay stale
    // after a reset and recordWin/recordLoss would attribute the result to
    // the wrong player.
    const newSymbol = input.seeded
      ? input.seeded.currentPlayer
      : input.challenge
        ? PlayerSymbol.X
        : randomPlayerSymbol();
    setHumanSymbol(newSymbol);
    setRoundId((id) => id + 1);
    setRound({
      moves: input.seededMoves ?? [],
      gameState: input.seeded
        ? input.gameMode === GameModes.VS_FRIEND
          ? friendSeededGameState(input.seeded, input)
          : puzzleGameState(input.seeded, {
              displayName: input.playerName,
              color: input.playerColor,
              playerShape:
                input.playerShape ?? input.seeded.players[input.seeded.currentPlayer].shape,
              opponentName: input.opponentName,
              opponentColor: input.opponentColor,
              opponentShape:
                input.opponentShape ??
                input.seeded.players[oppositeSymbol(input.seeded.currentPlayer)].shape,
            })
        : buildInitialState(input, newSymbol),
    });
    // The fresh game is ACTIVE again, so gameIsActive stays true and the
    // active-game effect never re-runs to restart the interval stopped
    // above — without this the reset game's turns never expire.
    if (!pausedRef.current) startTimer();
  }, [input, stopTimer, startTimer]);

  const exit = useCallback(() => {
    stopTimer();
    if (aiTimeoutRef.current !== null) {
      window.clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    setGameState(freshGameState());
  }, [stopTimer, setGameState]);

  // Pause/unpause is one atomic transition: the flag and the gameState
  // deadline adjustment move together at the call site, not in an effect —
  // synchronous setState inside useEffect triggers cascading renders
  // (react-hooks/set-state-in-effect, backlog-stale 09-14).
  const setPaused = useCallback((target: boolean) => {
    // Repeat calls with the same target must not re-freeze: a second
    // pause would recompute turnTimeRemaining off the already-stale
    // deadline and drain it while paused.
    if (pausedRef.current === target) return;
    // Stop the interval NOW, in the same synchronous block that raises the
    // flag. The passive effect below only clears it on the NEXT commit, and
    // a tick landing in that window reads the still-expired deadline and
    // plays a forced random move for the player who just paused. The peer
    // twin (usePeerRoom.setPaused) already stopped first; this brings the
    // local hook in line. `pausedRef` inside the tick is the second line of
    // defence for the same window.
    if (target) stopTimer();
    pausedRef.current = target;
    setPausedState(target);
    setGameState((prev) => {
      if (prev.winner !== null || prev.gameStatus !== GameStatus.ACTIVE) return prev;
      if (target) {
        // Freeze the exact remaining time; the resume branch rebuilds
        // the deadline from it.
        if (prev.turnDeadlineAt === undefined) return prev;
        return { ...prev, turnTimeRemaining: freezeRemaining(prev.turnDeadlineAt, Date.now()) };
      }
      // Rebuild the absolute deadline from the frozen remaining time so
      // time spent paused doesn't count down the turn. Without this the
      // deadline keeps aging while the interval is stopped and the first
      // tick after resume can fire an immediate forced move.
      if (prev.turnDeadlineAt === undefined) return prev;
      return { ...prev, turnDeadlineAt: rebuildDeadline(prev.turnTimeRemaining, Date.now()) };
    });
  }, [stopTimer, setGameState]);

  useEffect(() => {
    if (gameIsActive && !paused) {
      startTimer();
    } else {
      stopTimer();
    }
  }, [gameIsActive, paused, startTimer, stopTimer]);

  // Keep the interval tick's snapshot current. Post-render effect (not
  // assignment during render) so StrictMode render discards can't
  // poison the ref with uncommitted state.
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    if (
      !paused &&
      gameState.gameStatus === GameStatus.ACTIVE &&
      currentPlayerType === PlayerTypes.COMPUTER
    ) {
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
      }
      const scheduledSymbol = gameState.currentPlayer;
      aiTimeoutRef.current = window.setTimeout(() => {
        const prev = gameStateRef.current;
        if (prev.winner !== null || prev.gameStatus !== GameStatus.ACTIVE) return;
        // The turn may have flipped (e.g. timer forced move) after this
        // timeout was scheduled: only move when it is still the
        // scheduled AI side to play, otherwise the AI would commit a
        // move for the wrong side.
        if (prev.currentPlayer !== scheduledSymbol) return;
        if (prev.players[prev.currentPlayer].type !== PlayerTypes.COMPUTER) return;
        // F578: the running game plays the tier it was created at. The
        // committed state's aiDifficulty is immutable until a reset, so a
        // mid-game settings switch must not reach the engine — recording
        // (App.tsx statsContext) already reads this same field.
        const move = getAIMove(prev, prev.aiDifficulty ?? AI_Difficulty.NORMAL, scheduledSymbol);
        if (move === null) return;
        const next = applyMove(prev, move);
        if (!next) return;
        commitLocalMove({ setGameState: (update) => setGameState(update, move) }, prev, next, (cur) => {
          // The turn clock ticks on the same 1s cadence the AI's move is
          // scheduled against, so `cur` is often the same game one tick
          // newer: same side, same turn, only the clock moved on. Re-derive
          // the move there; anything else (a completed game, a moved turn,
          // a human on the clock) belongs to another commit.
          if (!isGameActive(cur)) return cur;
          if (cur.currentPlayer !== scheduledSymbol) return cur;
          if (cur.players[cur.currentPlayer].type !== PlayerTypes.COMPUTER) return cur;
          return applyMove(cur, move) ?? cur;
        });
      }, AI_MOVE_DELAY_MS + Math.random() * AI_MOVE_DELAY_JITTER_MS);
    }
    return () => {
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
    };
  }, [
    gameState.currentPlayer,
    gameState.gameStatus,
    gameState.winner,
    gameState.moveCount,
    currentPlayerType,
    paused,
    roundId,
    setGameState,
  ]);

  useEffect(
    () => () => {
      stopTimer();
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
      }
    },
    [stopTimer],
  );

  return { gameState, moves, humanSymbol, handleCellClick, handleReset, exit, setPaused, paused, selectableIndices, selectedIndex: selectedFrom, cancelSelection, targetIndices };
}
