import React, { createContext, useContext, useEffect, useState } from "react";
import { Lang, translate } from "./ui_strings";

const STORAGE_KEY = "label_saathi_lang";

interface LanguageContextValue {
  language: Lang;
  setLanguage: (lang: Lang) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function readStoredLanguage(): Lang {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    if (val === "hi" || val === "en") return val;
  } catch {
    // Ignore storage errors
  }
  return "en";
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Lang>(readStoredLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    if (language === "hi") {
      document.documentElement.classList.add("lang-hi");
    } else {
      document.documentElement.classList.remove("lang-hi");
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Ignore storage errors
    }
  }, [language]);

  const setLanguage = (next: Lang) => setLanguageState(next);
  const t = (key: string, params?: Record<string, string | number>) =>
    translate(language, key, params);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within LanguageProvider");
  }
  return ctx;
}
