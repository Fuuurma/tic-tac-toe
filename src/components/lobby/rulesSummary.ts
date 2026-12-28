import { t } from "@/i18n/language";

export const clockShortLabel = (value: number | null): string =>
  value === null ? t("timer.off") : `${value / 1000}s`;

export const rulesSummary = (variantLabel: string, duration: number | null) =>
  `${variantLabel} · ${clockShortLabel(duration)}`;
