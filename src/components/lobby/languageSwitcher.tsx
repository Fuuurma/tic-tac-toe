import { t, useStrings } from "@/i18n/language";
import { cn } from "@/lib/utils";

/**
 * EN | ES segmented control. Labels stay in their own language either way
 * ("English" / "Español"), so the control is usable before you can read
 * anything else. Serves the welcome step; `size` only changes its footprint.
 */
export function LanguageSwitcher({
  size = "md",
  variant = "labels",
  className,
}: {
  size?: "sm" | "md";
  variant?: "labels" | "flags";
  className?: string;
}) {
  const { locale, setLocale } = useStrings();
  const flagOnly = variant === "flags";
  const options = [
    { value: "en", labelKey: "lang.english", Flag: EnglishFlag },
    { value: "es", labelKey: "lang.spanish", Flag: SpanishFlag },
  ] as const;
  return (
    <div
      role="group"
      aria-label={t("lang.label")}
      className={cn(
        "inline-flex items-center rounded-lg border border-border/70 bg-background/50",
        flagOnly ? "gap-0.5 p-0.5" : "gap-1 p-1",
        !flagOnly && (size === "sm" ? "text-xs" : "text-sm"),
        className,
      )}
    >
      {options.map(({ value, labelKey, Flag }) => {
        const active = locale === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={flagOnly ? t(labelKey) : undefined}
            aria-pressed={active}
            onClick={() => setLocale(value)}
            className={cn(
              "rounded-md font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              flagOnly &&
                (size === "sm"
                  ? "grid h-9 w-10 place-items-center max-sm:h-11 max-sm:w-11"
                  : "grid h-10 w-11 place-items-center max-sm:h-11"),
              !flagOnly && (size === "sm" ? "px-2.5 py-1.5" : "px-3.5 py-2 max-sm:min-h-11"),
              active
                ? "bg-[rgb(var(--player-color)/0.15)] text-foreground shadow-sm ring-1 ring-[rgb(var(--player-color)/0.35)]"
                : cn(
                    "text-muted-foreground hover:text-foreground",
                    flagOnly && "opacity-75 saturate-90 hover:opacity-100 hover:saturate-100 active:opacity-60",
                  ),
            )}
          >
            {flagOnly ? (
              <span className="block h-5 w-7 overflow-hidden rounded-[3px] ring-1 ring-black/15 dark:ring-white/20">
                <Flag />
              </span>
            ) : (
              t(labelKey)
            )}
          </button>
        );
      })}
    </div>
  );
}

function EnglishFlag() {
  return (
    <svg viewBox="0 0 24 16" className="block h-full w-full" aria-hidden="true">
      <rect width="24" height="16" fill="#012169" />
      <path d="M0 0l24 16M24 0L0 16" stroke="#ffffff" strokeWidth="3.2" />
      <path d="M0 0l24 16M24 0L0 16" stroke="#c8102e" strokeWidth="1.4" />
      <path d="M12 0v16M0 8h24" stroke="#ffffff" strokeWidth="5" />
      <path d="M12 0v16M0 8h24" stroke="#c8102e" strokeWidth="3" />
    </svg>
  );
}

function SpanishFlag() {
  return (
    <svg viewBox="0 0 24 16" className="block h-full w-full" aria-hidden="true">
      <rect width="24" height="16" fill="#aa151b" />
      <rect y="4" width="24" height="8" fill="#f1bf00" />
    </svg>
  );
}
