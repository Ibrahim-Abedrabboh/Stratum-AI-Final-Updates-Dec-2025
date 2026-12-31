/**
 * CMS Layout
 * Dedicated layout for the Content Management System
 */

import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import {
  ArrowLeftOnRectangleIcon,
  Bars3Icon,
  ChevronDownIcon,
  Cog6ToothIcon,
  CurrencyDollarIcon,
  DocumentTextIcon,
  EnvelopeIcon,
  HomeIcon,
  PencilSquareIcon,
  QuestionMarkCircleIcon,
  RectangleStackIcon,
  SparklesIcon,
  TagIcon,
  UserCircleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';
import { useCMSPermissions, CMSPermissions } from '@/hooks/useCMSPermissions';
import { UsersIcon } from '@heroicons/react/24/outline';
import { tx } from '@/i18n/tx';

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  badge?: string;
  /** Permission key required to see this item (null = always visible) */
  permission?: keyof CMSPermissions | null;
}

const navigation: NavItem[] = [
  { name: 'Dashboard', href: '/cms', icon: HomeIcon, permission: null },
  { name: 'Posts', href: '/cms/posts', icon: DocumentTextIcon, permission: 'view_own_posts' },
  { name: 'Pages', href: '/cms/pages', icon: RectangleStackIcon, permission: 'manage_pages' },
  { name: 'Categories', href: '/cms/categories', icon: TagIcon, permission: 'manage_categories' },
  { name: 'Authors', href: '/cms/authors', icon: UserCircleIcon, permission: 'manage_authors' },
  { name: 'Contact Submissions', href: '/cms/contacts', icon: EnvelopeIcon, permission: 'view_all_posts' },
];

const landingContent: NavItem[] = [
  { name: 'Features', href: '/cms/landing/features', icon: SparklesIcon, permission: 'manage_pages' },
  { name: 'FAQ', href: '/cms/landing/faq', icon: QuestionMarkCircleIcon, permission: 'manage_pages' },
  { name: 'Pricing', href: '/cms/landing/pricing', icon: CurrencyDollarIcon, permission: 'manage_pages' },
];

export default function CMSLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { hasPermission } = useCMSPermissions();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [landingExpanded, setLandingExpanded] = useState(
    location.pathname.includes('/cms/landing')
  );

  // Filter navigation items based on CMS permissions
  const filteredNavigation = navigation.filter(
    (item) => !item.permission || hasPermission(item.permission)
  );
  const filteredLandingContent = landingContent.filter(
    (item) => !item.permission || hasPermission(item.permission)
  );

  const handleLogout = () => {
    logout();
    navigate('/cms-login');
  };

  const isActive = (href: string) => {
    if (href === '/cms') {
      return location.pathname === '/cms';
    }
    return location.pathname.startsWith(href);
  };

  const NavContent = () => (
    <>
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 py-6 border-b border-foreground/10">
        <div className="w-7 h-7 flex-shrink-0 rounded-xl bg-primary flex items-center justify-center">
          <PencilSquareIcon className="w-6 h-6 text-foreground" />
        </div>
        <div>
          <span className="text-lg font-bold text-foreground">{tx('Stratum')}</span>
          <span className="text-lg font-light text-purple-400 ms-1">{tx('CMS')}</span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {/* Main nav */}
        <div className="space-y-1">
          {filteredNavigation.map((item) => (
            <NavLink
              key={item.name}
              to={item.href}
              end={item.href === '/cms'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive: active }) =>
                cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                  active || isActive(item.href)
                    ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                    : 'text-foreground/60 hover:text-foreground hover:bg-foreground/5'
                )
              }
            >
              <item.icon className="w-5 h-5" />
              {tx(item.name)}
              {item.badge && (
                <span className="ms-auto text-xs bg-orange-500/20 text-orange-400 px-2 py-0.5 rounded-full">
                  {tx(item.badge)}
                </span>
              )}
            </NavLink>
          ))}
        </div>

        {/* Landing Content Section */}
        {filteredLandingContent.length > 0 && (
        <div className="pt-4 mt-4 border-t border-foreground/10">
          <button
            onClick={() => setLandingExpanded(!landingExpanded)}
            className="flex items-center justify-between w-full px-3 py-2 text-sm font-medium text-foreground/60 hover:text-foreground"
          >
            <span>{tx('Landing Content')}</span>
            <ChevronDownIcon
              className={cn('w-4 h-4 transition-transform', landingExpanded && 'rotate-180')}
            />
          </button>
          {landingExpanded && (
            <div className="mt-1 space-y-1">
              {filteredLandingContent.map((item) => (
                <NavLink
                  key={item.name}
                  to={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive: active }) =>
                    cn(
                      'flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ms-2',
                      active
                        ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                        : 'text-foreground/50 hover:text-foreground hover:bg-foreground/5'
                    )
                  }
                >
                  <item.icon className="w-4 h-4" />
                  {tx(item.name)}
                </NavLink>
              ))}
            </div>
          )}
        </div>
        )}

        {/* Users Management */}
        {hasPermission('manage_users') && (
        <div className="pt-4 mt-4 border-t border-foreground/10">
          <NavLink
            to="/cms/users"
            onClick={() => setSidebarOpen(false)}
            className={({ isActive: active }) =>
              cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                active
                  ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                  : 'text-foreground/60 hover:text-foreground hover:bg-foreground/5'
              )
            }
          >
            <UsersIcon className="w-5 h-5" />
            {tx('Users')}
          </NavLink>
        </div>
        )}

        {/* Settings */}
        {hasPermission('access_settings') && (
        <div className="pt-4 mt-4 border-t border-foreground/10">
          <NavLink
            to="/cms/settings"
            onClick={() => setSidebarOpen(false)}
            className={({ isActive: active }) =>
              cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                active
                  ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                  : 'text-foreground/60 hover:text-foreground hover:bg-foreground/5'
              )
            }
          >
            <Cog6ToothIcon className="w-5 h-5" />
            {tx('Settings')}
          </NavLink>
        </div>
        )}
      </nav>

      {/* User section */}
      <div className="p-4 border-t border-foreground/10">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-7 h-7 flex-shrink-0 rounded-full bg-primary flex items-center justify-center text-primary-foreground font-medium">
            {user?.name?.charAt(0) || user?.email?.charAt(0) || 'A'}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-foreground truncate">{user?.name || tx('Admin')}</div>
            <div className="text-xs text-foreground/50 truncate">{user?.email}</div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/dashboard')}
            className="flex-1 border-foreground/10 text-foreground/60 hover:text-foreground hover:bg-foreground/5"
          >
            <HomeIcon className="w-4 h-4 me-1" />
            {tx('Main App')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            className="border-foreground/10 text-foreground/60 hover:text-red-400 hover:border-red-500/30 hover:bg-red-500/10"
          >
            <ArrowLeftOnRectangleIcon className="rtl-flip w-4 h-4" />
          </Button>
        </div>
      </div>
    </>
  );

  return (
    <div className="dark min-h-screen bg-surface-primary">
      {/* Mobile sidebar */}
      <div
        className={cn(
          'fixed inset-0 z-50 lg:hidden transition-opacity',
          sidebarOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        )}
      >
        <div className="absolute inset-0 bg-background/50" role="presentation" onClick={() => setSidebarOpen(false)} />
        <div
          className={cn(
            'absolute start-0 top-0 bottom-0 w-72 bg-surface-secondary border-e border-foreground/10 flex flex-col transition-transform',
            sidebarOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'
          )}
        >
          <button
            onClick={() => setSidebarOpen(false)}
            className="absolute top-4 end-4 p-2 text-foreground/60 hover:text-foreground"
          >
            <XMarkIcon className="w-6 h-6" />
          </button>
          <NavContent />
        </div>
      </div>

      {/* Desktop sidebar */}
      <div className="hidden lg:fixed lg:inset-y-0 lg:start-0 lg:w-72 lg:flex lg:flex-col bg-surface-secondary border-e border-foreground/10">
        <NavContent />
      </div>

      {/* Main content */}
      <div className="lg:ps-72">
        {/* Mobile header */}
        <header className="lg:hidden sticky top-0 z-40 flex items-center gap-4 px-4 py-3 bg-surface-secondary/80 backdrop-blur-sm border-b">
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-2 -ms-2 text-foreground/60 hover:text-foreground"
          >
            <Bars3Icon className="w-6 h-6" />
          </button>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 flex-shrink-0 rounded-lg bg-primary flex items-center justify-center">
              <PencilSquareIcon className="w-5 h-5 text-foreground" />
            </div>
            <span className="font-semibold text-foreground">{tx('Stratum CMS')}</span>
          </div>
        </header>

        {/* Page content */}
        <main className="p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
