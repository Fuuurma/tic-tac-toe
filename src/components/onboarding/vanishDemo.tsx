import { useEffect, useMemo, useState } from "react";
import {
  Color,
  GameModes,
  PLAYER_CONFIG,
  PlayerSymbol,
  SymbolShape,
} from "@/game/constants";
import {
  createInitialGameState,
  makeMove,
  type GameState,
} from "@/game/logic";
import { useDocumentHidden } from "@/hooks/useDocumentHidden";
import { BoardCell } from "@/components/game/boardCell";
import { SymbolShapeRenderer } from "@/components/game/symbolShapeRenderer";

export const VANISH_DEMO_MOVES: readonly number[] = [0, 4, 6, 2, 7, 3, 8];

export const VANISH_DEMO_BEATS: readonly number[] = [
  700, 850, 850, 850, 850, 1500, 850, 2600,
];

export function createVanishDemoGame(): GameState {
  return createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    playerXName: "",
    playerOName: "",
    playerColor: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
    opponentColor: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
    playerShape: PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
    opponentShape: PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
    humanSymbol: PlayerSymbol.X,
    turnDurationMs: null,
  });
}

const DEMO_GAME = createVanishDemoGame();

const DEMO_COLORS: Record<PlayerSymbol, Color> = {
  [PlayerSymbol.X]: DEMO_GAME.players[PlayerSymbol.X].color,
  [PlayerSymbol.O]: DEMO_GAME.players[PlayerSymbol.O].color,
};

const DEMO_SHAPES: Record<PlayerSymbol, SymbolShape> = {
  [PlayerSymbol.X]: DEMO_GAME.players[PlayerSymbol.X].shape,
  [PlayerSymbol.O]: DEMO_GAME.players[PlayerSymbol.O].shape,
};

function vanishDemoFrames(): GameState[] {
  const frames: GameState[] = [];
  let state = createVanishDemoGame();
  frames.push(state);
  for (const cell of VANISH_DEMO_MOVES) {
    const next = makeMove(state, cell);
    if (next === null) break;
    state = next;
    frames.push(state);
  }
  return frames;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

const ignoreCellClick = () => {};

export function VanishDemo() {
  const reduced = useReducedMotion();
  const hidden = useDocumentHidden();
  const frames = useMemo(() => vanishDemoFrames(), []);
  const [ply, setPly] = useState(0);
  const lastPly = frames.length - 1;

  useEffect(() => {
    if (reduced || hidden) return;
    const id = window.setTimeout(
      () => setPly((current) => (current >= lastPly ? 0 : current + 1)),
      VANISH_DEMO_BEATS[Math.min(ply, VANISH_DEMO_BEATS.length - 1)],
    );
    return () => window.clearTimeout(id);
  }, [ply, lastPly, reduced, hidden]);

  const shown = frames[reduced ? lastPly : ply] ?? frames[0];
  const beforeBoard = frames[frames.length - 2]?.board;
  const afterBoard = frames[frames.length - 1]?.board;
  const ghostIndex =
    beforeBoard && afterBoard
      ? beforeBoard.findIndex(
          (mark, index) => mark !== null && afterBoard[index] === null,
        )
      : -1;
  const ghostMark =
    ghostIndex >= 0 ? (beforeBoard?.[ghostIndex] ?? null) : null;

  return (
    <div
      aria-hidden="true"
      inert
      className="pointer-events-none w-40 shrink-0 select-none sm:w-44 lg:w-full"
    >
      <div className="glass-well no-touch-select aspect-square w-full rounded-2xl p-2 sm:p-2.5 lg:p-4">
        <div
          data-vanish-demo
          className="grid h-full w-full grid-rows-3 gap-1.5 sm:gap-2 lg:gap-3"
        >
          {[0, 1, 2].map((row) => (
            <div key={row} className="grid grid-cols-3 gap-1.5 sm:gap-2 lg:gap-3">
              {[0, 1, 2].map((col) => {
                const index = row * 3 + col;
                const value = shown.board[index];
                const isWinning =
                  shown.winningCombination?.includes(index) ?? false;
                const isNext =
                  value !== null &&
                  shown.winningCombination === null &&
                  shown.nextToRemove[value] === index;
                if (reduced && index === ghostIndex && ghostMark) {
                  return (
                    <div
                      key={index}
                      className="relative flex aspect-square items-center justify-center rounded-xl glass-cell"
                    >
                      <span
                        data-vanishing="true"
                        aria-hidden="true"
                        style={{
                          color: `var(--color-mark-${DEMO_COLORS[ghostMark]})`,
                        }}
                        className="pointer-events-none absolute inset-0 flex scale-90 items-center justify-center opacity-40 blur-[2px]"
                      >
                        <SymbolShapeRenderer
                          shape={DEMO_SHAPES[ghostMark]}
                          strokeWidth={7}
                          className="h-3/5 w-3/5"
                        />
                      </span>
                    </div>
                  );
                }
                return (
                  <BoardCell
                    key={index}
                    index={index}
                    value={value}
                    valueColor={value ? DEMO_COLORS[value] : undefined}
                    valueShape={value ? DEMO_SHAPES[value] : undefined}
                    isNextToRemove={isNext}
                    isWinningCell={isWinning}
                    isDimmed={
                      shown.winningCombination !== null && !isWinning
                    }
                    isDisabled={false}
                    isHovered={false}
                    showVanish
                    tabIndex={-1}
                    onClick={ignoreCellClick}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
