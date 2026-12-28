/**
 * Shell for the public demo. A cut-down DashboardLayout: it leaves out sign-up,
 * billing, account, chat and feedback controls, and its sample-data notice
 * cannot be dismissed.
 */

import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BarChart3,
  Database,
  DollarSign,
  GitBranch,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Tag,
  Target,
  Waves,
  Zap,
} from 'lucide-react';
import { Sidebar, type SidebarGroup } from '@/components/primitives/nav/Sidebar';
import { ThemeToggle } from '@/components/primitives/theme/ThemeToggle';

const COPY = {
  en: {
    badge: 'Demo',
    notice: 'Sample data only. Nothing here is a real customer, and changes are turned off.',
    menu: 'Open navigation',
    switchLanguage: 'العربية',
    groups: ['Operate', 'Intelligence'],
    items: {
      overview: 'Overview',
      campaigns: 'Campaigns',
      rules: 'Rules',
      trust: 'Trust Engine',
      emq: 'Signal quality',
      pacing: 'Pacing',
      profit: 'Profit & ROAS',
      cdp: 'Customer data',
      segments: 'Segments',
      audiences: 'Audience sync',
      attribution: 'Attribution',
      reporting: 'Reporting',
    },
  },
  ar: {
    badge: 'نسخة تجريبية',
    notice: 'بيانات نموذجية فقط. لا توجد بيانات عملاء حقيقية، والتعديلات متوقفة.',
    menu: 'فتح القائمة',
    switchLanguage: 'English',
    groups: ['التشغيل', 'التحليلات'],
    items: {
      overview: 'نظرة عامة',
      campaigns: 'الحملات',
      rules: 'القواعد',
      trust: 'محرك الثقة',
      emq: 'جودة الإشارات',
      pacing: 'وتيرة الإنفاق',
      profit: 'الربح و ROAS',
      cdp: 'بيانات العملاء',
      segments: 'الشرائح',
      audiences: 'مزامنة الجماهير',
      attribution: 'الإسناد',
      reporting: 'التقارير',
    },
  },
};

type Copy = (typeof COPY)['en'];

const buildNav = ({ groups, items }: Copy): SidebarGroup[] => [
  {
    id: 'operate',
    label: groups[0],
    items: [
      { label: items.overview, href: '/dashboard/overview', icon: LayoutDashboard },
      { label: items.campaigns, href: '/dashboard/campaigns', icon: Rocket },
      { label: items.rules, href: '/dashboard/rules', icon: Zap },
      { label: items.trust, href: '/dashboard/trust', icon: ShieldCheck },
      { label: items.emq, href: '/dashboard/signal-quality', icon: Waves },
      { label: items.pacing, href: '/dashboard/pacing', icon: Target },
      { label: items.profit, href: '/dashboard/profit', icon: DollarSign },
    ],
  },
  {
    id: 'intelligence',
    label: groups[1],
    items: [
      { label: items.cdp, href: '/dashboard/cdp', icon: Database },
      { label: items.segments, href: '/dashboard/segments', icon: Tag },
      { label: items.audiences, href: '/dashboard/audience-sync', icon: RefreshCw },
      { label: items.attribution, href: '/dashboard/attribution', icon: GitBranch },
      { label: items.reporting, href: '/dashboard/reporting', icon: BarChart3 },
    ],
  },
];

export default function DemoLayout() {
  const { i18n } = useTranslation();
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const isArabic = i18n.language.startsWith('ar');
  const copy = isArabic ? COPY.ar : COPY.en;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background font-sans">
      <div
        role="note"
        className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-primary px-4 py-2 text-center text-sm text-primary-foreground"
      >
        <strong>{copy.badge}</strong>
        <span>{copy.notice}</span>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          brand={<span className="text-lg font-semibold text-foreground">Stratum AI</span>}
          groups={buildNav(copy)}
          currentPath={pathname}
          mobileOpen={mobileOpen}
          onMobileOpenChange={setMobileOpen}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="flex h-16 items-center justify-between border-b border-border px-6">
            <button
              type="button"
              className="rounded-lg p-2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label={copy.menu}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="ms-auto flex items-center gap-3">
              <ThemeToggle />
              <button
                type="button"
                lang={isArabic ? 'en' : 'ar'}
                className="rounded-md border border-border px-3 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => i18n.changeLanguage(isArabic ? 'en' : 'ar')}
              >
                {copy.switchLanguage}
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-6 lg:p-8">
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
}
