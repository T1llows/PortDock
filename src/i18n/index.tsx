import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { en } from "./en";
import { es } from "./es";
import {
  DEFAULT_LANGUAGE,
  type Language,
  type TranslationKey,
  type TranslationParams,
  type TranslationSchema,
} from "./types";

const STORAGE_KEY = "portdock:language";

const DICTIONARIES: Record<Language, TranslationSchema> = { es, en };

const LOCALES: Record<Language, string> = {
  es: "es-ES",
  en: "en-US",
};

export function normalizeLanguage(value: unknown): Language | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "es" || trimmed === "en") return trimmed;
  return null;
}

export function getCachedLanguage(): Language {
  try {
    return normalizeLanguage(localStorage.getItem(STORAGE_KEY)) ?? DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function applyLanguageToDocument(lang: Language): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
  }
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors (e.g. private context).
  }
}

/** Applies the last known language before the first React paint. */
export function applyCachedLanguage(): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = getCachedLanguage();
  }
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    const val = params[token];
    return val !== undefined ? String(val) : match;
  });
}

export interface I18nContextValue {
  language: Language;
  locale: string;
  setLanguage: (lang: Language) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  formatDate: (isoOrMs: string | number | null | undefined) => string;
  formatBytes: (bytes: number) => string;
  formatMb: (bytes: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(getCachedLanguage);

  useEffect(() => {
    applyLanguageToDocument(language);
  }, [language]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    applyLanguageToDocument(lang);
  }, []);

  const locale = LOCALES[language];

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => {
      const dictionary = DICTIONARIES[language];
      const template = dictionary[key] ?? es[key];
      return interpolate(template, params);
    },
    [language],
  );

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    [locale],
  );

  const formatDate = useCallback(
    (isoOrMs: string | number | null | undefined): string => {
      if (isoOrMs === null || isoOrMs === undefined || isoOrMs === "") {
        return "—";
      }
      const date = new Date(isoOrMs);
      if (Number.isNaN(date.getTime())) {
        return String(isoOrMs);
      }
      return dateFormatter.format(date);
    },
    [dateFormatter],
  );

  const formatBytes = useCallback(
    (bytes: number): string => {
      if (bytes <= 0) return "0 B";
      const units = ["B", "KB", "MB", "GB"];
      const idx = Math.min(
        Math.floor(Math.log(bytes) / Math.log(1024)),
        units.length - 1,
      );
      const value = bytes / Math.pow(1024, idx);
      const num = new Intl.NumberFormat(locale, {
        minimumFractionDigits: idx === 0 ? 0 : 1,
        maximumFractionDigits: idx === 0 ? 0 : 1,
      }).format(value);
      return `${num} ${units[idx]}`;
    },
    [locale],
  );

  const formatMb = useCallback(
    (bytes: number): string => {
      const value = bytes / (1024 * 1024);
      const num = new Intl.NumberFormat(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(value);
      return `${num} MB`;
    },
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      locale,
      setLanguage,
      t,
      formatDate,
      formatBytes,
      formatMb,
    }),
    [language, locale, setLanguage, t, formatDate, formatBytes, formatMb],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return ctx;
}

export type { Language, TranslationKey, TranslationParams, TranslationSchema };
