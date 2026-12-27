import { useState, type ReactNode } from "react";
import { ChevronRight, Download, Lock, Settings2, Unlock } from "lucide-react";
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
  clearActiveSupporterPack,
  clearSelectedSupporterTheme,
  clearSupporterEntitlement,
  isPackUnlocked,
  readSelectedSupporterTheme,
  readSupporterEntitlement,
  writeSelectedSupporterTheme,
  type SupporterEntitlement,
} from "@/lib/supporterPacks";
import { redeemSupporterCode } from "@/lib/supporterRedemption";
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
  onReplayTutorial,
}: {
  isOpen: boolean;
  onClose: () => void;
  onHowToPlay: () => void;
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
  const [entitlement, setEntitlement] = useState<SupporterEntitlement>(() =>
    readSupporterEntitlement(),
  );
  const [selectedTheme, setSelectedTheme] = useState<PaletteThemeId>(() =>
    readSelectedSupporterTheme(),
  );
  const [usageEnabled, setUsageEnabled] = useState(() => isUsageOptedIn());
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState<StringKey | null>(null);
  const [codeNotice, setCodeNotice] = useState<StringKey | null>(null);
  const themesUnlocked = isPackUnlocked(entitlement, "premium-themes");

  const handleResetConfirm = () => {
    resetStats();
    setShowResetConfirm(false);
  };

  const handleRedeemCode = () => {
    const result = redeemSupporterCode(codeInput);
    if (!result.ok) {
      setCodeError("settings.supporterError");
      setCodeNotice(null);
      return;
    }
    const next = readSupporterEntitlement();
    setEntitlement(next);
    setCodeInput("");
    setCodeError(null);
    setCodeNotice("settings.supporterNotice");
  };

  const handleRemoveEntitlement = () => {
    clearSupporterEntitlement();
    clearSelectedSupporterTheme();
    clearActiveSupporterPack();
    setEntitlement(readSupporterEntitlement());
    setSelectedTheme("classic");
    setCodeError(null);
    setCodeNotice("settings.supporterRemoved");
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
        // Four fixed rows: a swipe anywhere on the sheet moves it.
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
            <Group label={t("settings.supporterTitle")}>
              <p className="m-0 mb-2 text-xs leading-relaxed text-muted-foreground">
                {t("settings.supporterIntro")}
              </p>
              <div
                data-pack-id="premium-themes"
                data-pack-locked={themesUnlocked ? "false" : "true"}
                className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-border/60 py-2"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-semibold text-foreground">
                    {t("settings.supporterPackThemes")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("settings.supporterPackThemesDescription")}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground">
                  <span>
                    {themesUnlocked
                      ? t("settings.supporterStatusUnlocked")
                      : t("settings.supporterStatusLocked")}
                  </span>
                  {themesUnlocked ? (
                    <Unlock className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Lock className="size-3.5" aria-hidden="true" />
                  )}
                </span>
              </div>
              <div className="mt-2 flex flex-col gap-2 border-b border-border/60 pb-3">
                <span className="text-xs font-semibold text-muted-foreground">
                  {t("settings.supporterBoardTheme")}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(PALETTE_THEMES) as PaletteThemeId[]).map((themeId) => {
                    const theme = PALETTE_THEMES[themeId];
                    const locked = theme.premium && !themesUnlocked;
                    const isSelected = selectedTheme === themeId;
                    return (
                      <button
                        key={themeId}
                        type="button"
                        data-theme-id={themeId}
                        aria-pressed={isSelected}
                        disabled={locked}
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
              <div className="mt-3 flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground" htmlFor="supporter-code">
                  {t("settings.supporterCode")}
                </label>
                <div className="flex gap-2">
                  <input
                    id="supporter-code"
                    name="supporter-code"
                    type="text"
                    value={codeInput}
                    onChange={(event) => {
                      setCodeInput(event.target.value);
                      setCodeError(null);
                      setCodeNotice(null);
                    }}
                    placeholder={t("settings.supporterCodePlaceholder")}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    className="min-h-10 min-w-0 flex-1 rounded-lg border border-border/60 bg-background px-3 text-sm text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={handleRedeemCode}
                    className="min-h-10 shrink-0 rounded-lg border border-border/60 px-3 text-sm font-semibold text-foreground transition hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                  >
                    {t("settings.supporterUnlock")}
                  </button>
                </div>
                {codeError ? (
                  <p role="status" className="m-0 text-xs text-destructive">{t(codeError)}</p>
                ) : null}
                {codeNotice ? (
                  <p role="status" className="m-0 text-xs text-muted-foreground">{t(codeNotice)}</p>
                ) : null}
                {entitlement.packs.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleRemoveEntitlement}
                    className="self-start text-xs font-semibold text-muted-foreground underline underline-offset-2 transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                  >
                    {t("settings.supporterRemove")}
                  </button>
                ) : null}
              </div>
            </Group>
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
                <button
                  type="button"
                  role="switch"
                  aria-checked={usageEnabled}
                  aria-label={t("settings.usageAnalytics")}
                  onClick={handleUsageToggle}
                  className={cn(
                    "relative h-6 w-11 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
                    usageEnabled ? "bg-primary" : "bg-border",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute top-0.5 size-5 rounded-full bg-background shadow transition",
                      usageEnabled ? "left-[1.375rem]" : "left-0.5",
                    )}
                  />
                </button>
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
