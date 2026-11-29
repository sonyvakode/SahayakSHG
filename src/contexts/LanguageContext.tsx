import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LanguageCode } from '../types';
import { SPEECH_LOCALES, translate } from '../utils/i18n';
import { useAuth } from './AuthContext';

interface LanguageContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: string) => string;
  speakText: (text: string, langOverride?: LanguageCode) => { supported: boolean; voiceFound: boolean; message?: string };
  pauseSpeaking: () => void;
  resumeSpeaking: () => void;
  stopSpeaking: () => void;
  isSpeaking: boolean;
  isPaused: boolean;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (user?.preferred_language) {
      setLanguage(user.preferred_language);
    }
  }, [user?.preferred_language]);

  const t = useCallback((key: string) => translate(language, key), [language]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setIsPaused(false);
  }, []);

  const pauseSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      setIsPaused(true);
    }
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
    }
  }, []);

  const speakText = useCallback(
    (text: string, langOverride?: LanguageCode) => {
      const targetLang = langOverride || language;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return {
          supported: false,
          voiceFound: false,
          message: translate(targetLang, 'tts.unavailable'),
        };
      }

      window.speechSynthesis.cancel();
      setIsPaused(false);
      const locale = SPEECH_LOCALES[targetLang];
      const voices = window.speechSynthesis.getVoices();
      const langPrefix = locale.split('-')[0].toLowerCase();
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = locale;
      utterance.rate = 0.94;
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }

      utterance.onstart = () => {
        setIsSpeaking(true);
        setIsPaused(false);
      };
      utterance.onend = () => {
        setIsSpeaking(false);
        setIsPaused(false);
      };
      utterance.onerror = () => {
        setIsSpeaking(false);
        setIsPaused(false);
      };

      window.speechSynthesis.speak(utterance);

      const voiceFound = Boolean(matchedVoice) || voices.length === 0;
      return {
        supported: true,
        voiceFound,
        message: !matchedVoice && voices.length > 0 ? translate(targetLang, 'tts.unavailable') : undefined,
      };
    },
    [language],
  );

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        t,
        speakText,
        pauseSpeaking,
        resumeSpeaking,
        stopSpeaking,
        isSpeaking,
        isPaused,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider');
  return ctx;
}
