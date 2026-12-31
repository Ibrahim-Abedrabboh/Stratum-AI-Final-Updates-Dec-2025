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
        'hidden lg:flex w-2/5 bg-[#0B0B0B] relative flex-col justify-between p-12 border-e border-[#1F1F1F] overflow-hidden',
        className
      )}
      style={{ fontFamily: 'Bricolage Grotesque, Cairo, system-ui, sans-serif' }}
    >
      {/* Side ember glow */}
      <div
        className="absolute inset-0 pointer-events-none opacity-70"
        style={{
          background:
            'radial-gradient(70% 60% at 0% 50%, rgba(255,90,31,0.18) 0%, rgba(255,90,31,0.04) 45%, transparent 75%)',
          filter: 'blur(40px)',
        }}
        aria-hidden="true"
      />

      {/* Top: logo + back-home (plain <a> for full page load → figma landing) */}
      <div className="relative z-10 flex items-center justify-between">
        <a href="/landing.html" className="flex items-center gap-2" aria-label={tx('Stratum AI home')}>
          <Logo className="text-white" />
        </a>
        <a
          href="/landing.html"
          className="text-[12px] text-[#9A9A9A] hover:text-white transition-colors flex items-center gap-1"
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
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11.5px] uppercase tracking-[0.06em] font-medium text-[#ECECEC] mb-6"
          style={{
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid #1F1F1F',
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full bg-[#FF5A1F]"
            style={{ boxShadow: '0 0 8px #FF5A1F' }}
          />
          {tx('Trust-gated automation')}
        </span>
        <p className="text-[28px] leading-tight tracking-tight text-white mt-6 mb-6">
          {tx('Automation that declines to act on data it cannot trust.')}
        </p>
        <p className="text-sm leading-relaxed text-[#9A9A9A]">
          {tx('Every automated decision is gated on signal health, recorded with the reason it passed or was held, and reversible.')}
        </p>
      </div>

      {/* Bottom: status marker */}
      <div
        className="relative z-10 flex items-center gap-2 text-[11px] text-[#6B6B6B] uppercase tracking-[0.12em]"
        style={{ fontFamily: 'Bricolage Grotesque, Cairo, system-ui, sans-serif' }}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#FF5A1F]" />
        {tx('Trust engine — operational')}
      </div>
    </section>
  );
}
