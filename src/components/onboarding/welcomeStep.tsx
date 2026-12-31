import { Play } from "lucide-react";
import { Color } from "@/game/constants";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/lobby/languageSwitcher";
import { useStrings } from "@/i18n/language";
import { ctaStyle } from "@/lib/ctaStyle";
import { StepShell } from "./stepShell";
import { VanishDemo } from "./vanishDemo";

export function WelcomeStep({
  onStart,
  onSkip,
}: {
  onStart: () => void;
  onSkip: () => void;
}) {
  const { t } = useStrings();
  return (
    <StepShell
      hero
      heroAction={
        <>
          {/* First-run visitors choose their language before reading a word. */}
          <LanguageSwitcher size="sm" variant="flags" />
        </>
      }
      aside={<VanishDemo />}
      color={Color.BLUE}
      title={t("ob.welcome.title")}
      contentClassName="items-center justify-center gap-6 text-center"
      footer={
        <>
          <Button
            type="button"
            size="lg"
            variant="glass"
            onClick={onStart}
            className="h-12 w-full text-base font-bold sm:h-14"
            style={ctaStyle(Color.BLUE)}
          >
            <Play className="h-5 w-5" aria-hidden="true" />
            {t("ob.welcome.start")}
          </Button>
          <button
            type="button"
            onClick={onSkip}
            className="h-11 rounded-lg text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {t("ob.welcome.skip")}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-2.5 lg:col-start-2 lg:row-start-2 lg:gap-4 lg:self-center lg:py-8 lg:text-left">
        <h1 className="text-balance text-3xl font-extrabold tracking-tight lg:text-5xl">
          {t("ob.welcome.headline")}
        </h1>
        <p className="text-pretty text-base leading-relaxed text-muted-foreground lg:text-lg">
          {t("ob.welcome.body")}
        </p>
      </div>
    </StepShell>
  );
}
