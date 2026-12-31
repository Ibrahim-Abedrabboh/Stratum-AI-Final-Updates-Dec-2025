/**
 * The floating menu bar on every public page (see "Public menu bar" in DESIGN.md).
 */

import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Globe, Menu, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isArabic, tx } from '@/i18n/tx';
import { Logo } from '@/components/primitives/Logo';

export interface PublicNavLink {
  name: string;
  href: string;
}

const DEFAULT_LINKS: PublicNavLink[] = [
  { name: 'Product', href: '/features' },
  { name: 'Solutions', href: '/solutions/cdp' },
  { name: 'Pricing', href: '/pricing' },
  { name: 'Docs', href: '/docs' },
];

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ar', label: 'العربية' },
];

export function PublicHeader({ links = DEFAULT_LINKS }: { links?: PublicNavLink[] }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const { i18n } = useTranslation();
  const language = isArabic(i18n.language) ? 'ar' : 'en';

  useEffect(() => {
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    if (!langOpen && !menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (!langRef.current?.contains(e.target as Node)) setLangOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setLangOpen(false);
      setMenuOpen(false);
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [langOpen, menuOpen]);

  const isActive = (href: string) =>
    href.startsWith('/solutions')
      ? pathname.startsWith('/solutions')
      : pathname === href || pathname.startsWith(`${href}/`);

  const changeLanguage = (code: string) => {
    i18n.changeLanguage(code);
    setLangOpen(false);
  };

  const renderLink = (link: PublicNavLink, className: string) => {
    const active = isActive(link.href);
    const props = {
      className: `${className} transition-colors duration-300 ${
        active ? 'text-primary' : 'text-foreground/80 hover:text-foreground'
      }`,
      onClick: () => setMenuOpen(false),
    };
    return link.href.startsWith('#') ? (
      <a key={link.name} href={link.href} {...props}>
        {tx(link.name)}
      </a>
    ) : (
      <Link key={link.name} to={link.href} aria-current={active ? 'page' : undefined} {...props}>
        {tx(link.name)}
      </Link>
    );
  };

  return (
    <header className="dark fixed inset-x-0 top-3 z-50 lg:top-4">
      <div className="mkt-wrap">
        <nav
          aria-label={tx('Main')}
          className="flex h-[62px] items-center justify-between gap-4 rounded-full border border-border bg-card ps-5 pe-2 shadow-elevated"
        >
          <Link to="/" aria-label="Stratum AI" className="shrink-0">
            <Logo />
          </Link>

          <div className="hidden items-center gap-6 lg:flex">
            {links.map((link) => renderLink(link, 'py-2 text-[15px] font-medium'))}
          </div>

          <div className="hidden items-center gap-1 lg:flex">
            <div className="relative" ref={langRef}>
              <button
                type="button"
                onClick={() => setLangOpen(!langOpen)}
                aria-expanded={langOpen}
                aria-label={tx('Change language')}
                className="flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium text-foreground/80 transition-colors duration-300 hover:text-foreground"
              >
                <Globe className="h-4 w-4" />
                <span className="uppercase">{language}</span>
              </button>
              {langOpen && (
                <div className="absolute end-0 top-full mt-3 min-w-36 rounded-2xl border border-border bg-popover p-2 shadow-elevated">
                  {LANGUAGES.map(({ code, label }) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => changeLanguage(code)}
                      aria-pressed={language === code}
                      className={`block w-full rounded-lg px-3 py-2 text-start text-sm transition-colors duration-300 hover:bg-foreground/5 ${
                        language === code ? 'text-primary' : 'text-foreground/80'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Link
              to="/login"
              className="px-3 py-2 text-sm font-medium text-foreground/80 transition-colors duration-300 hover:text-foreground"
            >
              {tx('Sign In')}
            </Link>
            <Link
              to="/signup"
              className="ms-2 inline-flex h-[46px] items-center rounded-full bg-foreground px-5 text-sm font-semibold text-background transition-colors duration-300 hover:bg-foreground/85"
            >
              {tx('Start free')}
            </Link>
          </div>

          <button
            type="button"
            className="flex h-[46px] w-[46px] items-center justify-center rounded-full bg-foreground/10 text-foreground lg:hidden"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-expanded={menuOpen}
            aria-label={tx('Toggle menu')}
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </nav>

        {menuOpen && (
          <div className="mt-2 max-h-[calc(100svh-96px)] overflow-y-auto rounded-3xl border border-border bg-card p-5 shadow-elevated lg:hidden">
            <div className="flex flex-col">
              {links.map((link) => renderLink(link, 'mkt-md py-2'))}
            </div>
            <div className="mt-5 flex gap-2 border-t border-border pt-5">
              {LANGUAGES.map(({ code, label }) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => changeLanguage(code)}
                  aria-pressed={language === code}
                  className={`flex-1 rounded-full border px-4 py-2 text-sm font-medium ${
                    language === code
                      ? 'border-primary text-primary'
                      : 'border-border text-foreground/80'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link to="/login" className="mkt-btn mkt-btn-outline" onClick={() => setMenuOpen(false)}>
                {tx('Sign In')}
              </Link>
              <Link to="/signup" className="mkt-btn mkt-btn-ember" onClick={() => setMenuOpen(false)}>
                {tx('Start free')}
              </Link>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
