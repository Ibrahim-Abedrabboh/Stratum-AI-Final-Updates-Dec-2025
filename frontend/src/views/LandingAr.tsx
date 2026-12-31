/**
 * Arabic home page: the same page as `/`, opened in Arabic, with the Arabic
 * onboarding chat (it opens on click only).
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OnboardingChat, OnboardingChatButton } from '@/components/onboarding';
import Landing from './Landing';

// The app remounts when the language changes. Switch once, so a visitor can
// still choose English from the menu.
let switchedToArabic = false;

export default function LandingAr() {
  const [chatOpen, setChatOpen] = useState(false);
  const { i18n } = useTranslation();

  useEffect(() => {
    if (switchedToArabic) return;
    switchedToArabic = true;
    void i18n.changeLanguage('ar');
  }, [i18n]);

  return (
    <>
      <Landing />
      {!chatOpen && <OnboardingChatButton onClick={() => setChatOpen(true)} pulse={true} />}
      <OnboardingChat isOpen={chatOpen} onClose={() => setChatOpen(false)} language="ar" />
    </>
  );
}
