import { useEffect, useRef, useState } from "react";
import type { GameVariant } from "@/game/constants";
import { GameVariants } from "@/game/constants";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { pickerTileClass } from "@/lib/pickerClasses";
import { cn } from "@/lib/utils";
import { t, useStrings } from "@/i18n/language";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { RulesPicker } from "./rulesPicker";
import { RulePractice } from "./rulePractice";
import { TURN_DURATION_OPTIONS } from "@/game/constants";
import { ChevronRight, Dumbbell } from "lucide-react";

const clockShortLabel = (value: number | null): string =>
  value === null ? t("timer.off") : `${value / 1000}s`;

export function GameOptionsSummary({
  variantLabel,
  turnDurationMs,
  onOpen,
}: {
  variantLabel: string;
  turnDurationMs: number | null;
  onOpen: () => void;
}) {
  useStrings();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("lobby.gameOptions")}
      className="glass-interactive flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs text-muted-foreground">{t("lobby.rulesClock")}</span>
        <span className="truncate text-sm font-semibold text-foreground">
          {variantLabel}
          <span aria-hidden="true"> · </span>
          {clockShortLabel(turnDurationMs)}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
    </button>
  );
}

function ClockSegments({
  selectedDuration,
  allowOff,
  onDurationChange,
}: {
  selectedDuration: number | null;
  onDurationChange: (duration: number | null) => void;
  allowOff: boolean;
}) {
  const options: (number | null)[] = allowOff
    ? [...TURN_DURATION_OPTIONS, null]
    : [...TURN_DURATION_OPTIONS];
  return (
    <div
      role="radiogroup"
      aria-label={t("timer.group")}
      className="grid grid-cols-4 gap-1.5"
      onKeyDown={handleRadioGroupKeyDown}
    >
      {options.map((value) => {
        const active = selectedDuration === value;
        return (
          <button
            key={value === null ? "off" : value}
            type="button"
            role="radio"
            aria-label={
              value === null ? t("timer.off") : t(`timer.${value / 1000}` as "timer.5")
            }
            aria-checked={active}
            data-state={active ? "active" : "inactive"}
            tabIndex={active ? 0 : -1}
            onClick={() => onDurationChange(value)}
            className={cn(
              "flex min-h-11 items-center justify-center rounded-lg border px-2 py-2 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
              pickerTileClass(active, "strong"),
            )}
          >
            {clockShortLabel(value)}
          </button>
        );
      })}
    </div>
  );
}

const practiceRuleLabel = (variant: GameVariant): string =>
  variant === GameVariants.MOVE ? t("variant.move") : t("variant.slide");

export function GameOptionsSheet({
  open,
  onClose,
  selectedVariant,
  onVariantChange,
  selectedDuration,
  allowOff,
  onDurationChange,
}: {
  open: boolean;
  onClose: () => void;
  selectedVariant: GameVariant;
  onVariantChange: (variant: GameVariant) => void;
  selectedDuration: number | null;
  allowOff: boolean;
  onDurationChange: (duration: number | null) => void;
}) {
  useStrings();
  const [practiceVariant, setPracticeVariant] = useState<GameVariant | null>(null);
  const practiceButtonRef = useRef<HTMLButtonElement>(null);
  const practiceWasOpen = useRef(false);
  const canPractice =
    selectedVariant === GameVariants.MOVE || selectedVariant === GameVariants.SLIDE;

  useEffect(() => {
    const wasOpen = practiceWasOpen.current;
    practiceWasOpen.current = practiceVariant !== null;
    if (wasOpen && practiceVariant === null && open) {
      practiceButtonRef.current?.focus();
    }
  }, [practiceVariant, open]);

  return (
    <Sheet
      open={open}
      onClose={() => {
        setPracticeVariant(null);
        onClose();
      }}
      title={t("lobby.gameOptions")}
      size="auto"
    >
      <div className="flex flex-col gap-4 px-4 pb-4">
        {practiceVariant !== null ? (
          <RulePractice variant={practiceVariant} onExit={() => setPracticeVariant(null)} />
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t("variant.group")}</p>
              <RulesPicker selectedVariant={selectedVariant} onVariantChange={onVariantChange} />
            </div>
            {canPractice && (
              <Button
                ref={practiceButtonRef}
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setPracticeVariant(selectedVariant)}
              >
                <Dumbbell className="size-4" aria-hidden="true" />
                {t("practice.action", { rule: practiceRuleLabel(selectedVariant) })}
              </Button>
            )}
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t("timer.group")}</p>
              <ClockSegments
                selectedDuration={selectedDuration}
                allowOff={allowOff}
                onDurationChange={onDurationChange}
              />
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
