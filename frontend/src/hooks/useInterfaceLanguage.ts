/**
 * The language the interface is showing. In Arabic it changes only once the
 * dictionary has loaded, so using it as a React key redraws the page one time,
 * fully translated.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { arabicReady, isArabic, loadArabic } from '@/i18n/tx';

export function useInterfaceLanguage(): string {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const [shown, setShown] = useState(language);

  useEffect(() => {
    if (!isArabic(language) || arabicReady()) {
      setShown(language);
      return;
    }
    let current = true;
    const show = () => {
      // The suffix forces a redraw when Arabic was already the first language.
      if (current) setShown(`${language}+ui`);
    };
    // If the dictionary cannot load, the English text stays readable.
    loadArabic().then(show, show);
    return () => {
      current = false;
    };
  }, [language]);

  return shown;
}
