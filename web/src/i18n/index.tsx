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
