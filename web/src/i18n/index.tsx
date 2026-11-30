import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { es } from './es';
import { en } from './en';

/** Same shape as the Spanish dictionary, but every string is just a string. */
export type Shape<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => string
    ? (...args: A) => string
    : T[K] extends string
      ? string
      : Shape<T[K]>;
};

export type Lang = 'es' | 'en';

const dictionaries: Record<Lang, Shape<typeof es>> = { es, en };

export function translator(lang: Lang): Shape<typeof es> {
  return dictionaries[lang] ?? es;
}

const LangContext = createContext<Lang>('es');

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

/** `const t = useT()` then `t.nav.home`. */
export function useT(): Shape<typeof es> {
  const lang = useContext(LangContext);
  return useMemo(() => translator(lang), [lang]);
}

export function useLang(): Lang {
  return useContext(LangContext);
}

/** Locale-aware date label ("Viernes, 27 nov"). */
export function formatDay(iso: string, lang: Lang, opts: Intl.DateTimeFormatOptions = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...opts,
  }).format(date);
}

/** ISO-8601 week number of a `YYYY-MM-DD` day (Monday first, week 1 holds the first Thursday). */
export function isoWeek(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  target.setUTCDate(target.getUTCDate() + 3 - ((target.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The ISO day a daily note stands for, or null for any other object. */
export function journalDayOf(object: { type_id?: string; title?: string } | null | undefined): string | null {
  if (!object || object.type_id !== 'journal' || !ISO_DAY.test(object.title ?? '')) return null;
  return object.title ?? null;
}

/** Long label of a day ("Lunes, 30 de noviembre"), the title a daily note shows. */
export function longDay(iso: string, lang: Lang): string {
  const label = formatDay(iso, lang, { month: 'long', weekday: 'long' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Title an object shows anywhere in the UI: a daily note reads as its day, an empty title as the
 * untitled placeholder. The stored title stays the ISO date (`spec/object.md`).
 */
export function objectTitle(
  object: { type_id?: string; title?: string } | null | undefined,
  lang: Lang,
  untitled: string,
): string {
  const day = journalDayOf(object);
  if (day) return longDay(day, lang);
  return object?.title || untitled;
}
