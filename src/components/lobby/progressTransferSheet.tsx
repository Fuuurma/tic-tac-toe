import { useId, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Confirm } from "@/components/game/confirm";
import { Button } from "@/components/ui/button";
import { t, useStrings } from "@/i18n/language";
import { getBrowserStorage } from "@/lib/storage";
import { getOrCreateGuestIdentity } from "@/lib/identity";
import {
  applyProgressRestore,
  createProgressBackup,
  parseProgressBackup,
  planProgressRestore,
  type ProgressBackup,
} from "@/lib/progressBackup";
import { cn } from "@/lib/utils";

type CopyStatus = "idle" | "copied" | "failed";
type RestoreStatus = "idle" | "invalid" | "failed";

async function copyWithClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      return false;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function reloadPage() {
  window.location.reload();
}

export function ProgressTransferSheet({
  open,
  onClose,
  title,
  copyText = copyWithClipboard,
  onRestored = reloadPage,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  copyText?: (text: string) => Promise<boolean>;
  onRestored?: (count: number) => void;
}) {
  useStrings();
  const importId = useId();
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  const [importCode, setImportCode] = useState("");
  const [pending, setPending] = useState<ProgressBackup | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<RestoreStatus>("idle");
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setCopyStatus("idle");
      setImportCode("");
      setPending(null);
      setRestoreStatus("idle");
    }
  }

  const storage = getBrowserStorage();
  const exportCode = storage ? createProgressBackup(storage) : null;

  const handleCopy = async () => {
    if (exportCode === null) return;
    setCopyStatus((await copyText(exportCode)) ? "copied" : "failed");
  };

  const handleRestore = () => {
    const backup = parseProgressBackup(importCode);
    if (!backup) {
      setPending(null);
      setRestoreStatus("invalid");
      return;
    }
    setRestoreStatus("idle");
    setPending(backup);
  };

  const handleConfirm = () => {
    if (!pending) return;
    const plan = planProgressRestore(
      pending,
      getOrCreateGuestIdentity().guestId,
    );
    const target = getBrowserStorage();
    const applied = target !== null && applyProgressRestore(target, plan);
    setPending(null);
    if (applied) {
      onRestored(plan.writes.length);
    } else {
      setRestoreStatus("failed");
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={title}
        size="auto"
      >
        {open && (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-2">
              <h3 className="m-0 text-xs font-semibold text-muted-foreground">
                {t("settings.transferExportTitle")}
              </h3>
              <p className="text-sm text-muted-foreground">
                {t("settings.transferExportHint")}
              </p>
              {exportCode !== null ? (
                <>
                  <code
                    aria-label={t("settings.transferCodeLabel")}
                    className="block max-h-40 select-all overflow-y-auto rounded-lg border border-border bg-background px-3 py-2 font-mono text-[11px] leading-relaxed break-all text-foreground"
                  >
                    {exportCode}
                  </code>
                  <Button
                    variant="glass"
                    className="w-full"
                    onClick={() => void handleCopy()}
                  >
                    {t("settings.transferCopy")}
                  </Button>
                  <p
                    role="status"
                    aria-live="polite"
                    className={cn(
                      "min-h-5 text-xs",
                      copyStatus === "failed"
                        ? "text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {copyStatus === "copied"
                      ? t("settings.transferCopied")
                      : copyStatus === "failed"
                        ? t("settings.transferCopyFailed")
                        : ""}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("settings.transferUnavailable")}
                </p>
              )}
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="m-0 text-xs font-semibold text-muted-foreground">
                {t("settings.transferImportTitle")}
              </h3>
              <p className="text-sm text-muted-foreground">
                {t("settings.transferImportHint")}
              </p>
              <label
                htmlFor={importId}
                className="text-sm font-semibold text-foreground"
              >
                {t("settings.transferImportLabel")}
              </label>
              <textarea
                id={importId}
                value={importCode}
                onChange={(event) => {
                  setImportCode(event.target.value);
                  setRestoreStatus("idle");
                }}
                rows={3}
                spellCheck={false}
                autoComplete="off"
                className="min-h-24 w-full resize-y rounded-md border border-border bg-background px-2 py-2 font-mono text-base text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none sm:text-sm"
              />
              <Button
                size="lg"
                className="w-full"
                onClick={handleRestore}
              >
                {t("settings.transferRestore")}
              </Button>
              {restoreStatus === "invalid" && (
                <p role="alert" className="text-sm text-destructive">
                  {t("settings.transferInvalid")}
                </p>
              )}
              {restoreStatus === "failed" && (
                <p role="alert" className="text-sm text-destructive">
                  {t("settings.transferFailed")}
                </p>
              )}
            </section>
          </div>
        )}
      </Sheet>
      <Confirm
        isOpen={pending !== null}
        title={t("settings.transferConfirmTitle")}
        description={t("settings.transferConfirmBody")}
        destructive
        onConfirm={handleConfirm}
        onCancel={() => setPending(null)}
      />
    </>
  );
}
