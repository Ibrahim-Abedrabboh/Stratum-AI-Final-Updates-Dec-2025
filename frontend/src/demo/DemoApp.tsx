/**
 * Routes for the public demo. Only pages with sample data are listed, so
 * sign-up, login, checkout and admin screens are not in the bundle at all.
 */

import { lazy } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { UpgradePromptProvider } from '@/components/billing/UpgradePromptProvider';
import { ThemeProvider } from '@/components/primitives/theme/ThemeProvider';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { LazyRoute } from '@/components/ui/LazyRoute';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/contexts/AuthContext';
import { DemoProvider } from '@/contexts/DemoContext';
import { DirectionProvider } from '@radix-ui/react-direction';
import { useDocumentDirection } from '@/hooks/useDocumentDirection';
import { useInterfaceLanguage } from '@/hooks/useInterfaceLanguage';
import { isArabic } from '@/i18n/tx';
import DemoLayout from './DemoLayout';

const PAGES = [
  { path: 'overview', Page: lazy(() => import('@/views/dashboard/Overview')) },
  { path: 'campaigns', Page: lazy(() => import('@/views/Campaigns')) },
  { path: 'campaigns/:id', Page: lazy(() => import('@/views/CampaignDetail')) },
  { path: 'rules', Page: lazy(() => import('@/views/Rules')) },
  { path: 'trust', Page: lazy(() => import('@/views/tenant/Overview')) },
  { path: 'signal-quality', Page: lazy(() => import('@/views/EMQDiagnostics')) },
  { path: 'pacing', Page: lazy(() => import('@/views/tenant/Pacing')) },
  { path: 'profit', Page: lazy(() => import('@/views/tenant/ProfitROAS')) },
  { path: 'attribution', Page: lazy(() => import('@/views/tenant/Attribution')) },
  { path: 'reporting', Page: lazy(() => import('@/views/tenant/Reporting')) },
  { path: 'cdp', Page: lazy(() => import('@/views/cdp/CDPDashboard')) },
  { path: 'segments', Page: lazy(() => import('@/views/cdp/CDPSegments')) },
  { path: 'audience-sync', Page: lazy(() => import('@/views/cdp/CDPAudienceSync')) },
];

/**
 * Paths the real pages link to. The demo gives these pages their own top-level
 * paths so the sidebar highlights one item at a time.
 */
const REDIRECTS = {
  'trust/emq': 'signal-quality',
  'cdp/segments': 'segments',
  'cdp/audience-sync': 'audience-sync',
};

const HOME = '/dashboard/overview';

function NotInDemo() {
  const { i18n } = useTranslation();
  const isArabic = i18n.language.startsWith('ar');
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <h1 className="text-2xl font-semibold text-foreground">
        {isArabic ? 'هذه الصفحة غير متاحة في النسخة التجريبية' : 'This page is not part of the demo'}
      </h1>
      <Link to={HOME} className="mt-4 inline-block text-primary hover:underline">
        {isArabic ? 'العودة إلى النظرة العامة' : 'Back to Overview'}
      </Link>
    </div>
  );
}

export default function DemoApp() {
  useDocumentDirection();
  // As in App: a new key redraws the page when the language changes.
  const interfaceLanguage = useInterfaceLanguage();
  return (
    <DirectionProvider dir={isArabic(interfaceLanguage) ? 'rtl' : 'ltr'}>
    <HelmetProvider>
      <ThemeProvider>
        <AuthProvider>
          <DemoProvider>
            <TooltipProvider delayDuration={300}>
              {/* Overview reads this context; the demo never triggers a prompt. */}
              <UpgradePromptProvider>
                <Routes key={interfaceLanguage}>
                  <Route path="/" element={<Navigate to={HOME} replace />} />
                  {/* AuthContext sends idle visitors here. */}
                  <Route path="/login" element={<Navigate to={HOME} replace />} />
                  <Route element={<DemoLayout />}>
                    <Route path="/dashboard" element={<Navigate to={HOME} replace />} />
                    {Object.entries(REDIRECTS).map(([from, to]) => (
                      <Route
                        key={from}
                        path={`/dashboard/${from}`}
                        element={<Navigate to={`/dashboard/${to}`} replace />}
                      />
                    ))}
                    {PAGES.map(({ path, Page }) => (
                      <Route
                        key={path}
                        path={`/dashboard/${path}`}
                        element={
                          <ErrorBoundary message="This demo page could not be shown.">
                            <LazyRoute>
                              <Page />
                            </LazyRoute>
                          </ErrorBoundary>
                        }
                      />
                    ))}
                    <Route path="*" element={<NotInDemo />} />
                  </Route>
                </Routes>
              </UpgradePromptProvider>
              <Toaster />
            </TooltipProvider>
          </DemoProvider>
        </AuthProvider>
      </ThemeProvider>
    </HelmetProvider>
    </DirectionProvider>
  );
}
