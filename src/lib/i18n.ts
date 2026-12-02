import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from '../locales/en.json';
import pt from '../locales/pt.json';

// Handle cases where JSON plugin might export differently in production
const getTranslations = (mod: unknown) => {
  const m = mod as { translation?: Record<string, unknown>; default?: { translation?: Record<string, unknown> } };
  return m?.translation || m?.default?.translation || (mod as Record<string, unknown>);
};

const resources = {
  en: { translation: getTranslations(en) },
  pt: { translation: getTranslations(pt) }
};

const i18nConfig = {
  resources,
  fallbackLng: 'pt',
  supportedLngs: ['pt', 'en'],
  interpolation: {
    escapeValue: false
  },
  detection: {
    order: ['querystring', 'localStorage', 'cookie', 'navigator', 'htmlTag'],
    caches: ['localStorage', 'cookie']
  }
};

// Keep initial client render aligned with SSR ('pt') to prevent React hydration errors,
// then apply the user's persisted/detected language right after hydration mounts.
if (typeof window !== 'undefined') {
  i18n.use(LanguageDetector).use(initReactI18next).init({
    ...i18nConfig,
    lng: 'pt',
  });
} else {
  i18n.use(initReactI18next).init({
    ...i18nConfig,
    lng: 'pt',
  });
}

export function applyDetectedClientLanguage() {
  if (typeof window === 'undefined') return;
  try {
    const queryLang = new URLSearchParams(window.location.search).get('lng');
    const saved = queryLang || window.localStorage.getItem('i18nextLng');
    const candidate = saved || window.navigator.language || 'pt';
    const normalized = candidate.toLowerCase().startsWith('en') ? 'en' : 'pt';
    if (normalized !== i18n.language) {
      void i18n.changeLanguage(normalized);
    }
  } catch {
    // ignore storage/navigator access errors
  }
}

export default i18n;
