import { useId, useState } from "react";
import { GameModes, type GameMode } from "@/game/constants";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { cn } from "@/lib/utils";
import { getModeLabel, getModeShortLabel, t, useStrings } from "@/i18n/language";
import { Bot, TriangleAlert, Users, Wifi } from "lucide-react";

interface GameModeSelectorProps {
  selectedMode: GameMode;
  onModeChange: (mode: GameMode) => void;
  /** Modes that cannot be used right now, each with the reason shown on
      the tile. A disabled tile never selects: no click, no keyboard path
      (the shared radiogroup handler skips disabled radios). */
  disabledModes?: Partial<Record<GameMode, string>>;
}

const MODES: {
  value: GameMode;
  Icon: typeof Bot;
}[] = [
  { value: GameModes.VS_COMPUTER, Icon: Bot },
  { value: GameModes.VS_FRIEND, Icon: Users },
  { value: GameModes.ONLINE, Icon: Wifi },
];

export function GameModeSelector({
  selectedMode,
  onModeChange,
  disabledModes,
}: GameModeSelectorProps) {
  const reasonId = useId();
  // Subscribes so a language switch re-renders the tiles.
  useStrings();
  const [explained, setExplained] = useState<GameMode | null>(null);
  const explainedReason = explained ? disabledModes?.[explained] : undefined;
  return (
    <div className="relative flex flex-col gap-1.5">
      <div
        role="radiogroup"
        aria-label={t("mode.group")}
        className="grid grid-cols-3 gap-2"
        onKeyDown={handleRadioGroupKeyDown}
      >
        {MODES.map(({ value, Icon }) => {
          const label = getModeLabel(value);
          const shortLabel = getModeShortLabel(value);
          const active = selectedMode === value;
          const reason = disabledModes?.[value];
          // aria-disabled (not disabled) keeps the tile perceivable: hover
          // shows the reason via title, tap/Enter reveals it below, and the
          // tile stays out of the arrow-key path (shared radiogroup helper
          // skips aria-disabled). tabIndex 0 is a deliberate second tab
          // stop so keyboard users can discover why the mode is off.
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-label={label}
              aria-checked={active}
              data-state={active ? "active" : "inactive"}
              tabIndex={reason ? 0 : active ? 0 : -1}
              aria-disabled={reason ? true : undefined}
              aria-describedby={reason && explained === value ? reasonId : undefined}
              title={reason}
              onClick={() => {
                if (reason) {
                  setExplained((cur) => (cur === value ? null : value));
                } else {
                  setExplained(null);
                  onModeChange(value);
                }
              }}
              className={cn(
                // No check mark: the tile itself is the selection signal —
                // contour (ring-2), highlight (tinted fill), and the icon
                // taking the player color. Content stays centered.
                "group relative flex min-h-[4.25rem] w-full flex-col items-stretch justify-center gap-1.5 rounded-lg border px-2.5 py-2.5 text-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
                reason
                  ? "cursor-not-allowed border-foreground/10 bg-foreground/[0.04] text-muted-foreground/60 opacity-70 dark:border-border/50 dark:bg-background/30"
                  : active
                    ? "border-[rgb(var(--player-color))] bg-[rgb(var(--player-color)/0.15)] text-foreground shadow-md ring-2 ring-[rgb(var(--player-color)/0.35)]"
                    : "border-foreground/15 bg-card/70 text-muted-foreground hover:border-[rgb(var(--player-color)/0.4)] hover:bg-card hover:text-foreground dark:border-border/70 dark:bg-background/50 dark:hover:bg-muted/60",
              )}
            >
              {reason && (
                <TriangleAlert
                  className="absolute top-1.5 right-1.5 size-4 text-amber-500 dark:text-amber-400"
                  aria-hidden="true"
                />
              )}
              <span className="flex flex-col items-center justify-center gap-1.5">
                <Icon
                  className={cn(
                    "size-5 shrink-0 transition-colors duration-200",
                    active && "text-[rgb(var(--player-color))]",
                  )}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold">{shortLabel}</span>
              </span>
            </button>
          );
        })}
      </div>
      {explainedReason && (
        <div
          id={reasonId}
          role="status"
          className="pointer-events-none absolute inset-x-0 top-full z-10 mt-1.5 rounded-lg border border-border/60 bg-card/95 px-3 py-1.5 text-center text-xs leading-snug text-muted-foreground shadow-sm"
        >
          {explainedReason}
        </div>
      )}
    </div>
  );
}
