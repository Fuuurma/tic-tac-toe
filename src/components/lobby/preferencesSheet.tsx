import { useState, type ReactNode } from "react";
import { ChevronRight, Download, Settings2 } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Confirm } from "@/components/game/confirm";
import { LanguageSwitcher } from "./languageSwitcher";
import { SoundToggle } from "./soundToggle";
import { ThemeSegmented } from "./themeToggle";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";
import { resetStats } from "@/hooks/useGameStats";
import {
  isIosPlatform,
  isStandaloneDisplay,
  useInstallPrompt,
} from "@/lib/installPrompt";
import { IosInstallGuidance } from "./installGuidance";
import { ProgressTransferSheet } from "./progressTransferSheet";
import { PALETTE_THEMES, type PaletteThemeId } from "@/game/palette";
import { cn } from "@/lib/utils";
import {
  isPackUnlocked,
  readSelectedSupporterTheme,
  readSupporterEntitlement,
  writeSelectedSupporterTheme,
} from "@/lib/supporterPacks";
import { flushUsage, isUsageOptedIn, setUsageOptedIn } from "@/lib/usageCounter";

const THEME_LABEL_KEYS: Record<PaletteThemeId, StringKey> = {
  classic: "settings.supporterThemeClassic",
  sunset: "settings.supporterThemeSunset",
  ocean: "settings.supporterThemeOcean",
};

/**
 * App preferences: the settings that are not about who is playing.
 *
 * Theme, language and the two learning entries used to be scattered — the
 * theme toggle in the lobby masthead AND the player form, language in the
 * player form AND the onboarding welcome, help as four separate entry points,
 * the tutorial buried at the bottom of the rules sheet. They now live here, and
 * here is the only place they live.
 *
 * Deliberately NOT the same surface as the You/Opponent form. That form is a
 * setup task with its own tabs; folding these rows into it as a third tab made
 * one dialog answer two unrelated questions ("who plays" and "how does the app
 * behave"), and made the guest case awkward. Separate sheets, one entry point
 * each: the gear opens this, the player cards open that.
 */
export function PreferencesSheet({
  isOpen,
  onClose,
  onHowToPlay,
  moveConfirmation,
  onReplayTutorial,
}: {
  isOpen: boolean;
  onClose: () => void;
  onHowToPlay: () => void;
  moveConfirmation?: { enabled: boolean; onChange: (enabled: boolean) => void };
  onReplayTutorial?: () => void;
}) {
  // Subscribes so a language switch re-renders the labels.
  useStrings();
  // The browser decides whether an install is on offer; the row exists only
  // while it does (never on iOS, which has no beforeinstallprompt).
  const { state: installState, promptInstall } = useInstallPrompt();
  const showIosGuidance =
    installState === "unavailable" &&
    isIosPlatform() &&
    !isStandaloneDisplay();
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [selectedTheme, setSelectedTheme] = useState<PaletteThemeId>(() =>
    readSelectedSupporterTheme(),
  );
  const [usageEnabled, setUsageEnabled] = useState(() => isUsageOptedIn());
  const themesUnlocked = isPackUnlocked(readSupporterEntitlement(), "premium-themes");

  const handleResetConfirm = () => {
    resetStats();
    setShowResetConfirm(false);
  };

  const handleUsageToggle = () => {
    const next = !usageEnabled;
    setUsageEnabled(next);
    setUsageOptedIn(next);
    if (next) void flushUsage();
  };

  const handleSelectTheme = (themeId: PaletteThemeId) => {
    const theme = PALETTE_THEMES[themeId];
    if (theme.premium && !themesUnlocked) return;
    setSelectedTheme(themeId);
    writeSelectedSupporterTheme(themeId);
  };

  return (
    <>
      <Sheet
        open={isOpen}
        onClose={onClose}
        title={t("settings.title")}
        // Short list: content-height on phones, so the game stays visible behind.
        size="auto"
        compactMobile
        dragFromBody
      >
        {isOpen && (
          <div className="flex flex-col">
            <Row label={t("settings.appearance")}>
              <ThemeSegmented className={SEGMENTED_WIDTH} />
            </Row>
            <Row label={t("settings.language")}>
              <LanguageSwitcher className={SEGMENTED_WIDTH} />
            </Row>
            <Row label={t("settings.sound")}>
              <SoundToggle className={SEGMENTED_WIDTH} />
            </Row>
            {moveConfirmation && (
              <Row label={t("moveConfirm.toggle")}>
                <PreferenceSwitch
                  label={t("moveConfirm.toggle")}
                  enabled={moveConfirmation.enabled}
                  onToggle={() => moveConfirmation.onChange(!moveConfirmation.enabled)}
                />
              </Row>
            )}
            <Group label={t("settings.learn")}>
              <LinkRow label={t("settings.howToPlay")} onClick={onHowToPlay} />
              {onReplayTutorial && (
                <LinkRow label={t("help.replay")} onClick={onReplayTutorial} />
              )}
            </Group>
            <Group label={t("settings.record")}>
              <LinkRow
                label={t("settings.resetRecord")}
                onClick={() => setShowResetConfirm(true)}
              />
              <LinkRow
                label={t("settings.transferTitle")}
                onClick={() => setShowTransfer(true)}
              />
            </Group>
            {themesUnlocked && (
              <div className="flex flex-col gap-2 px-4 py-3">
                <span className="text-xs font-semibold text-muted-foreground">
                  {t("settings.supporterBoardTheme")}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(PALETTE_THEMES) as PaletteThemeId[]).map((themeId) => {
                    const isSelected = selectedTheme === themeId;
                    return (
                      <button
                        key={themeId}
                        type="button"
                        data-theme-id={themeId}
                        aria-pressed={isSelected}
                        onClick={() => handleSelectTheme(themeId)}
                        className={cn(
                          "flex min-h-10 items-center justify-center rounded-lg border px-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60",
                          isSelected
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border/60 text-foreground hover:border-primary/40",
                        )}
                      >
                        {t(THEME_LABEL_KEYS[themeId])}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <Group label={t("settings.app")}>
              {installState === "available" ? (
                <LinkRow
                  label={t("settings.installApp")}
                  icon={
                    <Download
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  }
                  onClick={() => void promptInstall()}
                />
              ) : showIosGuidance ? (
                <IosInstallGuidance />
              ) : null}
              <div className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-border/60 py-2">
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-semibold text-foreground">
                    {t("settings.usageAnalytics")}
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">
                    {t("settings.usageAnalyticsDescription")}
                  </span>
                </span>
                <PreferenceSwitch
                  label={t("settings.usageAnalytics")}
                  enabled={usageEnabled}
                  onToggle={handleUsageToggle}
                />
              </div>
              <LinkRow label={t("settings.privacy")} href="/privacy.html" />
            </Group>
          </div>
        )}
      </Sheet>
      <Confirm
        isOpen={showResetConfirm}
        title={t("settings.resetRecordTitle")}
        description={t("settings.resetRecordBody")}
        confirmText={t("settings.resetRecordConfirm")}
        destructive
        onConfirm={handleResetConfirm}
        onCancel={() => setShowResetConfirm(false)}
      />
      <ProgressTransferSheet
        open={showTransfer}
        onClose={() => setShowTransfer(false)}
        title={t("settings.transferTitle")}
      />
    </>
  );
}

/**
 * The two-option controls share one width, so their right edges line up and
 * the pair reads as a set instead of two shrink-wrapped pills of different
 * length. Wide enough for "Español" and "Oscuro" with the glyph, narrow
 * enough that the label still fits beside it at 320px.
 */
const SEGMENTED_WIDTH = "grid w-[11.5rem] shrink-0 grid-cols-2";

/**
 * One setting, one row: the name on the left, its control on the right,
 * hairline under it. The label used to sit above a control that hugged the
 * left edge, which left the right half of the sheet empty and made each
 * setting two stacked things instead of one line. It wraps rather than clips
 * if a translation ever outgrows the row.
 */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border/60 py-2 last:border-b-0">
      <span className="text-sm font-semibold text-foreground">{label}</span>
      {children}
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-4 flex flex-col">
      <h3 className="m-0 mb-1 text-xs font-semibold text-muted-foreground">{label}</h3>
      {children}
    </div>
  );
}

/** A row whose whole width is the action. */
function LinkRow(
  props:
    | { label: string; icon?: ReactNode; onClick: () => void; href?: undefined }
    | { label: string; icon?: ReactNode; href: string; onClick?: undefined },
) {
  const className =
    "flex min-h-14 w-full items-center justify-between gap-3 border-b border-border/60 text-left text-sm font-semibold text-foreground transition-colors last:border-b-0 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1";
  const icon =
    props.icon ?? (
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    );
  if (props.href !== undefined) {
    return (
      <a href={props.href} target="_blank" rel="noreferrer" className={className}>
        {props.label}
        {icon}
      </a>
    );
  }
  return (
    <button type="button" onClick={props.onClick} className={className}>
      {props.label}
      {icon}
    </button>
  );
}

/** The control the gear renders. Kept here so the icon and the sheet agree. */
export const SettingsIcon = Settings2;


function PreferenceSwitch({ label, enabled, onToggle }: {
  label: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "relative before:absolute before:-inset-y-2.5 before:inset-x-0 h-6 w-11 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
        enabled ? "bg-primary" : "bg-border",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-0.5 size-5 rounded-full bg-background shadow transition",
          enabled ? "left-[1.375rem]" : "left-0.5",
        )}
      />
    </button>
  );
}
