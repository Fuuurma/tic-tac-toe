import type { Locale } from "@/lib/preferences";
import { en, type StringKey } from "./en";

type Dictionary = Record<StringKey, string>;

const dictionaries: Partial<Record<Locale, Dictionary>> = { en };

let current: Locale = "en";
const listeners = new Set<() => void>();

export interface LocaleSnapshot {
  locale: Locale;
  revision: number;
}

let snapshot: LocaleSnapshot = { locale: current, revision: 0 };

function emitLocaleChange(): void {
  snapshot = { locale: current, revision: snapshot.revision + 1 };
  for (const listener of [...listeners]) listener();
}

export function getLocale(): Locale {
  return current;
}

export function getLocaleSnapshot(): LocaleSnapshot {
  return snapshot;
}

export function publishLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  emitLocaleChange();
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export type StringVars = Record<string, string | number>;

export function translate(locale: Locale, key: StringKey, vars?: StringVars): string {
  const template = dictionaries[locale]?.[key] ?? en[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ""));
}

export function t(key: StringKey, vars?: StringVars): string {
  return translate(current, key, vars);
}

export const dictionaryLoaders: Record<Locale, () => Promise<Dictionary>> = {
  en: () => Promise.resolve(en),
  es: () => import("./es").then((module) => module.es),
};

const pendingLoads = new Map<Locale, Promise<Dictionary | null>>();

export function loadDictionary(locale: Locale): Promise<Dictionary | null> {
  const loaded = dictionaries[locale];
  if (loaded) return Promise.resolve(loaded);
  const inFlight = pendingLoads.get(locale);
  if (inFlight) return inFlight;
  const request = dictionaryLoaders[locale]()
    .then((dictionary) => {
      dictionaries[locale] = dictionary;
      emitLocaleChange();
      return dictionary;
    })
    .catch(() => null)
    .finally(() => {
      pendingLoads.delete(locale);
    });
  pendingLoads.set(locale, request);
  return request;
}
