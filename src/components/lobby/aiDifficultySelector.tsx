import { useEffect, useId, useRef, useState } from "react";
import {
  AI_Difficulty,
  GameVariants,
  type AI_Difficulty as AI_DifficultyType,
} from "@/game/constants";
import { warmUpSolver } from "@/game/ai";
import { getDifficultyLabel, t, useStrings } from "@/i18n/language";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { cn } from "@/lib/utils";
import { Bot, Check } from "lucide-react";
import {
  PickerDisclosureRoot,
  PickerPanel,
  PickerTrigger,
} from "./pickerDisclosure";
import { useDismissOnOutsidePress } from "@/hooks/useDismissOnOutsidePress";
import { pickerTileClass } from "@/lib/pickerClasses";

interface AI_DifficultySelectorProps {
  selectedDifficulty: AI_DifficultyType;
  onDifficultyChange: (difficulty: AI_DifficultyType) => void;
}

const DIFFICULTIES: AI_DifficultyType[] = Object.values(AI_Difficulty);

/**
 * Desktop keeps the "Difficulty" dropdown. Phones drop the dropdown for an
 * always-visible three-segment control: fewer taps, and every level is visible.
 */
export function AI_DifficultySelector({
  selectedDifficulty,
  onDifficultyChange,
}: AI_DifficultySelectorProps) {
  // Subscribes so a language switch re-renders the segments.
  useStrings();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useDismissOnOutsidePress(rootRef, open, () => setOpen(false));

  useEffect(() => {
    if (selectedDifficulty !== AI_Difficulty.MASTER) return;
    const warm = () => {
      warmUpSolver(GameVariants.VANISH);
      warmUpSolver(GameVariants.MOVE);
      warmUpSolver(GameVariants.SLIDE);
    };
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(warm);
      return () => cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 0);
    return () => window.clearTimeout(id);
  }, [selectedDifficulty]);

  return (
    <PickerDisclosureRoot
      ref={rootRef}
      open={open}
      onEscape={() => {
        setOpen(false);
        triggerRef.current?.focus();
      }}
      className="flex flex-col gap-2"
    >
      <p className="text-sm font-semibold sm:hidden">{t("settings.difficulty")}</p>
      <PickerTrigger
        ref={triggerRef}
        open={open}
        controls={panelId}
        onToggle={() => setOpen((current) => !current)}
        label={t("settings.difficulty")}
        className="max-sm:hidden"
        preview={
          <Bot className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        }
        valueText={getDifficultyLabel(selectedDifficulty)}
      />
      <PickerPanel id={panelId} open={open} alwaysOpenOnMobile>
        <div
          role="radiogroup"
          aria-label={t("settings.aiDifficulty")}
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
          onKeyDown={handleRadioGroupKeyDown}
        >
          {DIFFICULTIES.map((value) => {
            const label = getDifficultyLabel(value);
            const active = selectedDifficulty === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-label={label}
                aria-checked={active}
                data-state={active ? "active" : "inactive"}
                tabIndex={active ? 0 : -1}
                onClick={() => onDifficultyChange(value)}
                className={cn(
                  "flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition max-sm:h-12 max-sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
                  pickerTileClass(active),
                )}
              >
                <span>{label}</span>
                {active && <Check className="size-3.5 text-[rgb(var(--player-color))]" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </PickerPanel>
      {selectedDifficulty === AI_Difficulty.MASTER && (
        <p className="text-xs text-muted-foreground">{t("difficulty.master.description")}</p>
      )}
    </PickerDisclosureRoot>
  );
}
