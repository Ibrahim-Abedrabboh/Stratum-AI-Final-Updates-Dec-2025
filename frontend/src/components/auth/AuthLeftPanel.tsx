/**
 * Shared Left Panel for Authentication pages
 * Stratum figma theme — ink surface, ember accent, Bricolage Grotesque
 */

import { cn } from '@/lib/utils';
import { tx } from '@/i18n/tx';
import { Logo } from '@/components/primitives/Logo';

interface AuthLeftPanelProps {
  className?: string;
}

export default function AuthLeftPanel({ className }: AuthLeftPanelProps) {
  return (
    <section
      className={cn(
        'dark hidden lg:flex w-2/5 bg-background text-foreground relative flex-col justify-between p-12 overflow-hidden rounded-e-[57px]',
        className
      )}
    >
      {/* Top: logo + back-home */}
      <div className="relative z-10 flex items-center justify-between">
        <a href="/" className="flex items-center gap-2" aria-label={tx('Stratum AI home')}>
          <Logo className="text-foreground" />
        </a>
        <a
          href="/"
          className="text-[12px] text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
        >
          {tx('← Back to site')}
        </a>
      </div>

      {/* Center: what the product does.
       *
       * This used to be a testimonial from "Jane Doe, CMO, GrowthCo" beneath a
       * "Trusted by 500+ growth teams" badge — placeholder copy that shipped to
       * production on every auth screen. A fabricated endorsement is a
       * regulated claim (FTC Rule on Consumer Reviews and Testimonials; UCPD
       * Annex I), and it sat one column from "Access your trust-gated revenue
       * operations": an unverifiable claim undercutting a product whose whole
       * argument is not acting on unverifiable data.
       *
       * Replaced with what the system actually does. Put social proof back here
       * when there is real, attributable proof to show.
       */}
      <div className="relative z-10 max-w-md">
        <span
          className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-[11.5px] uppercase tracking-[0.06em] font-medium text-foreground mb-6"
        >
          <span
            className="w-1.5 h-1.5 rounded-full bg-primary"
          />
          {tx('Trust-gated automation')}
        </span>
        <p className="mkt-md text-foreground mt-6 mb-6">
          {tx('Automation that declines to act on data it cannot trust.')}
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {tx('Every automated decision is gated on signal health, recorded with the reason it passed or was held, and reversible.')}
        </p>
      </div>

      {/* Bottom: status marker */}
      <div
        className="relative z-10 flex items-center gap-2 text-[11px] text-muted-foreground uppercase tracking-[0.12em]"
        >
        <span className="w-1.5 h-1.5 rounded-full bg-primary" />
        {tx('Trust engine — operational')}
      </div>
    </section>
  );
}
