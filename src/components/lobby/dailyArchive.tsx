import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CalendarDays, Check } from "lucide-react";
import { PLAYER_CONFIG, PlayerSymbol, localIsoDate } from "@/game/constants";
import { isGameActive, type GameState } from "@/game/logic";
import { hasSolvedDaily } from "@/lib/dailyPuzzleRecord";
import { pickerTileClass } from "@/lib/pickerClasses";
import { cn } from "@/lib/utils";
import { t, useStrings } from "@/i18n/language";
import type { StringKey } from "@/i18n/en";
import { Board } from "@/components/game/board";
import { Button } from "@/components/ui/button";
import { useDismissOnOutsidePress } from "@/hooks/useDismissOnOutsidePress";
import {
  PickerDisclosureRoot,
  PickerPanel,
  PickerTrigger,
} from "./pickerDisclosure";
import {
  archivePracticeMove,
  archivePuzzlePosition,
  dailyArchiveDates,
  dailyArchiveDays,
  type ArchiveAiMove,
  type DailyArchiveDay,
} from "@/lib/dailyArchive";

const WEEKDAY_KEYS: StringKey[] = [
  "archive.weekday.0",
  "archive.weekday.1",
  "archive.weekday.2",
  "archive.weekday.3",
  "archive.weekday.4",
  "archive.weekday.5",
  "archive.weekday.6",
];

interface DailyArchiveProps {
  todayIso?: string;
  aiMove?: ArchiveAiMove;
}

export function DailyArchive({ todayIso = localIsoDate(), aiMove }: DailyArchiveProps) {
  useStrings();
  const [open, setOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [solvedDates, setSolvedDates] = useState<ReadonlySet<string>>(
    () => new Set(dailyArchiveDates(todayIso).filter((date) => hasSolvedDaily(date))),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const days = useMemo(
    () => dailyArchiveDays(todayIso, solvedDates),
    [todayIso, solvedDates],
  );

  const close = () => {
    setOpen(false);
    setSelectedDate(null);
  };

  useDismissOnOutsidePress(rootRef, open, close);

  const toggle = () => {
    if (open) {
      close();
      return;
    }
    setSolvedDates(
      new Set(dailyArchiveDates(todayIso).filter((date) => hasSolvedDaily(date))),
    );
    setOpen(true);
  };

  const solvedCount = days.filter((day) => day.solved).length;

  return (
    <PickerDisclosureRoot
      ref={rootRef}
      open={open}
      onEscape={() => {
        if (selectedDate !== null) {
          setSelectedDate(null);
        } else {
          setOpen(false);
        }
        triggerRef.current?.focus();
      }}
      className="flex flex-col gap-2"
    >
      <PickerTrigger
        ref={triggerRef}
        open={open}
        controls={panelId}
        onToggle={toggle}
        label={t("archive.open")}
        ariaLabel={t("archive.open")}
        preview={
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        }
        valueText={t("archive.openCount", { count: solvedCount })}
      />
      <PickerPanel id={panelId} open={open}>
        {selectedDate !== null ? (
          <ArchivePractice
            isoDate={selectedDate}
            aiMove={aiMove}
            onExit={() => {
              setSelectedDate(null);
              triggerRef.current?.focus();
            }}
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            <p className="text-xs leading-snug text-muted-foreground">
              {t("archive.intro")}
            </p>
            <ArchiveCalendar days={days} onPick={setSelectedDate} />
          </div>
        )}
      </PickerPanel>
    </PickerDisclosureRoot>
  );
}

function ArchiveCalendar({
  days,
  onPick,
}: {
  days: DailyArchiveDay[];
  onPick: (isoDate: string) => void;
}) {
  useStrings();
  const leadingBlanks = days.length > 0 ? days[0].weekday : 0;
  return (
    <div
      role="group"
      aria-label={t("archive.calendarLabel")}
      className="grid grid-cols-7 gap-1.5"
    >
      {WEEKDAY_KEYS.map((key, weekday) => (
        <span
          key={`weekday-${weekday}`}
          aria-hidden="true"
          className="text-center text-[11px] font-semibold text-muted-foreground"
        >
          {t(key)}
        </span>
      ))}
      {Array.from({ length: leadingBlanks }, (_, index) => (
        <span key={`blank-${index}`} aria-hidden="true" />
      ))}
      {days.map((day) => (
        <button
          key={day.isoDate}
          type="button"
          aria-label={t("archive.dayLabel", {
            date: day.isoDate,
            status: day.solved ? t("archive.solved") : t("archive.unsolved"),
          })}
          aria-current={day.isToday ? "date" : undefined}
          onClick={() => onPick(day.isoDate)}
          className={cn(
            "relative flex aspect-square min-h-11 items-center justify-center rounded-lg border text-sm font-semibold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
            pickerTileClass(day.isToday),
          )}
        >
          <span aria-hidden="true">{Number(day.isoDate.slice(8))}</span>
          {day.solved && (
            <Check
              aria-hidden="true"
              className="absolute right-0.5 top-0.5 size-3 text-[rgb(var(--player-color))]"
            />
          )}
        </button>
      ))}
    </div>
  );
}

function ArchivePractice({
  isoDate,
  aiMove,
  onExit,
}: {
  isoDate: string;
  aiMove?: ArchiveAiMove;
  onExit: () => void;
}) {
  useStrings();
  const [state, setState] = useState<GameState | null>(() =>
    archivePuzzlePosition(isoDate),
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const active = state !== null && isGameActive(state);

  const colors = useMemo(
    () => ({
      [PlayerSymbol.X]:
        state?.players[PlayerSymbol.X].color ?? PLAYER_CONFIG[PlayerSymbol.X].defaultColor,
      [PlayerSymbol.O]:
        state?.players[PlayerSymbol.O].color ?? PLAYER_CONFIG[PlayerSymbol.O].defaultColor,
    }),
    [state],
  );

  const shapes = useMemo(
    () => ({
      [PlayerSymbol.X]:
        state?.players[PlayerSymbol.X].shape ?? PLAYER_CONFIG[PlayerSymbol.X].defaultShape,
      [PlayerSymbol.O]:
        state?.players[PlayerSymbol.O].shape ?? PLAYER_CONFIG[PlayerSymbol.O].defaultShape,
    }),
    [state],
  );

  useEffect(() => {
    if (!active) backRef.current?.focus();
  }, [active]);

  const status =
    state === null
      ? t("archive.practiceUnavailable")
      : state.winner === PlayerSymbol.X
        ? t("archive.practiceWon")
        : state.winner === PlayerSymbol.O
          ? t("archive.practiceLost")
          : !active
            ? t("archive.practiceDraw")
            : t("archive.practiceTurn");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-sm font-bold tracking-tight text-foreground focus:outline-none"
        >
          {t("archive.practiceTitle", { date: isoDate })}
        </h3>
        <span className="rounded-full border border-border/70 bg-background/60 px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
          {t("archive.practice")}
        </span>
      </div>
      <p className="text-xs leading-snug text-muted-foreground">
        {t("archive.practiceNote")}
      </p>
      <p role="status" className="min-h-5 text-sm text-foreground">
        {status}
      </p>
      {state && (
        <div className="mx-auto w-full max-w-64">
          <Board
            board={state.board}
            colors={colors}
            shapes={shapes}
            winningCombination={state.winningCombination}
            nextToRemove={state.nextToRemove}
            previewPlayer={active ? state.currentPlayer : undefined}
            previewColor={active ? colors[state.currentPlayer] : undefined}
            previewShape={active ? shapes[state.currentPlayer] : undefined}
            disabled={!active}
            disabledReason={!active ? status : undefined}
            showVanish
            onCellClick={(index) =>
              setState((current) =>
                current ? archivePracticeMove(current, index, aiMove) : current,
              )
            }
          />
        </div>
      )}
      <Button ref={backRef} type="button" variant="outline" className="w-full" onClick={onExit}>
        {t("archive.back")}
      </Button>
    </div>
  );
}
