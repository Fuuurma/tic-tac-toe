import { Clock, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStrings } from "@/i18n/language";
import { PlayerSummaryCard } from "@/components/lobby/playerSettingsSheet";
import type { Profile } from "./profileStep";
import { ctaStyle } from "@/lib/ctaStyle";
import { StepShell } from "./stepShell";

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
