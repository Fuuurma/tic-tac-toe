import { useState } from "react";
import { ChevronLeft, ChevronRight, LogOut } from "lucide-react";
import { GameVariants, PLAYER_CONFIG, PlayerSymbol, type GameVariant } from "@/game/constants";
import type { GameState } from "@/game/logic";
import { Board } from "./board";
import { Button } from "@/components/ui/button";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";

const VARIANT_LABEL_KEY: Record<GameVariant, StringKey> = {
  [GameVariants.VANISH]: "variant.vanish",
  [GameVariants.MOVE]: "variant.move",
  [GameVariants.SLIDE]: "variant.slide",
};

interface ReplayTheaterProps {
  variant: GameVariant;
  states: readonly GameState[];
  onExit: () => void;
}

export function ReplayTheater({ variant, states, onExit }: ReplayTheaterProps) {
  useStrings();
  const [ply, setPly] = useState(0);
  const total = states.length - 1;
  const state = states[ply] ?? states[0];
  const atStart = ply === 0;
  const atEnd = ply === total;

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="flex items-end justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t("replay.title")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(VARIANT_LABEL_KEY[variant])}
          </p>
        </div>
        <p className="shrink-0 font-mono text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {t("replay.ply", { current: ply, total })}
        </p>
      </div>

      <Board
        board={state.board}
        colors={{
          [PlayerSymbol.X]: PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
          [PlayerSymbol.O]: PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
        }}
        shapes={{
          [PlayerSymbol.X]: PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
          [PlayerSymbol.O]: PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
        }}
        winningCombination={state.winningCombination}
        nextToRemove={state.nextToRemove}
        disabled={true}
        disabledReason={t("replay.boardLabel")}
        showVanish
        onCellClick={() => {}}
      />

      <div className="flex items-center gap-2 px-1">
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 min-w-11 px-4"
          aria-label={t("replay.previous")}
          disabled={atStart}
          onClick={() => setPly((value) => Math.max(0, value - 1))}
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 min-w-11 px-4"
          aria-label={t("replay.next")}
          disabled={atEnd}
          onClick={() => setPly((value) => Math.min(total, value + 1))}
        >
          <ChevronRight className="size-5" aria-hidden="true" />
        </Button>
        <div className="flex-1" />
        <Button
          type="button"
          variant="glass"
          size="lg"
          className="min-h-11 gap-2 px-4"
          onClick={onExit}
        >
          <LogOut className="size-4" aria-hidden="true" />
          {t("replay.exit")}
        </Button>
      </div>
    </div>
  );
}
