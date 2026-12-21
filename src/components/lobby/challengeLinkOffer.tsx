import { Puzzle, TriangleAlert } from "lucide-react";
import type { GameState } from "@/game/logic";
import type { ChallengeLink } from "@/lib/challengeLink";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { t, useStrings } from "@/i18n/language";

interface ChallengeLinkOfferProps {
  link: ChallengeLink;
  onPlay: (state: GameState) => void;
}

export function ChallengeLinkOffer({ link, onPlay }: ChallengeLinkOfferProps) {
  useStrings();
  if (link.kind === "absent") return null;

  if (link.kind === "invalid") {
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
            <p className="text-sm font-semibold">{t("puzzleOffer.invalidTitle")}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("puzzleOffer.invalidBody")}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card
      variant="glass"
      className="mx-3 mt-3 rounded-2xl px-4 py-3 sm:mx-0"
    >
      <div className="flex items-start gap-3">
        <Puzzle
          className="mt-0.5 size-5 shrink-0 text-amber-500"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{t("puzzleOffer.title")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("puzzleOffer.body")}
          </p>
        </div>
      </div>
      <Button className="mt-3 w-full" onClick={() => onPlay(link.state)}>
        {t("puzzleOffer.play")}
      </Button>
    </Card>
  );
}
