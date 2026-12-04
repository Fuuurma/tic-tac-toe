import { GameVariants, type GameVariant } from "@/game/constants";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { pickerTileClass } from "@/lib/pickerClasses";
import { cn } from "@/lib/utils";
import { t, useStrings } from "@/i18n/language";

interface RulesPickerProps {
  selectedVariant: GameVariant;
  onVariantChange: (variant: GameVariant) => void;
}

const VARIANTS: GameVariant[] = [GameVariants.VANISH, GameVariants.MOVE, GameVariants.SLIDE];

const variantLabel = (variant: GameVariant): string => {
  if (variant === GameVariants.MOVE) return t("variant.move");
  if (variant === GameVariants.SLIDE) return t("variant.slide");
  return t("variant.vanish");
};

const variantDescription = (variant: GameVariant): string => {
  if (variant === GameVariants.MOVE) return t("variant.move.desc");
  if (variant === GameVariants.SLIDE) return t("variant.slide.desc");
  return t("variant.vanish.desc");
};

export function RulesPicker({ selectedVariant, onVariantChange }: RulesPickerProps) {
  useStrings();
  return (
    <div
      role="radiogroup"
      aria-label={t("variant.group")}
      className="grid grid-cols-1 min-[400px]:grid-cols-3 gap-2"
      onKeyDown={handleRadioGroupKeyDown}
    >
      {VARIANTS.map((value) => {
        const active = selectedVariant === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-label={variantLabel(value)}
            aria-checked={active}
            data-state={active ? "active" : "inactive"}
            tabIndex={active ? 0 : -1}
            onClick={() => onVariantChange(value)}
            className={cn(
              "flex min-h-14 flex-col items-start justify-center gap-0.5 rounded-lg border px-3.5 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
              pickerTileClass(active, "strong"),
            )}
          >
            <span className="text-sm font-semibold">{variantLabel(value)}</span>
            <span className="text-xs leading-snug text-muted-foreground">
              {variantDescription(value)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
