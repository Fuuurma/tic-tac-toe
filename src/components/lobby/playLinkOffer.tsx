import { useState } from "react";
import { TriangleAlert, Users } from "lucide-react";
import { GameVariants, type GameVariant } from "@/game/constants";
import { moveLinkFromSearch, type MoveLink } from "@/lib/moveLink";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";

type PlayLinkOfferState =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "ready"; link: MoveLink };

const readPlayLinkOffer = (): PlayLinkOfferState => {
  if (typeof window === "undefined") return { kind: "absent" };
  const search = window.location.search;
  if (!new URLSearchParams(search).has("play")) return { kind: "absent" };
  const link = moveLinkFromSearch(search);
  return link === null ? { kind: "invalid" } : { kind: "ready", link };
};

const VARIANT_LABEL_KEY: Record<GameVariant, StringKey> = {
  [GameVariants.VANISH]: "variant.vanish",
  [GameVariants.MOVE]: "variant.move",
  [GameVariants.SLIDE]: "variant.slide",
};

interface PlayLinkOfferProps {
  onPlay: (link: MoveLink) => void;
}

export function PlayLinkOffer({ onPlay }: PlayLinkOfferProps) {
  useStrings();
  const [offer] = useState<PlayLinkOfferState>(readPlayLinkOffer);
  if (offer.kind === "absent") return null;

  if (offer.kind === "invalid") {
    return (
      <Card
        variant="glass"
        role="status"
        className="w-full rounded-2xl px-4 py-3"
      >
        <div className="flex items-start gap-3">
          <TriangleAlert
            className="mt-0.5 size-5 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {t("playOffer.invalidTitle")}
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {t("playOffer.invalidBody")}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const { link } = offer;
  return (
    <Card variant="glass" className="w-full rounded-2xl px-4 py-3">
      <div className="flex items-start gap-3">
        <Users
          className="mt-0.5 size-5 shrink-0 text-amber-500"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{t("playOffer.title")}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("playOffer.body", {
              variant: t(VARIANT_LABEL_KEY[link.variant]),
              side: link.state.currentPlayer,
            })}
          </p>
        </div>
      </div>
      <Button size="lg" className="mt-3 w-full" onClick={() => onPlay(link)}>
        {t("playOffer.play")}
      </Button>
    </Card>
  );
}
