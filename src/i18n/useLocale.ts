import { create } from 'zustand';
import {
  en,
  type Catalog,
  type Locale,
  type LocaleMode,
  type TranslationKey,
  type TranslationParams,
} from './locales';

const STORAGE_KEY = 'geocarto-locale';

/** Catalogs in memory. English is always there, as the fallback for the others. */
export const catalogs: { en: Catalog; fr?: Catalog } = { en };

async function loadCatalog(locale: Locale): Promise<void> {
  if (catalogs[locale]) return;
  try {
    catalogs.fr = (await import('./fr')).fr;
  } catch {
    // Offline before the language was ever cached: stay in English.
  }
}

function safeRead(): LocaleMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'en' || value === 'fr' || value === 'auto' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

function safeWrite(value: LocaleMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* sandboxed browsers throw on localStorage */
  }
}

function browserLocale(): Locale {
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  return languages.some((language) => language.toLowerCase().startsWith('fr')) ? 'fr' : 'en';
}

function resolvedLocale(mode: LocaleMode): Locale {
  return mode === 'auto' ? browserLocale() : mode;
}

function applyDocumentLanguage(locale: Locale): void {
  document.documentElement.lang = locale;
}

function formatMessage(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  );
}

interface LocaleState {
  mode: LocaleMode;
  locale: Locale;
  /** Switch language; resolves once its catalog is loaded and applied. */
  setMode: (mode: LocaleMode) => Promise<void>;
  t: (key: TranslationKey, params?: TranslationParams) => string;
}

const initialMode = safeRead();
const initialLocale = resolvedLocale(initialMode);
applyDocumentLanguage(initialLocale);
// Other modules translate while they load (the name of a blank project), so the
// catalog has to be there before any of them runs.
if (!catalogs[initialLocale]) await loadCatalog(initialLocale);

export const useLocale = create<LocaleState>((set, get) => ({
  mode: initialMode,
  locale: initialLocale,
  setMode: (mode) => {
    const locale = resolvedLocale(mode);
    safeWrite(mode);
    const apply = () => {
      applyDocumentLanguage(locale);
      set({ mode, locale });
    };
    if (catalogs[locale]) {
      apply();
      return Promise.resolve();
    }
    set({ mode });
    return loadCatalog(locale).then(() => {
      // Ignore a catalog that arrives after the user picked another language.
      if (get().mode === mode) apply();
    });
  },
  t: (key, params) => formatMessage((catalogs[get().locale] ?? en)[key], params),
}));

export function translate(key: TranslationKey, params?: TranslationParams): string {
  return useLocale.getState().t(key, params);
}

export function localeNumber(value: number): string {
  return value.toLocaleString(useLocale.getState().locale === 'fr' ? 'fr-FR' : 'en-US');
}
