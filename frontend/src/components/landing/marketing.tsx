/**
 * Shared building blocks for the public pages. They follow the public page
 * rules in DESIGN.md: condensed uppercase headlines, an eyebrow with an ember
 * dot, one ember action, and night and cream sections in turn.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { tx } from '@/i18n/tx';

type IconType = React.ComponentType<{ className?: string }>;
type CTALink = { label: string; href: string };

const reveal = (delay?: number) => (delay ? { animationDelay: `${delay}s` } : undefined);

/** Small label above a headline. */
export function MktEyebrow({ children }: { children: ReactNode }) {
  return <p className="mkt-eyebrow">{children}</p>;
}

function ButtonLink({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  return href.startsWith('#') ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <Link to={href} className={className}>
      {children}
    </Link>
  );
}

/** The one ember action on a screen. */
export function MktPrimaryButton({ label, href }: CTALink) {
  return (
    <ButtonLink href={href} className="mkt-btn mkt-btn-ember">
      {tx(label)}
      <ArrowRight className="rtl-flip h-5 w-5" />
    </ButtonLink>
  );
}

/** Second action: an outlined pill. */
export function MktSecondaryButton({ label, href }: CTALink) {
  return (
    <ButtonLink href={href} className="mkt-btn mkt-btn-outline">
      {tx(label)}
    </ButtonLink>
  );
}

function Headline({ title, highlight }: { title: string; highlight?: string }) {
  return (
    <>
      {tx(title)}
      {highlight ? (
        <>
          {' '}
          <span className="mkt-em">{tx(highlight)}</span>
        </>
      ) : null}
    </>
  );
}

/** Night hero at the top of an inner page. */
export function MktHero({
  badge,
  title,
  highlight,
  subtitle,
  primary,
  secondary,
  children,
}: {
  badge?: string;
  title: string;
  highlight?: string;
  subtitle: string;
  primary?: CTALink;
  secondary?: CTALink;
  children?: ReactNode;
}) {
  return (
    <section className="mkt-night dark mb-[clamp(48px,6vw,96px)] !rounded-t-none">
      <div className="mkt-wrap pb-[clamp(40px,5vw,80px)] pt-[clamp(128px,14vw,216px)]">
        <div className="mkt-reveal flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
          <div className="min-w-0 lg:max-w-[70%]">
            {badge ? <MktEyebrow>{tx(badge)}</MktEyebrow> : null}
            <h1 className="mkt-lg mt-4">
              <Headline title={title} highlight={highlight} />
            </h1>
          </div>
          <div className="lg:w-[min(42ch,30%)] lg:shrink-0">
            <p className="mkt-lead">{tx(subtitle)}</p>
            {primary || secondary ? (
              <div className="mt-5 flex flex-wrap gap-3">
                {primary ? <MktPrimaryButton {...primary} /> : null}
                {secondary ? <MktSecondaryButton {...secondary} /> : null}
              </div>
            ) : null}
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}

/** Section head: eyebrow and headline at the start, a short lead at the end. */
export function MktSectionHeader({
  eyebrow,
  title,
  highlight,
  subtitle,
}: {
  eyebrow?: string;
  title: string;
  highlight?: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-7 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 lg:max-w-[64%]">
        {eyebrow ? <MktEyebrow>{tx(eyebrow)}</MktEyebrow> : null}
        <h2 className={`mkt-lg ${eyebrow ? 'mt-4' : ''}`}>
          <Headline title={title} highlight={highlight} />
        </h2>
      </div>
      {subtitle ? <p className="mkt-lead lg:shrink-0 lg:basis-[30%]">{tx(subtitle)}</p> : null}
    </div>
  );
}

/** Tile with a hairline edge. */
export function MktCard({
  className = '',
  delay,
  children,
}: {
  className?: string;
  delay?: number;
  children: ReactNode;
}) {
  return (
    <div className={`mkt-tile mkt-reveal ${className}`} style={reveal(delay)}>
      {children}
    </div>
  );
}

/**
 * Feature tile. `lead` is the large night tile that opens an `mkt-bento` grid;
 * its children sit above the title.
 */
export function MktFeatureCard({
  icon: Icon,
  title,
  description,
  delay,
  lead = false,
  children,
}: {
  icon?: IconType;
  title: string;
  description: string;
  delay?: number;
  lead?: boolean;
  children?: ReactNode;
}) {
  return (
    <MktCard
      className={`flex flex-col ${lead ? 'dark min-h-[340px] p-5 lg:p-7' : 'p-5 lg:p-6'}`}
      delay={delay}
    >
      {Icon ? <Icon className={`shrink-0 text-primary ${lead ? 'h-8 w-8' : 'h-6 w-6'}`} /> : null}
      {children}
      <div className={lead ? 'mt-auto pt-7' : 'mt-auto pt-6'}>
        <h3 className={lead ? 'mkt-md' : 'mkt-card-title'}>{tx(title)}</h3>
        <p className={lead ? 'mkt-lead mt-4' : 'mt-2 text-[15px] leading-relaxed text-muted-foreground'}>
          {tx(description)}
        </p>
      </div>
    </MktCard>
  );
}

/** One figure and its label. Only for figures that are real and approved. */
export function MktStat({ value, label, delay }: { value: string; label: string; delay?: number }) {
  return (
    <MktCard className="p-4 sm:p-5" delay={delay}>
      <p className="mkt-md tabular-nums">{value}</p>
      <p className="mt-2 text-sm text-muted-foreground">{tx(label)}</p>
    </MktCard>
  );
}

/** Small outlined chip. */
export function MktBadge({ icon: Icon, children }: { icon?: IconType; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium text-foreground">
      {Icon ? <Icon className="h-4 w-4 text-primary" /> : null}
      {children}
    </span>
  );
}
