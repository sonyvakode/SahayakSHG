import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { LANGUAGE_CODES, LANGUAGE_LABELS } from '../i18n/translations';
import type { LanguageCode } from '../types';
import { useUiText } from '../i18n/useUiText';

export function LanguageSelector({ className = '' }: { className?: string }) {
  const { language, setLanguage } = useLanguage();
  const tUi = useUiText();
  return (
    <select
      aria-label={tUi('Select Language')}
      value={language}
      onChange={(event) => setLanguage(event.target.value as LanguageCode)}
      className={className}
    >
      {LANGUAGE_CODES.map((code) => (
        <option key={code} value={code}>
          {tUi(LANGUAGE_LABELS[code])}
        </option>
      ))}
    </select>
  );
}
