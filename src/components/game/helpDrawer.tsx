import { Clock, Grid3x3, Keyboard, Move, RotateCcw, Trophy, ArrowRightLeft } from "lucide-react";
import { GameVariants, type GameVariant } from "@/game/constants";
import { Sheet } from "@/components/ui/sheet";
import { useStrings } from "@/i18n/language";

interface HelpDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  inline?: boolean;
  variant: GameVariant;
  turnDurationMs?: number | null;
  /** Offered where leaving the screen costs nothing (the lobby), never mid-game. */
  onReplayTutorial?: () => void;
}

const RULES = {
  [GameVariants.VANISH]: { Icon: Grid3x3, titleKey: "help.tip1.title", bodyKey: "help.tip1.body" },
  [GameVariants.MOVE]: { Icon: Move, titleKey: "help.tip6.title", bodyKey: "help.tip6.body" },
  [GameVariants.SLIDE]: { Icon: ArrowRightLeft, titleKey: "help.tip7.title", bodyKey: "help.tip7.body" },
} as const;

export function HelpDrawer({ isOpen, onClose, inline = false, variant, turnDurationMs, onReplayTutorial }: HelpDrawerProps) {
  const { t } = useStrings();
  const tips = [
    { Icon: Trophy, titleKey: "help.tip3.title", bodyKey: "help.tip3.body" },
    RULES[variant],
    { Icon: Clock, titleKey: "help.tip5.title", bodyKey: "help.tip5.body" },
    { Icon: Keyboard, titleKey: "help.tip4.title", bodyKey: "help.tip4.body" },
  ] as const;
  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      inline={inline}
      size="auto"
      title={t("help.title")}
      closeLabel={t("help.close")}
      bodyClassName="sm:pb-5"
      // Phone: a 75%-height bottom sheet, never full-screen, so the game
      // stays visible behind the rules. tailwind-merge keeps this cap over
      // the auto size's own max-h.
      className="max-sm:max-h-[75dvh]"
      footer={
        onReplayTutorial && variant === GameVariants.VANISH ? (
          <button
            type="button"
            onClick={onReplayTutorial}
            className="glass-interactive flex h-12 w-full shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-semibold"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            {t("help.replay")}
          </button>
        ) : undefined
      }
    >
      <ul className="flex flex-col gap-4">
        {tips.map(({ Icon, titleKey, bodyKey }) => (
          <li key={titleKey} className="flex gap-3.5">
            <span
              aria-hidden="true"
              className="glass-cell flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground"
            >
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold text-foreground">{t(titleKey)}</p>
              <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                {bodyKey === "help.tip5.body"
                  ? turnDurationMs === null
                    ? t("help.tip5.body.off")
                    : t("help.tip5.body", { seconds: (turnDurationMs ?? 10_000) / 1000 })
                  : t(bodyKey)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
