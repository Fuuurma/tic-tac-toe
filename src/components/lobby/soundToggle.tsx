import { useState } from "react";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { loadPreferences, savePreferences } from "@/lib/preferences";

const OPTIONS: readonly { value: boolean; labelKey: StringKey }[] = [
  { value: true, labelKey: "sound.on" },
  { value: false, labelKey: "sound.off" },
];

export function SoundToggle({ className }: { className?: string }) {
  useStrings();
  const [enabled, setEnabled] = useState(() => loadPreferences().sound !== false);

  const choose = (value: boolean) => {
    setEnabled(value);
    savePreferences({ sound: value });
  };

  return (
    <div
      role="group"
      aria-label={t("settings.sound")}
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border border-border/70 bg-background/50 p-1 text-sm",
        className,
      )}
    >
      {OPTIONS.map(({ value, labelKey }) => {
        const active = enabled === value;
        return (
          <button
            key={labelKey}
            type="button"
            aria-pressed={active}
            onClick={() => choose(value)}
            className={cn(
              "inline-flex items-center justify-center rounded-md px-3 py-2 font-bold transition max-sm:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              active
                ? "bg-[rgb(var(--player-color)/0.15)] text-foreground shadow-sm ring-1 ring-[rgb(var(--player-color)/0.35)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(labelKey)}
          </button>
        );
      })}
    </div>
  );
}
