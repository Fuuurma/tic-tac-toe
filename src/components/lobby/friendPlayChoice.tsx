import { Link2, Users } from "lucide-react";
import { t, useStrings } from "@/i18n/language";

const choiceRowClass =
  "glass-interactive flex min-h-11 w-full items-center gap-3 rounded-xl border border-black/10 px-4 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 dark:border-white/10";

interface FriendPlayChoiceProps {
  onSameDevice: () => void;
  onCreateInvite: () => void;
  createInviteReason: string | null;
}

export function FriendPlayChoice({
  onSameDevice,
  onCreateInvite,
  createInviteReason,
}: FriendPlayChoiceProps) {
  useStrings();
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={onSameDevice} className={choiceRowClass}>
        <Users className="size-5 shrink-0 text-amber-500" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm font-semibold">
          {t("lobby.sameDevice")}
        </span>
      </button>
      {createInviteReason ? (
        <p role="status" className="px-1 text-sm text-muted-foreground">
          {createInviteReason}
        </p>
      ) : (
        <button
          type="button"
          onClick={onCreateInvite}
          className={choiceRowClass}
        >
          <Link2 className="size-5 shrink-0 text-amber-500" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-sm font-semibold">
            {t("lobby.createInvite")}
          </span>
        </button>
      )}
    </div>
  );
}
