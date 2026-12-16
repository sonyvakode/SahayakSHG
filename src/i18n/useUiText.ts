import { useCallback } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { translateUiCopy } from './translations';

export function useUiText(): (text: string) => string {
  const { language } = useLanguage();
  return useCallback((text: string) => translateUiCopy(language, text), [language]);
}
