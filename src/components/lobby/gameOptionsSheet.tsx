import { useState } from "react";
import { GameVariants, TURN_DURATION_OPTIONS, type GameVariant } from "@/game/constants";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { pickerTileClass } from "@/lib/pickerClasses";
import { cn } from "@/lib/utils";
import { t, useStrings } from "@/i18n/language";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { RulesPicker } from "./rulesPicker";
import { RulePractice, type PracticeVariant } from "./rulePractice";
import { ChevronRight, Dumbbell } from "lucide-react";

const clockShortLabel = (value: number | null): string =>
  value === null ? t("timer.off") : `${value / 1000}s`;

const practiceRuleLabel = (variant: PracticeVariant): string =>
  variant === GameVariants.MOVE ? t("variant.move") : t("variant.slide");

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
  const [practiceVariant, setPracticeVariant] = useState<PracticeVariant | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPracticeVariant(null);
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("lobby.gameOptions")}
      size="auto"
      footer={
        practiceVariant ? (
          <Button
            type="button"
            variant="glass"
            className="w-full"
            onClick={() => setPracticeVariant(null)}
          >
            {t("practice.back")}
          </Button>
        ) : undefined
      }
    >
      {practiceVariant ? (
        <RulePractice variant={practiceVariant} />
      ) : (
        <div className="flex flex-col gap-4 px-4 pb-4">
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">{t("variant.group")}</p>
            <RulesPicker selectedVariant={selectedVariant} onVariantChange={onVariantChange} />
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">{t("timer.group")}</p>
            <ClockSegments
              selectedDuration={selectedDuration}
              allowOff={allowOff}
              onDurationChange={onDurationChange}
            />
          </div>
          {(selectedVariant === GameVariants.MOVE || selectedVariant === GameVariants.SLIDE) && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t("practice.group")}</p>
              <button
                type="button"
                onClick={() => setPracticeVariant(selectedVariant)}
                className="glass-interactive flex w-full items-center gap-3 rounded-xl border border-black/10 px-4 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 dark:border-white/10"
              >
                <Dumbbell className="size-5 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-sm font-semibold">
                  {t("practice.action", { variant: practiceRuleLabel(selectedVariant) })}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
