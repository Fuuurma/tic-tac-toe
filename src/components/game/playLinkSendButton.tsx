import { useEffect, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { COPY_FLASH_MS } from "@/game/constants";
import { variantOf, type GameState, type Move } from "@/game/logic";
import { t, useStrings } from "@/i18n/language";
import { buildPlayUrl, encodeMoveLink } from "@/lib/moveLink";
import { recordUsage } from "@/lib/usageCounter";
import { copyLink } from "../challengeShareButton";
import { Button } from "../ui/button";

interface PlayLinkSendButtonProps {
  state: GameState;
  moves: readonly Move[];
  className: string;
}

export function PlayLinkSendButton({ state, moves, className }: PlayLinkSendButtonProps) {
  useStrings();
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status !== "copied") return;
    const timer = window.setTimeout(() => setStatus("idle"), COPY_FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function send() {
    if (status === "copying") return;
    setStatus("copying");
    const link = buildPlayUrl(
      `${window.location.origin}${window.location.pathname}`,
      encodeMoveLink(variantOf(state), moves),
    );
    const copied = await copyLink(link);
    setStatus(copied ? "copied" : "failed");
    if (copied) recordUsage("play_link_sent");
  }

  const Icon = status === "copied" ? Check : Link2;
  return (
    <>
      <Button
        variant="glass"
        size="sm"
        className={className}
        aria-label={t("playSend.action")}
        title={t("playSend.action")}
        aria-busy={status === "copying"}
        onClick={send}
      >
        <Icon className="size-4 max-sm:size-5" aria-hidden="true" />
        <span className="text-xs font-medium leading-none sm:hidden">{t("playSend.short")}</span>
      </Button>
      <span
        role="status"
        className="pointer-events-none absolute right-0 bottom-full z-30 rounded-lg bg-foreground px-3 py-1 text-sm text-background empty:hidden max-sm:right-4"
      >
        {status === "copied" && t("playSend.copied")}
        {status === "failed" && t("playSend.failed")}
      </span>
    </>
  );
}
