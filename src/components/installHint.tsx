import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IosInstallGuidance } from "@/components/lobby/installGuidance";
import { useStrings } from "@/i18n/language";
import {
  installOfferHandled,
  isIosPlatform,
  isStandaloneDisplay,
  markInstallOfferHandled,
  useInstallPrompt,
} from "@/lib/installPrompt";

export function InstallHint({ roundFinished }: { roundFinished: boolean }) {
  const { state, promptInstall } = useInstallPrompt();
  const { t } = useStrings();
  const [dismissed, setDismissed] = useState(false);
  const [handled, setHandled] = useState<boolean | null>(null);

  if (roundFinished && handled === null) {
    setHandled(installOfferHandled());
  } else if (!roundFinished && handled !== null) {
    setHandled(null);
  }

  const iosGuidance =
    state === "unavailable" && isIosPlatform() && !isStandaloneDisplay();
  const canOffer = state === "available" || iosGuidance;
  const visible = roundFinished && handled === false && !dismissed && canOffer;

  useEffect(() => {
    if (visible) markInstallOfferHandled();
  }, [visible]);

  if (!visible) return null;

  const dismiss = () => {
    markInstallOfferHandled();
    setDismissed(true);
  };

  return (
    <div
      role="status"
      className="glass animate-pop-in rounded-2xl max-sm:order-4 max-sm:mx-4"
    >
      {state === "available" ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
          <Download
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <p className="min-w-0 flex-1 basis-52 text-sm text-foreground">
            {t("install.hint.body")}
          </p>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="glass"
              onClick={() => void promptInstall()}
            >
              {t("settings.installApp")}
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              {t("install.hint.dismiss")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="px-4 pb-3 pt-1">
          <IosInstallGuidance />
          <div className="mt-2 flex justify-end">
            <Button size="sm" variant="ghost" onClick={dismiss}>
              {t("install.hint.dismiss")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
