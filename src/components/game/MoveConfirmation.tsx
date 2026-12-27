import { t, useStrings } from "@/i18n/language";
import { MOVE_CONFIRM_KEYS } from "@/i18n/moveConfirmation";
import { cn } from "@/lib/utils";

interface MoveConfirmationProps {
  visible: boolean;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function MoveConfirmation({
  visible,
  enabled,
  onEnabledChange,
  pending,
  onConfirm,
  onCancel,
}: MoveConfirmationProps) {
  useStrings();
  if (!visible) return null;

  return (
    <div className="mx-auto w-full max-w-md max-sm:px-4">
      <div className="mx-auto mt-2 flex w-full max-w-[var(--board-max)] flex-col gap-2">
        {pending ? (
          <div
            role="status"
            aria-live="polite"
            className="glass-well flex flex-col gap-2 rounded-xl border border-black/10 px-3 py-2.5 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm font-medium text-foreground">
              {t(MOVE_CONFIRM_KEYS.pending)}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="glass-interactive inline-flex min-h-11 items-center justify-center rounded-lg border border-black/10 px-3 py-2 text-sm font-medium whitespace-nowrap transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-white/10"
              >
                {t(MOVE_CONFIRM_KEYS.cancel)}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="glass-interactive inline-flex min-h-11 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 px-3 py-2 text-sm font-semibold whitespace-nowrap text-foreground transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {t(MOVE_CONFIRM_KEYS.confirm)}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={t(MOVE_CONFIRM_KEYS.toggle)}
            onClick={() => onEnabledChange(!enabled)}
            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 text-left transition-colors duration-200 hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:hover:bg-white/10"
          >
            <span className="min-w-0">
              <span className="block text-xs font-medium text-foreground">
                {t(MOVE_CONFIRM_KEYS.toggle)}
              </span>
              <span className="block text-[11px] leading-snug text-muted-foreground">
                {t(MOVE_CONFIRM_KEYS.toggleHint)}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-all duration-200",
                enabled
                  ? "border-primary/50 bg-primary/20"
                  : "border-black/10 bg-black/5 dark:border-white/15 dark:bg-white/10",
              )}
            >
              <span
                className={cn(
                  "inline-block size-5 rounded-full bg-foreground shadow-sm transition-transform duration-200",
                  enabled ? "translate-x-6" : "translate-x-1",
                )}
              />
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
