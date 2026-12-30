import { tx } from '@/i18n/tx';
/**
 * AI Footer Section
 * 2026 Design: Clean, minimal with gradient accents
 */

const footerLinks = {
  product: {
    title: 'Product',
    links: [
      { name: 'Features', href: '#features' },
      { name: 'Pricing', href: '#pricing' },
      { name: 'Integrations', href: '/integrations' },
      { name: 'API Docs', href: '/docs/api' },
      { name: 'Changelog', href: '/changelog' },
    ],
  },
  solutions: {
    title: 'Solutions',
    links: [
      { name: 'CDP', href: '/solutions/cdp' },
      { name: 'Audience Sync', href: '/solutions/audience-sync' },
      { name: 'Predictions', href: '/solutions/predictions' },
      { name: 'Trust Engine', href: '/solutions/trust-engine' },
    ],
  },
  resources: {
    title: 'Resources',
    links: [
      { name: 'Documentation', href: '/docs' },
      { name: 'Blog', href: '/blog' },
      { name: 'Case Studies', href: '/case-studies' },
      { name: 'Webinars', href: '/webinars' },
    ],
  },
  company: {
    title: 'Company',
    links: [
      { name: 'About', href: '/about' },
      { name: 'Careers', href: '/careers' },
      { name: 'Contact', href: '/contact' },
      { name: 'Partners', href: '/partners' },
    ],
  },
  legal: {
    title: 'Legal',
    links: [
      { name: 'Privacy', href: '/privacy' },
      { name: 'Terms', href: '/terms' },
      { name: 'Refund Policy', href: '/refund-policy' },
      { name: 'Security', href: '/security' },
      { name: 'DPA', href: '/dpa' },
    ],
  },
};

const socialLinks = [
  {
    name: 'LinkedIn',
    href: 'https://linkedin.com/company/stratumhq',
    icon: (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
      </svg>
    ),
  },
  {
    name: 'Instagram',
    href: 'https://instagram.com/stratumhq',
    icon: (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
      </svg>
    ),
  },
];

export default function AIFooter() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="relative bg-background" style={{ borderTop: '1px solid hsl(var(--foreground) / 0.06)' }}>
      {/* Main Footer Content */}
      <div className="max-w-7xl mx-auto px-6 py-16">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-8">
          {/* Brand Column */}
          <div className="col-span-2 md:col-span-1">
            <a href="/" className="flex items-center gap-3 mb-6">
              <img src="/images/stratum-logo.png" alt={tx('Stratum AI')} className="h-7" loading="lazy" decoding="async" />
            </a>
            <p className="text-sm text-gray-500 mb-6">
              {tx('AI-Powered Revenue Operating System with Trust-Gated Autopilot.')}
            </p>
            <div className="flex items-center gap-4">
              {socialLinks.map((social) => (
                <a
                  key={social.name}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-gray-500 hover:text-white transition-colors"
                  aria-label={tx(social.name)}
                >
                  {social.icon}
                </a>
              ))}
            </div>
          </div>

          {/* Link Columns */}
          {Object.entries(footerLinks).map(([key, section]) => (
            <div key={key}>
              <h4 className="text-sm font-semibold text-white mb-4">{tx(section.title)}</h4>
              <ul className="space-y-3">
                {section.links.map((link) => (
                  <li key={link.name}>
                    <a
                      href={link.href}
                      className="text-sm text-gray-500 hover:text-white transition-colors"
                    >
                      {tx(link.name)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="border-t border-foreground/[0.05]">
        <div className="max-w-7xl mx-auto px-6 py-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-sm text-gray-500">{tx('{{currentYear}} Stratum AI. All rights reserved.', { currentYear })}</p>

            <div className="flex items-center gap-6">
              {/* Compliance Badges */}
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <div className="px-2 py-1 rounded border border-foreground/10 bg-foreground/[0.02]">
                  {tx('SOC 2')}
                </div>
                <div className="px-2 py-1 rounded border border-foreground/10 bg-foreground/[0.02]">{tx('GDPR')}</div>
                <div className="px-2 py-1 rounded border border-foreground/10 bg-foreground/[0.02]">{tx('CCPA')}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Subtle gradient overlay at top */}
      <div className="absolute top-0 start-0 end-0 h-px" style={{ background: 'linear-gradient(to right, transparent, rgba(0, 199, 190, 0.5), transparent)' }} />
    </footer>
  );
}
