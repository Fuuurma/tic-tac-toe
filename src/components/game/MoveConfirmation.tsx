import { Button } from "@/components/ui/button";
import { t, useStrings } from "@/i18n/language";
import { MOVE_CONFIRM_KEYS } from "@/i18n/moveConfirmation";

interface MoveConfirmationProps {
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function MoveConfirmation({ pending, onConfirm, onCancel }: MoveConfirmationProps) {
  useStrings();
  if (!pending) return null;

  return (
    <div className="mt-2 grid w-full max-w-md grid-cols-2 gap-2 max-sm:px-4">
      <span className="sr-only" role="status">{t(MOVE_CONFIRM_KEYS.pending)}</span>
      <Button variant="glass" onClick={onCancel}>{t(MOVE_CONFIRM_KEYS.cancel)}</Button>
      <Button onClick={onConfirm}>{t(MOVE_CONFIRM_KEYS.confirm)}</Button>
    </div>
  );
}
