import { Clock, Pencil, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t, useStrings } from "@/i18n/language";
import type { Profile } from "./profileStep";
import { ctaStyle } from "@/lib/ctaStyle";
import { StepShell } from "./stepShell";
import { COLOR_BG_CLASSES, COLOR_MARK_TEXT, COLOR_RGB } from "@/game/constants";
import { SymbolShapeRenderer } from "@/components/game/symbolShapeRenderer";
import { cn } from "@/lib/utils";
import type { PlayerSettings } from "@/components/lobby/lobbyForm";

function PlayerSummaryCard({
  settings,
  onEdit,
}: {
  settings: PlayerSettings;
  onEdit?: () => void;
}) {
  const colorBg = COLOR_BG_CLASSES[settings.color];
  const shape = settings.playerShape;
  const content = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-xl shadow-md",
          COLOR_MARK_TEXT[settings.color],
          colorBg,
        )}
      >
        <SymbolShapeRenderer shape={shape} strokeWidth={8} className="h-6 w-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-bold text-foreground">
          {settings.displayName || t("settings.youFallback")}
        </span>
      </span>
      {onEdit && <Pencil className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />}
    </>
  );

  if (!onEdit) {
    return (
      <div
        className="glass flex w-full items-center gap-3.5 rounded-xl px-4 py-3.5"
        style={{ "--glass-sweep-color": COLOR_RGB[settings.color] } as React.CSSProperties}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={t("settings.editPlayer")}
      className="glass-interactive flex w-full items-center gap-3.5 rounded-xl px-4 py-3.5 text-left"
      style={{ "--glass-sweep-color": COLOR_RGB[settings.color] } as React.CSSProperties}
    >
      {content}
    </button>
  );
}

export function ReadyStep({ profile, onStart }: { profile: Profile; onStart: () => void }) {
  const { t } = useStrings();
  return (
    <StepShell
      color={profile.color}
      title={t("ob.ready.title", { name: profile.displayName })}
      progress={{ current: 3, total: 3 }}
      focusTitle
      contentClassName="gap-5"
      footer={
        <Button
          type="button"
          size="lg"
          variant="glass"
          onClick={onStart}
          className="h-12 w-full text-base font-bold sm:h-14"
          style={ctaStyle(profile.color)}
        >
          <Play className="h-5 w-5" aria-hidden="true" />
          {t("ob.ready.start")}
        </Button>
      }
    >
      <PlayerSummaryCard
        settings={{
          displayName: profile.displayName,
          color: profile.color,
          playerShape: profile.shape,
        }}
      />
      <div className="flex items-start gap-2.5 px-1">
        <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">{t("ob.ready.fact1.title")}.</span>{" "}
          {t("ob.ready.fact1.body")}
        </p>
      </div>
    </StepShell>
  );
}
