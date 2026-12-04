import { TURN_DURATION_OPTIONS } from "@/game/constants";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { pickerTileClass } from "@/lib/pickerClasses";
import { cn } from "@/lib/utils";
import { t, useStrings } from "@/i18n/language";

interface TimerPickerProps {
  selectedDuration: number | null;
  onDurationChange: (duration: number | null) => void;
  allowOff?: boolean;
}

type TimerOption = number | null;

const OPTIONS: TimerOption[] = [...TURN_DURATION_OPTIONS, null];

const timerLabel = (value: TimerOption): string =>
  value === null
    ? t("timer.off")
    : value === 5_000
      ? t("timer.5")
      : value === 20_000
        ? t("timer.20")
        : t("timer.10");

const timerDescription = (value: TimerOption): string =>
  value === null
    ? t("timer.off.desc")
    : value === 5_000
      ? t("timer.5.desc")
      : value === 20_000
        ? t("timer.20.desc")
        : t("timer.10.desc");

export function TimerPicker({ selectedDuration, onDurationChange, allowOff = false }: TimerPickerProps) {
  useStrings();
  const options = allowOff ? OPTIONS : OPTIONS.filter((value) => value !== null);
  return (
    <div
      role="radiogroup"
      aria-label={t("timer.group")}
      className="grid grid-cols-2 gap-2"
      onKeyDown={handleRadioGroupKeyDown}
    >
      {options.map((value) => {
        const active = selectedDuration === value;
        return (
          <button
            key={value === null ? "off" : value}
            type="button"
            role="radio"
            aria-label={timerLabel(value)}
            aria-checked={active}
            data-state={active ? "active" : "inactive"}
            tabIndex={active ? 0 : -1}
            onClick={() => onDurationChange(value)}
            className={cn(
              "flex min-h-14 flex-col items-start justify-center gap-0.5 rounded-lg border px-3.5 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
              pickerTileClass(active, "strong"),
            )}
          >
            <span className="text-sm font-semibold">{timerLabel(value)}</span>
            <span className="text-xs leading-snug text-muted-foreground">
              {timerDescription(value)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
