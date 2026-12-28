import { TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { t, useStrings } from "@/i18n/language";

export function ReplayLinkNotice() {
  useStrings();
  return (
    <Card
      variant="glass"
      role="status"
      className="mx-3 mt-3 rounded-2xl px-4 py-3 sm:mx-0"
    >
      <div className="flex items-start gap-3">
        <TriangleAlert
          className="mt-0.5 size-5 shrink-0 text-amber-500"
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{t("replay.invalidTitle")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("replay.invalidBody")}
          </p>
        </div>
      </div>
    </Card>
  );
}
