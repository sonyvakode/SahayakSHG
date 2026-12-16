import React from 'react';
import { LANGUAGE_CODES, LANGUAGE_LABELS } from '../i18n/translations';
import { useUiText } from '../i18n/useUiText';

export function LanguageOptions() {
  const tUi = useUiText();
  return (
    <>
      {LANGUAGE_CODES.map((code) => (
        <option key={code} value={code}>
          {tUi(LANGUAGE_LABELS[code])}
        </option>
      ))}
    </>
  );
}
