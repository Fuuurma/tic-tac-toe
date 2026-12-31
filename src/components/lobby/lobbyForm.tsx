import { Suspense, lazy, useCallback, useId, useMemo, useRef, useState } from "react";
import {
  COPY_FLASH_MS,
  TURN_DURATION_MS,
  AI_Difficulty,
  AVAILABLE_COLORS,
  COLOR_RGB,
  Color,
  GameModes,
  GameVariants,
  PLAYER_CONFIG,
  PlayerSymbol,
  PlayerTypes,
  SymbolShape,
  localIsoDate,
  oppositeColor,
  type AI_Difficulty as AI_DifficultyType,
  type GameMode,
  type GameSetup,
  type GameVariant,
  type PlayerType,
  type PlayerSettings,
  type TurnAction,
} from "@/game/constants";
import {
  MATCHMAKING_CONFIGURED,
  ONLINE_UNAVAILABLE,
} from "@/lib/matchmaking";
import { t, getDifficultyLabel, useStrings } from "@/i18n/language";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { ctaStyle } from "@/lib/ctaStyle";
import { nativeShare, nativeShareSupported } from "@/lib/nativeShare";
import { GameModeSelector } from "./gameModeSelector";
import { GameMark } from "./gameMark";
import { modeRowClass } from "./modeRowClass";
import { GauntletRow } from "./gauntletRow";
import { GameOptionsSheet, GameOptionsSummary } from "./gameOptionsSheet";
import { MatchArchiveSheet } from "./matchArchiveSheet";
import { loadMatchHistory, type ArchivedMatch } from "@/lib/matchHistory";
import { rulesSummary } from "./rulesSummary";
import { PhoneJourneyActions } from "./phoneJourneyActions";
import { FriendPlayChoice } from "./friendPlayChoice";
import { PlayLinkOffer } from "./playLinkOffer";
import {
  Play,
  KeyRound,
  Plus,
  LogIn,
  Hash,
  History,
  TriangleAlert,
  Settings2,
  Crown,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Link2,
  RefreshCw,
  Share2,
  ImageDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { MoveLink } from "@/lib/moveLink";
import { dailyPuzzleMoves } from "@/game/dailyPuzzle";
import {
  dailyPuzzleCode,
  dailyPuzzlePosition,
  dailyPuzzleShareUrl,
} from "@/lib/dailyPuzzleLink";
import {
  dailyShareImageModel,
  renderDailyShareImagePng,
} from "@/lib/dailyShareImage";
import { dailyFreezeSummary, dailyStreak, hasSolvedDaily } from "@/lib/dailyPuzzleRecord";
import { getOrCreateGuestIdentity, sanitizeDisplayName, saveDisplayName } from "@/lib/identity";
import { loadPreferences, savePreferences } from "@/lib/preferences";
import { NO_ROOM_INVITE, ROOM_ID_PATTERN, normalizeRoomId, type RoomInvite } from "@/lib/roomId";
import { handleRadioGroupKeyDown } from "@/lib/radioGroup";
import { usePlayerCount, type PlayerCount } from "@/hooks/usePlayerCount";
import { useSolverReady } from "@/hooks/useSolverReady";
import { pickerTileClass } from "@/lib/pickerClasses";
import { SymbolShapeRenderer } from "../game/symbolShapeRenderer";
import { COLOR_BG_CLASSES, COLOR_MARK_TEXT } from "@/game/constants";

const helpDrawerModule =
  import.meta.env.MODE === "test" ? await import("@/components/game/helpDrawer") : null;
const preferencesSheetModule =
  import.meta.env.MODE === "test" ? await import("./preferencesSheet") : null;
const settingsSheetModule =
  import.meta.env.MODE === "test" ? await import("./playerSettingsSheet") : null;

const HelpDrawer = helpDrawerModule
  ? helpDrawerModule.HelpDrawer
  : lazy(() => import("@/components/game/helpDrawer").then((m) => ({ default: m.HelpDrawer })));
const PreferencesSheet = preferencesSheetModule
  ? preferencesSheetModule.PreferencesSheet
  : lazy(() => import("./preferencesSheet").then((m) => ({ default: m.PreferencesSheet })));
const SettingsSheet = settingsSheetModule
  ? settingsSheetModule.SettingsSheet
  : lazy(() => import("./playerSettingsSheet").then((m) => ({ default: m.SettingsSheet })));

export type { PlayerSettings } from "@/game/constants";
export type SettingsTab = "player" | "opponent";

export interface OpponentSettings {
  opponentName: string;
  opponentColor: Color;
  opponentShape: SymbolShape;
  opponentType: PlayerType;
  aiDifficulty: AI_DifficultyType;
}

export function MatchupRow({
  settings,
  opponentName,
  opponentColor,
  opponentShape,
  opponentType,
  aiDifficultyLabel,
  showOpponent,
  onEditPlayer,
  onEditOpponent,
}: {
  settings: PlayerSettings;
  opponentName: string;
  opponentColor: Color;
  opponentShape: SymbolShape;
  opponentType: PlayerType;
  aiDifficultyLabel?: string;
  showOpponent: boolean;
  onEditPlayer: () => void;
  onEditOpponent: () => void;
}) {
  const isAI = opponentType === PlayerTypes.COMPUTER;
  const opponentDisplay =
    opponentName || (isAI ? t("settings.aiFallback") : t("settings.opponentFallback"));
  return (
    <div className="glass flex h-16 items-stretch rounded-xl px-2 py-2">
      <button
        type="button"
        onClick={onEditPlayer}
        aria-label={t("settings.editPlayer")}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left transition-colors duration-150 hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-lg shadow-md",
            COLOR_MARK_TEXT[settings.color],
            COLOR_BG_CLASSES[settings.color],
          )}
        >
          <SymbolShapeRenderer shape={settings.playerShape} strokeWidth={8} className="h-5 w-5" />
        </span>
        <span className="min-w-0 line-clamp-2 text-sm leading-tight font-bold text-foreground [overflow-wrap:anywhere]">
          {settings.displayName || t("settings.youFallback")}
        </span>
      </button>
      {showOpponent && (
        <>
          <span
            aria-hidden="true"
            className="flex shrink-0 items-center px-1 text-xs font-medium text-muted-foreground"
          >
            {t("lobby.vs")}
          </span>
          <button
            type="button"
            onClick={onEditOpponent}
            aria-label={t("settings.editOpponent")}
            className="flex min-w-0 flex-1 items-center justify-end gap-2.5 rounded-lg px-2 text-right transition-colors duration-150 hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="flex min-w-0 flex-col items-end leading-tight">
              <span className={cn("max-w-full text-sm font-bold leading-tight text-foreground", isAI ? "truncate" : "line-clamp-2 [overflow-wrap:anywhere]")}>{opponentDisplay}</span>
              {isAI && aiDifficultyLabel && (
                <span className="text-xs font-medium text-muted-foreground">{aiDifficultyLabel}</span>
              )}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-lg shadow-md",
                COLOR_MARK_TEXT[opponentColor],
                COLOR_BG_CLASSES[opponentColor],
              )}
            >
              <SymbolShapeRenderer shape={opponentShape} strokeWidth={8} className="h-5 w-5" />
            </span>
          </button>
        </>
      )}
    </div>
  );
}

/** The lobby's name for the app's launch configuration; declared once in
 *  game/constants.ts as `GameSetup` (it had been a byte-identical second
 *  declaration here, and App copied all eleven fields across by hand). */
export type LobbyFormPayload = GameSetup;

type OnlineSetupDraft = Pick<GameSetup, "gameMode" | "onlineAction" | "onlineRoomId">;

interface LobbyFormProps {
  roomInvite?: RoomInvite;
  initialOnlineSetup?: OnlineSetupDraft | null;
  expiredOnlineResume?: boolean;
  onDismissExpiredResume?: () => void;
  onStart: (payload: LobbyFormPayload) => void;
  onReplayTutorial?: () => void;
  onReplayArchivedMatch?: (match: ArchivedMatch) => void;
  autoFocusStart?: boolean;
}

const variantLabel = (variant: LobbyFormPayload["variant"]): string => {
  if (variant === GameVariants.MOVE) return t("variant.move");
  if (variant === GameVariants.SLIDE) return t("variant.slide");
  return t("variant.vanish");
};

const getRoomCodeError = (
  action: LobbyFormPayload["onlineAction"],
  roomId: string,
): string | null => {
  if (action === "join") {
    if (!roomId) return t("lobby.v.joinEmpty");
    if (!normalizeRoomId(roomId)) {
      return t("lobby.v.joinInvalid");
    }
  }
  // Check the RAW value: normalizeRoomId zeroes invalid codes, so
  // `roomId &&` swallowed every invalid non-empty code (e2e regression,
  // needs-work 10-02 P1 follow-through).
  if (action === "create" && roomId.trim() && !ROOM_ID_PATTERN.test(roomId.trim())) {
    return t("lobby.v.createInvalid");
  }
  return null;
};

const validate = (payload: LobbyFormPayload): string | null => {
  if (sanitizeDisplayName(payload.displayName) !== payload.displayName) {
    return t("lobby.v.name");
  }
  if (payload.gameMode === GameModes.VS_FRIEND && sanitizeDisplayName(payload.opponentName) !== payload.opponentName) {
    return t("lobby.v.opponentName");
  }
  if (!AVAILABLE_COLORS.includes(payload.color)) {
    return t("lobby.v.color");
  }
  if (!AVAILABLE_COLORS.includes(payload.opponentColor)) {
    return t("lobby.v.opponentColor");
  }
  if (payload.gameMode === GameModes.VS_FRIEND && payload.color === payload.opponentColor) {
    return t("lobby.v.distinct");
  }
  if (payload.gameMode === GameModes.ONLINE) {
    return getRoomCodeError(payload.onlineAction, payload.onlineRoomId.trim());
  }
  return null;
};

type SavedPreferences = ReturnType<typeof loadPreferences>;

const initialPlayerColor = (prefs: SavedPreferences): Color =>
  prefs.color ?? PLAYER_CONFIG[PlayerSymbol.X].defaultColor;

const initialPlayerShape = (prefs: SavedPreferences): SymbolShape =>
  prefs.playerShape ?? PLAYER_CONFIG[PlayerSymbol.X].defaultShape;

const initialOpponentColor = (prefs: SavedPreferences): Color => {
  const playerColor = initialPlayerColor(prefs);
  return prefs.opponentColor && prefs.opponentColor !== playerColor
    ? prefs.opponentColor
    : oppositeColor(playerColor);
};

const initialOpponentShape = (prefs: SavedPreferences): SymbolShape =>
  prefs.opponentShape ?? PLAYER_CONFIG[PlayerSymbol.O].defaultShape;

const initialAI_Difficulty = (prefs: SavedPreferences): AI_DifficultyType =>
  prefs.aiDifficulty ?? AI_Difficulty.NORMAL;

const initialOpponentName = (prefs: SavedPreferences): string =>
  prefs.opponentName ?? t("lobby.defaultAI");

// An invite link (?room=) asks for Online, but a build with no backend
// cannot honour it: fall back to Computer with the reason showing under
// the mode selector instead of stranding the visitor on a dead mode.
const initialGameMode = (invite: RoomInvite): GameMode =>
  invite.present && !ONLINE_UNAVAILABLE ? GameModes.ONLINE : GameModes.VS_COMPUTER;

// Default to an action that can actually run: an invite opens Join,
// otherwise Quick, unless Quick itself is dead (dev without a
// matchmaking URL), in which case Create is the live default.
const initialOnlineAction = (invite: RoomInvite): TurnAction =>
  invite.present && !ONLINE_UNAVAILABLE
    ? "join"
    : !MATCHMAKING_CONFIGURED
      ? "create"
      : "quick";

const quickMatchBlockReason = (): string | null =>
  !ONLINE_UNAVAILABLE && !MATCHMAKING_CONFIGURED ? t("lobby.quickUnavailable") : null;

const inviteShareUrl = (roomId: string): string | null => {
  const code = normalizeRoomId(roomId);
  if (!code || typeof window === "undefined") return null;
  return `${window.location.origin}/?room=${encodeURIComponent(code)}`;
};

const isShareAbort = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "name" in error &&
  (error as { name?: unknown }).name === "AbortError";

const filesShareSupported = (file: File): boolean => {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return false;
  }
  if (typeof navigator.canShare !== "function") return true;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
};

const downloadShareImage = (blob: Blob, fileName: string): void => {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
};

// Online availability is decided up front, on the selectors, never on
// Start. A production build with no VITE_MATCHMAKING_URL cannot reach
// the relay either, so Quick, Create, and Join are all dead: the Online
// tile itself is disabled and says why (the tap used to escalate to the
// app-wide ErrorBoundary, or dial the visitor's own 127.0.0.1). Local
// dev still reaches a relay at its 127.0.0.1 default, so there only
// Quick Match, which needs the matchmaking service, is blocked.
// Proven-unreachable relay (never had a successful read) disables
// Online the same way a missing backend does. The build flag wins when
// both apply; unknown (poll in flight) stays enabled, never flickering.
const lobbyDisabledModes = (
  serverDown: boolean,
  offline: boolean,
): Partial<Record<GameMode, string>> | undefined => {
  const onlineModeReason = ONLINE_UNAVAILABLE ? t("lobby.onlineModeUnavailable") : null;
  const offlineReason = offline ? t("lobby.onlineOffline") : null;
  const serverDownReason =
    serverDown && !ONLINE_UNAVAILABLE ? t("lobby.onlineDown") : null;
  const onlineDisabledReason = onlineModeReason ?? offlineReason ?? serverDownReason;
  return onlineDisabledReason
    ? ({ [GameModes.ONLINE]: onlineDisabledReason } as Partial<Record<GameMode, string>>)
    : undefined;
};

const lobbyStartGate = ({
  payload,
  isValid,
  gameMode,
  onlineAction,
  onlineRoomId,
  quickMatchReason,
  offline,
  serverDown,
}: {
  payload: LobbyFormPayload;
  isValid: boolean;
  gameMode: GameMode;
  onlineAction: TurnAction;
  onlineRoomId: string;
  quickMatchReason: string | null;
  offline: boolean;
  serverDown: boolean;
}) => {
  const onlineUnavailable =
    gameMode === GameModes.ONLINE &&
    (ONLINE_UNAVAILABLE ||
      offline ||
      serverDown ||
      (onlineAction === "quick" && !MATCHMAKING_CONFIGURED));
  const startDisabled = !isValid || onlineUnavailable;
  const onlineBlockReason = ONLINE_UNAVAILABLE
    ? t("lobby.backendMissing")
    : offline
      ? t("lobby.onlineOffline")
      : serverDown
        ? t("lobby.onlineDown")
        : quickMatchReason;
  const startTitle = onlineUnavailable ? (onlineBlockReason ?? undefined) : undefined;
  // The room-code field already shows its own error inline; repeating it
  // under the button would say the same thing twice on one screen.
  const roomFieldError =
    gameMode === GameModes.ONLINE && onlineAction !== "quick" && onlineRoomId.trim()
      ? getRoomCodeError(onlineAction, onlineRoomId.trim())
      : null;
  const validationError = startDisabled ? validate(payload) : null;
  const startReason = onlineUnavailable
    ? onlineBlockReason
    : validationError !== roomFieldError
      ? validationError
      : null;
  return { onlineUnavailable, startDisabled, startTitle, roomFieldError, startReason };
};

export function LobbyForm({ roomInvite, initialOnlineSetup, expiredOnlineResume, onDismissExpiredResume, onStart, onReplayTutorial, onReplayArchivedMatch, autoFocusStart }: LobbyFormProps) {
  // Subscribes so a language switch re-renders the whole form.
  useStrings();
  const invite = roomInvite ?? NO_ROOM_INVITE;
  const onlineDraft = initialOnlineSetup?.gameMode === GameModes.ONLINE ? initialOnlineSetup : null;
  const {
    displayName,
    color,
    playerShape,
    opponentColor,
    opponentShape,
    gameMode,
    variant,
    setVariant,
    turnDurationMs,
    setTurnDurationMs,
    aiDifficulty,
    opponentName,
    opponentType,
    playerSettings,
    opponentSettings,
    handlePlayerSettingsChange,
    handleOpponentSettingsChange,
    handleGameModeChange,
    playerCount,
    serverDown,
    online,
    refresh,
  } = useLobbyPlayers(invite, onlineDraft);
  const {
    onlineRoomId,
    setOnlineRoomId,
    onlineAction,
    explainedAction,
    actionDeadReason,
    chooseOnlineAction,
    quickMatchReason,
  } = useOnlineMatch(invite, onlineDraft);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("player");
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveEntries, setArchiveEntries] = useState<readonly ArchivedMatch[]>([]);
  const [everSettings, setEverSettings] = useState(false);
  const [everPreferences, setEverPreferences] = useState(false);
  const [everHowToPlay, setEverHowToPlay] = useState(false);
  if (settingsOpen && !everSettings) setEverSettings(true);
  if (preferencesOpen && !everPreferences) setEverPreferences(true);
  if (howToPlayOpen && !everHowToPlay) setEverHowToPlay(true);
  const [moreModesOpen, setMoreModesOpen] = useState(false);
  const [phoneCustomSetupOpen, setPhoneCustomSetupOpen] = useState(Boolean(onlineDraft));
  const [friendChoiceOpen, setFriendChoiceOpen] = useState(false);

  const payload = useMemo(
    () => ({
      // Raw state, not pre-sanitized: the inputs now store the typed text via
      // filterDisplayNameInput, and validate() compares it against the
      // sanitized form. Sanitizing here would silently substitute a random
      // guest fallback for a too-short name and pass validation with a name
      // the user never typed.
      displayName,
      color,
      opponentColor,
      playerShape,
      opponentShape,
      gameMode,
      aiDifficulty,
      opponentName,
      opponentType,
      variant:
        gameMode === GameModes.ONLINE && onlineAction !== "create"
          ? GameVariants.VANISH
          : variant,
      turnDurationMs:
        gameMode === GameModes.ONLINE
          ? onlineAction !== "create"
            ? TURN_DURATION_MS
            : (turnDurationMs ?? TURN_DURATION_MS)
          : turnDurationMs,
      onlineRoomId: onlineRoomId.trim(),
      onlineAction,
    } satisfies LobbyFormPayload),
    [
      displayName,
      color,
      opponentColor,
      playerShape,
      opponentShape,
      gameMode,
      aiDifficulty,
      opponentName,
      opponentType,
      variant,
      turnDurationMs,
      onlineRoomId,
      onlineAction,
    ],
  );

  const isValid = useMemo(() => validate(payload) === null, [payload]);

  const offline = !online;
  const disabledModes = lobbyDisabledModes(serverDown, offline);
  const {
    onlineUnavailable,
    startDisabled,
    startTitle,
    roomFieldError,
    startReason,
  } = lobbyStartGate({
    payload,
    isValid,
    gameMode,
    onlineAction,
    onlineRoomId,
    quickMatchReason,
    offline,
    serverDown,
  });
  const startReasonId = useId();
  const moreModesPanelId = useId();
  const customSetupPanelId = useId();
  const showPhoneSetup = invite.present || phoneCustomSetupOpen || gameMode !== GameModes.VS_COMPUTER;
  const createInviteReason = ONLINE_UNAVAILABLE
    ? t("lobby.backendMissing")
    : offline
      ? t("lobby.onlineOffline")
      : serverDown
        ? t("lobby.onlineDown")
        : null;

  const startPayload = useCallback(
    (next: LobbyFormPayload) => {
      if (next.gameMode === GameModes.ONLINE && onlineUnavailable) return false;
      const err = validate(next);
      if (err) {
        setError(err);
        return false;
      }
      setError(null);
      saveDisplayName(next.displayName);
      onStart(next);
      return true;
    },
    [onlineUnavailable, onStart],
  );

  const startGame = useCallback(() => startPayload(payload), [startPayload, payload]);

  const startPlayNow = useCallback(() => {
    startPayload({
      ...payload,
      gameMode: GameModes.VS_COMPUTER,
      opponentType: PlayerTypes.COMPUTER,
      variant,
      turnDurationMs,
    });
  }, [startPayload, payload, variant, turnDurationMs]);

  const startSameDevice = useCallback(() => {
    const saved = loadPreferences().opponentName;
    startPayload({
      ...payload,
      gameMode: GameModes.VS_FRIEND,
      opponentType: PlayerTypes.HUMAN,
      opponentName:
        saved && sanitizeDisplayName(saved) === saved
          ? saved
          : t("lobby.defaultPlayer2"),
      variant,
      turnDurationMs,
    });
  }, [startPayload, payload, variant, turnDurationMs]);

  const startCreateInvite = useCallback(() => {
    startPayload({
      ...payload,
      gameMode: GameModes.ONLINE,
      onlineAction: "create",
      opponentType: PlayerTypes.HUMAN,
      onlineRoomId: "",
      variant,
      turnDurationMs: turnDurationMs ?? TURN_DURATION_MS,
    });
  }, [startPayload, payload, variant, turnDurationMs]);

  const startGauntletRung = useCallback(
    (tier: AI_DifficultyType) =>
      startPayload({
        ...payload,
        gameMode: GameModes.VS_COMPUTER,
        variant,
        aiDifficulty: tier,
        opponentType: PlayerTypes.COMPUTER,
        gauntlet: true,
      }),
    [startPayload, payload, variant],
  );

  const startPlayLink = useCallback(
    (link: MoveLink) => {
      const opponentName =
        payload.gameMode === GameModes.VS_FRIEND
          ? payload.opponentName
          : t("lobby.defaultPlayer2");
      const shared = {
        ...payload,
        gameMode: GameModes.VS_FRIEND,
        variant: link.variant,
        turnDurationMs: null,
        opponentName,
        opponentType: PlayerTypes.HUMAN,
        onlineRoomId: "",
        onlineAction: "create" as const,
      };
      startPayload({
        ...shared,
        seeded: link.state,
      });
    },
    [payload, startPayload],
  );

  const startChallenge = useCallback(() => {
    const err = validate(payload);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    saveDisplayName(payload.displayName);
    onStart({
      ...payload,
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      challenge: true,
      aiDifficulty: AI_Difficulty.MASTER,
      opponentType: PlayerTypes.COMPUTER,
      onlineRoomId: "",
    });
  }, [payload, onStart]);

  const dailyReady = useSolverReady(GameVariants.VANISH);
  const [dailyUnavailable, setDailyUnavailable] = useState(false);

  const startDailyPuzzle = useCallback(() => {
    if (!dailyReady) return;
    const err = validate(payload);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setDailyUnavailable(false);
    const puzzle = dailyPuzzleMoves(localIsoDate());
    if (puzzle === null) {
      setDailyUnavailable(true);
      return;
    }
    saveDisplayName(payload.displayName);
    onStart({
      ...payload,
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
      challenge: true,
      dailyPuzzle: true,
      turnDurationMs: null,
      aiDifficulty: AI_Difficulty.MASTER,
      opponentType: PlayerTypes.COMPUTER,
      onlineRoomId: "",
    });
  }, [dailyReady, payload, onStart]);

  const todayIso = localIsoDate();
  const dailySolved = hasSolvedDaily(todayIso);
  const dailySolvedStreak = dailyStreak(todayIso);
  const dailyFreeze = dailyFreezeSummary(todayIso);
  const [dailyShareCopied, setDailyShareCopied] = useState(false);
  const [dailyShareFailed, setDailyShareFailed] = useState(false);
  const [dailyImageFailed, setDailyImageFailed] = useState(false);
  const dailyImageBusyRef = useRef(false);

  const shareDailyPuzzle = useCallback(async () => {
    if (!dailyReady) return;
    const isoDate = localIsoDate();
    setDailyShareCopied(false);
    setDailyShareFailed(false);
    setDailyImageFailed(false);
    setDailyUnavailable(false);
    if (dailyPuzzleCode(isoDate) === null) {
      setDailyUnavailable(true);
      return;
    }
    const url = dailyPuzzleShareUrl(isoDate, window.location.origin, window.location.pathname);
    if (!new URL(url).searchParams.get("puzzle")) {
      setDailyUnavailable(true);
      return;
    }

    if (nativeShareSupported()) {
      const result = await nativeShare({
        title: t("daily.shareTitle"),
        text: t("daily.shareInviteText", { date: isoDate }),
        url,
      });
      if (result === "dismissed" || result === "shared") return;
      if (result === "failed") {
        setDailyShareFailed(true);
        return;
      }
    }

    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setDailyShareFailed(true);
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setDailyShareCopied(true);
      window.setTimeout(() => setDailyShareCopied(false), 2000);
    } catch {
      setDailyShareFailed(true);
    }
  }, [dailyReady]);

  const shareDailyPuzzleImage = useCallback(async () => {
    if (!dailyReady || dailyImageBusyRef.current) return;
    dailyImageBusyRef.current = true;
    setDailyShareCopied(false);
    setDailyShareFailed(false);
    setDailyImageFailed(false);
    setDailyUnavailable(false);
    try {
      const isoDate = localIsoDate();
      const state = dailyPuzzlePosition(isoDate);
      const url = dailyPuzzleShareUrl(
        isoDate,
        window.location.origin,
        window.location.pathname,
      );
      if (state === null || !new URL(url).searchParams.get("puzzle")) {
        setDailyUnavailable(true);
        return;
      }
      const blob = await renderDailyShareImagePng(dailyShareImageModel(state, isoDate));
      if (blob === null) {
        setDailyImageFailed(true);
        return;
      }
      const fileName = `daily-puzzle-${isoDate}.png`;
      const file = new File([blob], fileName, { type: "image/png" });
      if (filesShareSupported(file)) {
        try {
          await navigator.share({
            files: [file],
            title: t("daily.shareTitle"),
            text: t("daily.shareInviteText", { date: isoDate }),
            url,
          });
          return;
        } catch (error) {
          if (isShareAbort(error)) return;
        }
      }
      downloadShareImage(blob, fileName);
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setDailyShareFailed(true);
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        setDailyShareCopied(true);
        window.setTimeout(() => setDailyShareCopied(false), COPY_FLASH_MS);
      } catch {
        setDailyShareFailed(true);
      }
    } catch {
      setDailyImageFailed(true);
    } finally {
      dailyImageBusyRef.current = false;
    }
  }, [dailyReady]);

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      startGame();
    },
    [startGame],
  );

  const openArchive = useCallback(() => {
    setArchiveEntries(loadMatchHistory());
    setArchiveOpen(true);
  }, []);

  const aiDifficultyLabel = getDifficultyLabel(aiDifficulty);

  if (gameMode !== GameModes.VS_COMPUTER && moreModesOpen) {
    setMoreModesOpen(false);
  }

  return (
    <form
      onSubmit={handleSubmit}
      // Adaptive height. `max-h-full` + `my-auto` against the stretched app
      // wrapper means a short form centers at its natural size — no stretched
      // card wrapped around a void — while a tall one (Online adds the
      // match-type row and a room-code field) fills the phone and scrolls
      // instead of pushing Start below the fold.
      className="flex max-h-full w-full max-w-md flex-col max-sm:h-full max-sm:max-w-none sm:my-auto"
      style={{ "--player-color": COLOR_RGB[color] } as React.CSSProperties}
    >
      {/* On phones the glass panel is the screen itself: no floating border,
          radius or shadow. */}
      <Card
        variant="glass"
        className="lobby-screen-glass flex min-h-0 flex-1 flex-col gap-0 overflow-clip py-0 max-sm:rounded-none max-sm:border-0 max-sm:shadow-none"
      >
        <LobbyCardHeader
          onOpenPreferences={() => setPreferencesOpen(true)}
          onOpenArchive={openArchive}
        />
        <CardContent className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-0 sm:px-6">
          <div className={cn("flex flex-col gap-3 sm:gap-3.5", !showPhoneSetup && "max-sm:my-auto")}>
          {expiredOnlineResume && (
            <ExpiredResumeNotice onDismiss={onDismissExpiredResume} />
          )}
          {error && (
            <div
              role="alert"
              className="glass-cell rounded-lg border-destructive/30 px-3.5 py-2.5 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          <PlayLinkOffer onPlay={startPlayLink} />

          <MatchupRow
            settings={playerSettings}
            opponentName={payload.opponentName}
            opponentColor={opponentColor}
            opponentShape={opponentShape}
            opponentType={opponentType}
            aiDifficultyLabel={aiDifficultyLabel}
            showOpponent={gameMode !== GameModes.ONLINE}
            onEditPlayer={() => {
              setSettingsTab("player");
              setSettingsOpen(true);
            }}
            onEditOpponent={() => {
              setSettingsTab("opponent");
              setSettingsOpen(true);
            }}
          />

          {!showPhoneSetup && (
            <PhoneJourneyActions
              color={color}
              summary={rulesSummary(variantLabel(variant), turnDurationMs)}
              onPlayNow={startPlayNow}
              friendChoiceOpen={friendChoiceOpen}
              onToggleFriendChoice={() =>
                setFriendChoiceOpen((open) => !open)
              }
              friendChoice={
                <FriendPlayChoice
                  onSameDevice={startSameDevice}
                  onCreateInvite={startCreateInvite}
                  createInviteReason={createInviteReason}
                />
              }
            />
          )}

          <div
            id={customSetupPanelId}
            className={cn(!showPhoneSetup && "max-sm:hidden")}
          >
            <GameModeSelector
              selectedMode={gameMode}
              onModeChange={handleGameModeChange}
              disabledModes={disabledModes}
            />
          </div>

          {(gameMode !== GameModes.ONLINE || onlineAction === "create") && (
            <div className={cn(!showPhoneSetup && "max-sm:hidden")}>
              <GameOptionsSummary
                variantLabel={variantLabel(variant)}
                turnDurationMs={payload.turnDurationMs}
                onOpen={() => setOptionsOpen(true)}
              />
            </div>
          )}

          {gameMode === GameModes.VS_COMPUTER && (
            <>
              <div className={cn("flex flex-col gap-1.5", showPhoneSetup && "max-sm:hidden")}>
                <div className="flex items-stretch gap-2">
                  <button
                    type="button"
                    onClick={startDailyPuzzle}
                    disabled={!dailyReady}
                    className={cn(
                      "glass-interactive flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-black/10 px-4 py-2.5 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:opacity-45 dark:border-white/10 max-sm:min-h-11",
                    )}
                  >
                    <CalendarDays className="size-5 shrink-0 text-amber-500" aria-hidden="true" />
                    <span className="min-w-0 flex-1 text-sm font-semibold">{t("daily.title")}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareDailyPuzzle()}
                    disabled={!dailyReady}
                    aria-label={t("daily.shareCta")}
                    title={t("daily.shareCta")}
                    className={cn(
                      "glass-interactive flex shrink-0 items-center justify-center rounded-xl border border-black/10 px-3 text-muted-foreground transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:opacity-45 dark:border-white/10 max-sm:min-h-11",
                    )}
                  >
                    <Share2 className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareDailyPuzzleImage()}
                    disabled={!dailyReady}
                    aria-label={t("daily.shareImageCta")}
                    title={t("daily.shareImageCta")}
                    className={cn(
                      "glass-interactive flex shrink-0 items-center justify-center rounded-xl border border-black/10 px-3 text-muted-foreground transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:opacity-45 dark:border-white/10 max-sm:min-h-11",
                    )}
                  >
                    <ImageDown className="size-4" aria-hidden="true" />
                  </button>
                </div>
                {!dailyReady ? (
                  <p className="px-1 text-sm text-muted-foreground" role="status">
                    {t("daily.preparing")}
                  </p>
                ) : dailyUnavailable ? (
                  <p className="px-1 text-sm text-muted-foreground" role="status">
                    {t("daily.unavailable")}
                  </p>
                ) : null}
                {dailySolved && (
                  <p className="px-1 text-sm text-muted-foreground">
                    {t("daily.solved", { streak: dailySolvedStreak })}
                  </p>
                )}
                {dailyFreeze.keptToday && (
                  <p className="px-1 text-sm text-muted-foreground">
                    {t("daily.freezeKept")}
                  </p>
                )}
                {!dailyFreeze.keptToday && dailyFreeze.banked > 0 && (
                  <p className="px-1 text-sm text-muted-foreground">
                    {t(
                      dailyFreeze.banked === 1
                        ? "daily.freezeReady_one"
                        : "daily.freezeReady_other",
                      { count: dailyFreeze.banked },
                    )}
                  </p>
                )}
                {dailyShareCopied && (
                  <p role="status" className="px-1 text-sm text-muted-foreground">
                    {t("queue.copiedShort")}
                  </p>
                )}
                {dailyShareFailed && !dailyShareCopied && (
                  <p role="status" className="px-1 text-sm text-destructive">
                    {t("queue.copyFailed")}
                  </p>
                )}
                {dailyImageFailed && !dailyShareCopied && (
                  <p role="status" className="px-1 text-sm text-destructive">
                    {t("daily.shareImageFailed")}
                  </p>
                )}
              </div>
              <div className={cn("glass-well rounded-xl", !showPhoneSetup && "max-sm:hidden")}>
                <button
                  type="button"
                  aria-expanded={moreModesOpen}
                  aria-controls={moreModesPanelId}
                  onClick={() => setMoreModesOpen((open) => !open)}
                  className="flex min-h-11 w-full items-center justify-between rounded-xl px-4 text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {t("lobby.moreModes")}
                  <ChevronDown
                    className={cn("size-4 transition-transform", moreModesOpen && "rotate-180")}
                    aria-hidden="true"
                  />
                </button>
                {moreModesOpen && (
                  <div id={moreModesPanelId} className="mx-2 divide-y divide-border/60 border-t border-border/60">
                    <GauntletRow variant={variant} onPlay={startGauntletRung} />
                    <button type="button" onClick={startChallenge} className={modeRowClass}>
                      <Crown className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 text-sm font-semibold">{t("challenge.title")}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {!invite.present && (
            <button
              type="button"
              aria-expanded={showPhoneSetup}
              aria-controls={customSetupPanelId}
              onClick={() => {
                if (gameMode !== GameModes.VS_COMPUTER) {
                  handleGameModeChange(GameModes.VS_COMPUTER);
                }
                setFriendChoiceOpen(false);
                setMoreModesOpen(false);
                setError(null);
                setPhoneCustomSetupOpen(!showPhoneSetup);
              }}
              className="flex min-h-11 w-full items-center justify-center gap-1.5 px-4 text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 sm:hidden"
            >
              <span>{t("lobby.customSetup")}</span>
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 transition-transform",
                  showPhoneSetup && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>
          )}

          {gameMode === GameModes.ONLINE && (
            <div className={cn(!showPhoneSetup && "max-sm:hidden")}>
              <OnlineMatchSection
                playerCount={online ? playerCount : null}
                onlineAction={onlineAction}
                explainedAction={explainedAction}
                onChooseAction={chooseOnlineAction}
                deadReason={actionDeadReason}
                onlineRoomId={onlineRoomId}
                onRoomIdChange={setOnlineRoomId}
                roomFieldError={roomFieldError}
              />
            </div>
          )}

          </div>
        </CardContent>
        <LobbyCardFooter
          color={color}
          gameMode={gameMode}
          onlineAction={onlineAction}
          startDisabled={startDisabled}
          startTitle={startTitle}
          startReasonId={startReasonId}
          startReason={startReason}
          onlineUnavailable={onlineUnavailable}
          hideOnPhone={!showPhoneSetup}
          autoFocusStart={autoFocusStart}
          startRecovery={
            invite.present && gameMode === GameModes.ONLINE && (serverDown || offline) ? (
              <InviteRecoveryActions
                inviteUrl={inviteShareUrl(onlineRoomId)}
                onRetry={refresh}
              />
            ) : undefined
          }
        />
      </Card>

      <GameOptionsSheet
        open={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        selectedVariant={variant}
        onVariantChange={(next) => {
          setVariant(next);
          savePreferences({ variant: next });
        }}
        selectedDuration={payload.turnDurationMs}
        allowOff={gameMode !== GameModes.ONLINE}
        onDurationChange={(next) => {
          setTurnDurationMs(next);
          savePreferences({ turnDurationMs: next });
        }}
      />

      <MatchArchiveSheet
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        entries={archiveEntries}
        onReplayMatch={onReplayArchivedMatch}
        onPlayNow={() => {
          setArchiveOpen(false);
          startPlayNow();
        }}
      />

      {(everSettings || settingsOpen) && (
        <Suspense fallback={null}>
          <SettingsSheet
            isOpen={settingsOpen}
            gameMode={gameMode}
            tab={settingsTab}
            onTabChange={setSettingsTab}
            player={playerSettings}
            opponent={opponentSettings}
            onPlayerChange={handlePlayerSettingsChange}
            onOpponentChange={handleOpponentSettingsChange}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}

      {(everPreferences || preferencesOpen) && (
        <Suspense fallback={null}>
          <PreferencesSheet
            isOpen={preferencesOpen}
            onClose={() => setPreferencesOpen(false)}
            onHowToPlay={() => {
              setPreferencesOpen(false);
              setHowToPlayOpen(true);
            }}
          />
        </Suspense>
      )}

      {(everHowToPlay || howToPlayOpen) && (
        <Suspense fallback={null}>
          <HelpDrawer
            isOpen={howToPlayOpen}
            onClose={() => setHowToPlayOpen(false)}
            onReplayTutorial={onReplayTutorial}
            variant={payload.variant}
            turnDurationMs={payload.turnDurationMs}
          />
        </Suspense>
      )}
    </form>
  );
}

function useLobbyPlayers(invite: RoomInvite, onlineDraft: OnlineSetupDraft | null) {
  // Appearance + opponent picks persist across sessions (tic-tac-toe:preferences).
  const [initialPrefs] = useState(loadPreferences);
  const [displayName, setDisplayName] = useState<string>(
    () => getOrCreateGuestIdentity().displayName,
  );
  const [color, setColor] = useState<Color>(() => initialPlayerColor(initialPrefs));
  const [playerShape, setPlayerShape] = useState<SymbolShape>(() => initialPlayerShape(initialPrefs));
  const [opponentColor, setOpponentColor] = useState<Color>(() => initialOpponentColor(initialPrefs));
  const [opponentShape, setOpponentShape] = useState<SymbolShape>(() => initialOpponentShape(initialPrefs));
  const [gameMode, setGameMode] = useState<GameMode>(() => onlineDraft?.gameMode ?? initialGameMode(invite));
  const [variant, setVariant] = useState<GameVariant>(() => initialPrefs.variant ?? GameVariants.VANISH);
  const [turnDurationMs, setTurnDurationMs] = useState<number | null>(
    () => initialPrefs.turnDurationMs === undefined ? TURN_DURATION_MS : initialPrefs.turnDurationMs,
  );
  const [aiDifficulty, setAI_Difficulty] = useState<AI_DifficultyType>(() => initialAI_Difficulty(initialPrefs));
  const [opponentName, setOpponentName] = useState<string>(() => initialOpponentName(initialPrefs));

  // Live Online population, plus reachability. Subscribed whenever the
  // lobby is up (not only in Online mode): answering "is anyone playing?"
  // before Quick Match is pressed is the whole point, and a missing relay
  // must read as unreachable on arrival instead of silently enabled tiles.
  const { count: playerCount, serverDown, online, refresh } = usePlayerCount(true, undefined, true);

  const opponentType: PlayerType =
    gameMode === GameModes.VS_COMPUTER ? PlayerTypes.COMPUTER : PlayerTypes.HUMAN;

  const playerSettings: PlayerSettings = useMemo(
    () => ({ displayName, color, playerShape }),
    [displayName, color, playerShape],
  );

  const opponentSettings: OpponentSettings = useMemo(
    () => ({ opponentName, opponentColor, opponentShape, opponentType, aiDifficulty }),
    [opponentName, opponentColor, opponentShape, opponentType, aiDifficulty],
  );

  const handlePlayerSettingsChange = useCallback(
    (next: PlayerSettings) => {
      setDisplayName(next.displayName);
      setColor(next.color);
      setPlayerShape(next.playerShape);
      saveDisplayName(next.displayName);
      const derivedOpponent =
        gameMode !== GameModes.VS_FRIEND
          ? oppositeColor(next.color)
          : next.color === opponentColor
            ? color
            : undefined;
      if (derivedOpponent) setOpponentColor(derivedOpponent);
      savePreferences({
        color: next.color,
        playerShape: next.playerShape,
        ...(derivedOpponent ? { opponentColor: derivedOpponent } : {}),
      });
    },
    [gameMode, color, opponentColor],
  );

  const handleOpponentSettingsChange = useCallback(
    (next: OpponentSettings) => {
      setOpponentName(next.opponentName);
      setAI_Difficulty(next.aiDifficulty);
      setOpponentShape(next.opponentShape);
      // If the opponent picks the user's color, swap so they stay distinct:
      // the user takes the opponent's previous color, the opponent gets the pick.
      const playerColor = next.opponentColor === color ? opponentColor : color;
      if (next.opponentColor === color) setColor(opponentColor);
      setOpponentColor(next.opponentColor);
      savePreferences({
        color: playerColor,
        opponentColor: next.opponentColor,
        opponentName: next.opponentName,
        opponentShape: next.opponentShape,
        aiDifficulty: next.aiDifficulty,
      });
    },
    [color, opponentColor],
  );

  const handleGameModeChange = useCallback(
    (nextMode: GameMode) => {
      setGameMode(nextMode);
      if (nextMode === GameModes.VS_COMPUTER) {
        setOpponentColor(oppositeColor(color));
        setOpponentName(t("lobby.defaultAI"));
      } else if (nextMode === GameModes.VS_FRIEND) {
        // Hydrate the last saved opponent name so Friend mode reopens with it.
        // An empty or invalid saved name used to leave Start permanently
        // disabled with no visible reason, so fall back to a valid default.
        const saved = loadPreferences().opponentName;
        setOpponentName(saved && sanitizeDisplayName(saved) === saved ? saved : t("lobby.defaultPlayer2"));
      }
    },
    [color],
  );

  // A picked Online that proves unreachable falls back to Computer with
  // the reason showing, instead of stranding a dead mode. Render-phase
  // adjustment, not an effect: the condition is false on the re-render, so
  // there is no cascade (the set-state-in-effect lint rule bans the
  // effect form of exactly this). Mirrors handleGameModeChange's Computer
  // branch: opponent returns to the AI trio.
  if (serverDown && !ONLINE_UNAVAILABLE && !invite.present && gameMode === GameModes.ONLINE) {
    setGameMode(GameModes.VS_COMPUTER);
    setOpponentColor(oppositeColor(color));
    setOpponentName(t("lobby.defaultAI"));
  }

  return {
    displayName,
    color,
    playerShape,
    opponentColor,
    opponentShape,
    gameMode,
    variant,
    setVariant,
    turnDurationMs,
    setTurnDurationMs,
    aiDifficulty,
    opponentName,
    opponentType,
    playerSettings,
    opponentSettings,
    handlePlayerSettingsChange,
    handleOpponentSettingsChange,
    handleGameModeChange,
    playerCount,
    serverDown,
    online,
    refresh,
  };
}

function useOnlineMatch(invite: RoomInvite, onlineDraft: OnlineSetupDraft | null) {
  const [onlineRoomId, setOnlineRoomId] = useState<string>(onlineDraft?.onlineRoomId ?? invite.seed);
  // Which dead match-type tile the visitor tapped: its reason shows on
  // demand. Picking a live action clears it.
  const [explainedAction, setExplainedAction] = useState<TurnAction | null>(
    null,
  );
  const [onlineAction, setOnlineAction] = useState<TurnAction>(() =>
    onlineDraft?.onlineAction ?? initialOnlineAction(invite),
  );

  const quickMatchReason = quickMatchBlockReason();
  const actionDeadReason = (action: TurnAction): string | null =>
    action === "quick"
      ? quickMatchReason
      : ONLINE_UNAVAILABLE
        ? t("lobby.backendMissing")
        : null;
  const chooseOnlineAction = (action: TurnAction) => {
    const dead = actionDeadReason(action);
    if (dead) {
      setExplainedAction((cur) => (cur === action ? null : action));
    } else {
      setExplainedAction(null);
      setOnlineAction(action);
    }
  };

  return {
    onlineRoomId,
    setOnlineRoomId,
    onlineAction,
    explainedAction,
    actionDeadReason,
    chooseOnlineAction,
    quickMatchReason,
  };
}

function ExpiredResumeNotice({ onDismiss }: { onDismiss?: () => void }) {
  return (
    <div className="glass-cell flex items-center gap-3 rounded-lg px-3.5 py-2">
      <Clock
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <p role="status" className="min-w-0 flex-1 text-sm text-muted-foreground">
        {t("lobby.resumeExpired")}
      </p>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={onDismiss}
        className="shrink-0"
      >
        {t("update.dismiss")}
      </Button>
    </div>
  );
}

function LobbyCardHeader({
  onOpenPreferences,
  onOpenArchive,
}: {
  onOpenPreferences: () => void;
  onOpenArchive: () => void;
}) {
  return (
    <CardHeader className="flex-row items-center gap-3 px-4 pb-3 pt-4 text-left sm:px-6 sm:pb-5 sm:pt-7">
      <GameMark />
      <div className="min-w-0 flex-1">
        <h1 className="inline-flex w-fit max-w-full flex-col font-display leading-none">
          <span
            aria-hidden="true"
            className="flex w-full items-center gap-1.5 text-lg font-bold tracking-[0.1em] text-muted-foreground sm:gap-2 sm:text-xl"
          >
            <span>Tic</span>
            <span>Tac</span>
            <span className="bg-linear-to-r from-muted-foreground from-45% to-muted-foreground/25 bg-clip-text text-transparent">
              Toe
            </span>
          </span>
          {/* The word does what it says: its tail fades toward the card —
              but the floor stays legible (/60, not /25), otherwise the
              tail vanishes on light glass and reads as a clipped word. */}
          <span
            aria-hidden="true"
            className="mt-0.5 block w-fit bg-linear-to-r from-foreground from-45% to-foreground/60 bg-clip-text pb-0.5 text-[1.375rem] font-extrabold tracking-[-0.03em] text-transparent max-[359px]:text-[1.25rem] min-[400px]:text-[1.5rem] sm:text-[1.625rem]"
          >
            Disappear
          </span>
          <span className="sr-only">Tic Tac Toe Disappear</span>
        </h1>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenArchive}
          aria-label={t("archive.open")}
          title={t("archive.open")}
          className="glass-interactive flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground"
        >
          <History className="size-4.5" aria-hidden="true" />
        </button>
        {/* One control for theme, language, help and the tutorial. It
            opens on the App tab because that is what the masthead icon
            promises; the lobby's identity setup is reached from the
            summary cards below. */}
        <button
          type="button"
          onClick={onOpenPreferences}
          aria-label={t("settings.open")}
          title={t("settings.open")}
          className="glass-interactive flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground"
        >
          <Settings2 className="size-4.5" aria-hidden="true" />
        </button>
      </div>
    </CardHeader>
  );
}

function OnlineMatchSection({
  playerCount,
  onlineAction,
  explainedAction,
  onChooseAction,
  deadReason,
  onlineRoomId,
  onRoomIdChange,
  roomFieldError,
}: {
  playerCount: PlayerCount | null;
  onlineAction: TurnAction;
  explainedAction: TurnAction | null;
  onChooseAction: (action: TurnAction) => void;
  deadReason: (action: TurnAction) => string | null;
  onlineRoomId: string;
  onRoomIdChange: (value: string) => void;
  roomFieldError: string | null;
}) {
  return (
    <div className="flex flex-col gap-3">
      {onlineAction === "quick" && <OnlinePopulation count={playerCount} />}
      <div
        role="radiogroup"
        aria-label={t("lobby.matchType")}
        className="flex flex-col gap-2 sm:grid sm:grid-cols-3"
        onKeyDown={handleRadioGroupKeyDown}
      >
        <OnlineOption
          active={onlineAction === "quick"}
          icon={<Play className="size-5 shrink-0" aria-hidden="true" />}
          label={t("lobby.action.quick")}
          onClick={() => onChooseAction("quick")}
          disabledReason={deadReason("quick") ?? undefined}
          explained={explainedAction === "quick"}
        />
        <OnlineOption
          active={onlineAction === "create"}
          icon={<Plus className="size-5 shrink-0" aria-hidden="true" />}
          label={t("lobby.action.create")}
          onClick={() => onChooseAction("create")}
          disabledReason={deadReason("create") ?? undefined}
          explained={explainedAction === "create"}
        />
        <OnlineOption
          active={onlineAction === "join"}
          icon={<LogIn className="size-5 shrink-0" aria-hidden="true" />}
          label={t("lobby.action.join")}
          onClick={() => onChooseAction("join")}
          disabledReason={deadReason("join") ?? undefined}
          explained={explainedAction === "join"}
        />
      </div>
      {onlineAction === "create" && (
        <Field
          id="room"
          label={t("lobby.roomCustom")}
          inputMode="text"
          autoCapitalize="none"
          enterKeyHint="go"
          icon={<Hash className="h-3.5 w-3.5" />}
          value={onlineRoomId}
          placeholder={t("lobby.roomCustomPlaceholder")}
          maxLength={64}
          hint={t("lobby.roomCustomHint")}
          error={roomFieldError ?? undefined}
          onChange={onRoomIdChange}
        />
      )}
      {onlineAction === "join" && (
        <Field
          id="room"
          label={t("lobby.roomCode")}
          inputMode="text"
          autoCapitalize="none"
          enterKeyHint="go"
          icon={<Hash className="h-3.5 w-3.5" />}
          value={onlineRoomId}
          placeholder={t("lobby.roomCodePlaceholder")}
          maxLength={64}
          hint={t("lobby.roomJoinHint")}
          error={roomFieldError ?? undefined}
          onChange={onRoomIdChange}
        />
      )}
    </div>
  );
}

function InviteRecoveryActions({
  inviteUrl,
  onRetry,
}: {
  inviteUrl: string | null;
  onRetry: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const copyInvite = async () => {
    if (!inviteUrl) return;
    setCopied(false);
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPY_FLASH_MS);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" size="sm" variant="glass" onClick={onRetry}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
          {t("online.tryAgain")}
        </Button>
        {inviteUrl && (
          <Button
            type="button"
            size="sm"
            variant="glass"
            onClick={() => void copyInvite()}
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Link2 className="size-3.5" aria-hidden="true" />
            )}
            {copied ? t("queue.copiedShort") : t("online.copyLink")}
          </Button>
        )}
      </div>
      {copyFailed && (
        <p role="alert" className="text-center text-sm text-destructive">
          {t("queue.copyFailed")}
        </p>
      )}
    </div>
  );
}

function LobbyCardFooter({
  color,
  gameMode,
  onlineAction,
  startDisabled,
  startTitle,
  startReasonId,
  startReason,
  onlineUnavailable,
  hideOnPhone,
  autoFocusStart,
  startRecovery,
}: {
  color: Color;
  gameMode: GameMode;
  onlineAction: TurnAction;
  startDisabled: boolean;
  startTitle: string | undefined;
  startReasonId: string;
  startReason: string | null;
  onlineUnavailable: boolean;
  hideOnPhone: boolean;
  autoFocusStart?: boolean;
  startRecovery?: React.ReactNode;
}) {
  return (
    <CardFooter
      className={cn(
        // Phones: the CTA sits in thumb reach above the home indicator.
        "flex flex-col gap-2 px-4 pb-[max(1rem,var(--inset-bottom))] pt-2 sm:px-6 sm:pb-6 sm:pt-1",
        // A wide-but-short window (a rotated tablet, or any desktop
        // window under 560px tall) is past the `sm:h-auto` breakpoint,
        // so the card sizes to its content and outgrows the scrollport
        // instead of stretching. Pinning the footer to the bottom of
        // that scrollport keeps Start in thumb reach while the settings
        // above scroll underneath. `overflow-clip` on the Card is what
        // allows this: `overflow-hidden` would establish a scroll
        // container and the footer would stick to a box that never
        // scrolls. On phones this is inert — the footer simply sits
        // below the scrolling content already.
        "landscape-short:sticky landscape-short:bottom-0",
        "landscape-short:border-t landscape-short:border-border/60",
        "landscape-short:bg-background/80 landscape-short:backdrop-blur-md",
        "landscape-short:pb-[max(1.25rem,var(--inset-bottom))]",
        hideOnPhone && "max-sm:hidden",
      )}
    >
      <Button
        type="submit"
        size="lg"
        variant="glass"
        autoFocus={autoFocusStart}
        disabled={startDisabled}
        title={startTitle}
        aria-describedby={startReason ? startReasonId : undefined}
        className={cn(
          "h-12 w-full text-base font-bold sm:h-14",
          startDisabled && "cursor-not-allowed opacity-50",
        )}
        style={ctaStyle(color)}
      >
        {gameMode === GameModes.ONLINE ? (
          <>
            <KeyRound className="h-5 w-5" aria-hidden="true" />
            {onlineAction === "quick"
              ? t("lobby.quickMatch")
              : onlineAction === "create"
                ? t("lobby.createRoom")
                : t("lobby.joinRoom")}
          </>
        ) : (
          <>
            <Play className="h-5 w-5" aria-hidden="true" />
            {t("lobby.start")}
          </>
        )}
      </Button>
      {/* Says why Start is disabled. On desktop the text stays out of the
          layout (sr-only) so the 1280x800 view is unchanged, but it is still
          the button's accessible description. */}
      {startReason && (
        <p
          id={startReasonId}
          role={onlineUnavailable ? "status" : undefined}
          className={cn(
            "text-center text-sm text-muted-foreground",
            !onlineUnavailable && "sm:sr-only",
          )}
        >
          {startReason}
        </p>
      )}
      {startRecovery}
    </CardFooter>
  );
}

/**
 * Live population readout for Online mode.
 *
 * Renders nothing until the first successful read: a confident "0 players"
 * while the request is still in flight is worse than no line at all, since
 * it reads as "nobody is playing" and talks people out of pressing Quick
 * Match. Once known, the queue depth is called out separately from the
 * total, because only the queued players are the ones you can actually be
 * matched with.
 */
function OnlinePopulation({ count }: { count: PlayerCount | null }) {
  if (!count) return null;
  const { waiting } = count;
  return (
    <p
      role="status"
      aria-live="polite"
      className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"
    >
      <span
        aria-hidden="true"
        className="inline-flex size-1.5 shrink-0 rounded-full bg-[rgb(var(--player-color))]"
      />
      {waiting === 0
        ? t("lobby.population.empty")
        : waiting === 1
          ? t("lobby.population.one", { count: waiting })
          : t("lobby.population.many", { count: waiting })}
    </p>
  );
}

function OnlineOption({
  active,
  icon,
  label,
  onClick,
  disabledReason,
  explained = false,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  /** When set, the option cannot be picked. Tapping it (or hovering,
      or focusing it and pressing Enter) reveals the reason below instead;
      nothing is shown until asked. */
  disabledReason?: string;
  /** Whether this option's reason is currently revealed. */
  explained?: boolean;
}) {
  const reasonId = useId();
  return (
    <span title={disabledReason} className="contents">
      <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={label}
      data-state={active ? "active" : "inactive"}
      tabIndex={disabledReason ? 0 : active ? 0 : -1}
      aria-disabled={disabledReason ? true : undefined}
      aria-describedby={disabledReason && explained ? reasonId : undefined}
      onClick={onClick}
      className={cn(
        // No check mark: the tile itself is the selection signal — contour
        // (ring-2), highlight (tinted fill), player-color icon. Centered.
        "group relative flex min-h-14 w-full flex-row items-center justify-center gap-3 rounded-lg border px-3.5 py-3 text-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 sm:min-h-[4.5rem] sm:flex-col sm:items-center sm:justify-center sm:gap-1.5 sm:px-2.5 sm:py-2.5",
        disabledReason
          ? "cursor-not-allowed border-border/50 bg-background/30 text-muted-foreground/60 opacity-70"
          : pickerTileClass(active, "strong"),
      )}
    >
      <span
        className={cn(
          "flex min-w-0 items-center justify-center gap-2 transition-colors duration-200 sm:flex-col sm:gap-1.5",
          active && "text-[rgb(var(--player-color))]",
        )}
      >
        {icon}
        <span className="text-sm font-semibold">{label}</span>
      </span>
      {disabledReason && (
        <TriangleAlert
          className="absolute top-1.5 right-1.5 size-4 text-amber-500 dark:text-amber-400"
          aria-hidden="true"
        />
      )}
      </button>
      {disabledReason && explained && (
        <p id={reasonId} role="status" className="text-sm text-muted-foreground sm:col-span-full">
          {disabledReason}
        </p>
      )}
    </span>
  );
}

interface FieldProps {
  id: string;
  label: string;
  icon: React.ReactNode;
  value: string;
  placeholder: string;
  maxLength?: number;
  hint?: string;
  error?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  autoCapitalize?: "characters" | "none";
  enterKeyHint?: "go" | "done";
  onChange: (value: string) => void;
}

function Field({
  id,
  label,
  icon,
  value,
  placeholder,
  maxLength = 20,
  hint,
  error,
  inputMode,
  autoCapitalize,
  enterKeyHint,
  onChange,
}: FieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <label htmlFor={id} className="block" data-invalid={error ? "true" : undefined}>
      <span className="mb-1.5 flex items-center gap-1 text-sm font-semibold tracking-normal text-muted-foreground">
        {icon}
        {label}
      </span>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        enterKeyHint={enterKeyHint}
        className={cn(
          "h-11 w-full rounded-lg border border-input bg-background/60 px-3 text-field outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary",
          error && "border-destructive focus-visible:ring-destructive",
        )}
      />
      {hint && !error && (
        <span id={hintId} className="mt-1.5 block text-sm leading-tight text-muted-foreground">
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} role="alert" className="mt-1.5 block text-sm leading-tight text-destructive">
          {error}
        </span>
      )}
    </label>
  );
}
