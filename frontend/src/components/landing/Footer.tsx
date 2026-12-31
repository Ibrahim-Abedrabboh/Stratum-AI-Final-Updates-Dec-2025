import { Link } from 'react-router-dom';
import { useLandingPages } from '@/api/landingCms';
import { tx } from '@/i18n/tx';
import { Logo } from '@/components/primitives/Logo';

const SOCIAL = [
  {
    href: 'https://linkedin.com/company/stratumhq',
    label: 'Follow us on LinkedIn',
    path: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  },
  {
    href: 'https://instagram.com/stratumhq',
    label: 'Follow us on Instagram',
    path: 'M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z',
  },
];

/** Night footer with rounded top corners, on every public page. */
export function Footer() {
  const { data: pagesData } = useLandingPages({ navigation_only: true });
  const cmsPages = pagesData?.pages || [];

  // Group CMS pages by category prefix (e.g. "product-features", "company-about")
  const productPages = cmsPages.filter((p) => p.slug.startsWith('product-') || p.slug === 'pricing' || p.slug === 'integrations');
  const resourcePages = cmsPages.filter((p) => p.slug.startsWith('resource-') || p.slug === 'docs' || p.slug === 'api');
  const companyPages = cmsPages.filter((p) => p.slug.startsWith('company-') || p.slug === 'blog' || p.slug === 'careers');
  const legalPages = cmsPages.filter((p) => p.slug.startsWith('legal-') || ['privacy', 'terms', 'security', 'gdpr', 'refund'].includes(p.slug));

  const columns = [
    {
      title: 'Product',
      links: productPages.length > 0
        ? productPages.map((p) => ({ name: p.navigation_label || p.title, href: `/${p.slug}` }))
        : [
            { name: 'Features', href: '/features' },
            { name: 'Pricing', href: '/pricing' },
            { name: 'Integrations', href: '/integrations' },
            { name: 'Changelog', href: '/changelog' },
          ],
    },
    {
      title: 'Resources',
      links: resourcePages.length > 0
        ? resourcePages.map((p) => ({ name: p.navigation_label || p.title, href: `/${p.slug}` }))
        : [
            { name: 'Documentation', href: '/docs' },
            { name: 'API Reference', href: '/api-docs' },
            { name: 'FAQ', href: '/faq' },
            { name: 'Status', href: '/status' },
          ],
    },
    {
      title: 'Company',
      links: companyPages.length > 0
        ? companyPages.map((p) => ({ name: p.navigation_label || p.title, href: `/${p.slug}` }))
        : [
            { name: 'About', href: '/about' },
            { name: 'Blog', href: '/blog' },
            { name: 'Careers', href: '/careers' },
            { name: 'Contact', href: '/contact' },
          ],
    },
    {
      title: 'Legal',
      links: legalPages.length > 0
        ? legalPages.map((p) => ({ name: p.navigation_label || p.title, href: `/${p.slug}` }))
        : [
            { name: 'Privacy', href: '/privacy' },
            { name: 'Terms', href: '/terms' },
            { name: 'Refund Policy', href: '/refund-policy' },
            { name: 'Security', href: '/security' },
            { name: 'DPA', href: '/dpa' },
          ],
    },
  ];

  return (
    <footer className="mkt-night dark !rounded-b-none">
      <div className="mkt-wrap pb-5 pt-[clamp(48px,6vw,96px)]">
        <div className="flex flex-col gap-7 lg:flex-row lg:justify-between">
          <div className="max-w-sm">
            <Link to="/" aria-label="Stratum AI" className="inline-flex">
              <Logo className="h-[44px]" />
            </Link>
            <p className="mkt-lead mt-5">
              {tx('Your AI Partner for Ad Growth. Unify, optimize, and scale with intelligence you can trust.')}
            </p>
            <div className="mt-5 flex gap-2">
              {SOCIAL.map(({ href, label, path }) => (
                <a
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={tx(label)}
                  className="flex h-[44px] w-[44px] items-center justify-center rounded-full border border-border text-foreground/80 transition-colors duration-300 hover:border-foreground hover:text-foreground"
                >
                  <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d={path} />
                  </svg>
                </a>
              ))}
            </div>
          </div>

          <nav
            aria-label={tx('Footer')}
            className="grid grid-cols-2 gap-x-7 gap-y-6 sm:grid-cols-4 lg:gap-x-8"
          >
            {columns.map((column) => (
              <div key={column.title}>
                <h2 className="mb-4 text-[15px] font-semibold">{tx(column.title)}</h2>
                <ul className="space-y-3">
                  {column.links.map((link) => (
                    <li key={link.name}>
                      <Link
                        to={link.href}
                        className="text-[15px] text-muted-foreground transition-colors duration-300 hover:text-foreground"
                      >
                        {tx(link.name)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <p className="mt-8 border-t border-border pt-5 text-sm text-muted-foreground">
          {tx('© {{getFullYear}} Stratum AI. All rights reserved.', { getFullYear: new Date().getFullYear() })}
        </p>
      </div>
    </footer>
  );
}
