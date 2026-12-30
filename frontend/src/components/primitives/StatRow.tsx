/**
 * Inline stat strip — deliberately NOT cards.
 *
 * Four bordered cards atop every list screen is what makes a dashboard read as
 * crowded, and it dilutes Card variant="glow", which the theme reserves for
 * emphasis on the home view. Weight here comes from typography: mono figures
 * with tabular numerals, mono uppercase labels, hairline dividers.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { tx } from '@/i18n/tx';

export interface StatRowItem {
  label: string;
  value: ReactNode;
}

interface StatRowProps {
  items: StatRowItem[];
  className?: string;
}

export function StatRow({ items, className }: StatRowProps) {
  if (items.length === 0) return null;

  return (
    <dl className={cn('flex flex-wrap items-stretch border-b border-border', className)}>
      {items.map((item) => (
        <div
          key={item.label}
          className="flex min-w-[9rem] flex-col gap-1 border-e border-border py-4 pe-8 last:border-e-0 [&:not(:first-child)]:ps-8"
        >
          <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            {tx(item.label)}
          </dt>
          <dd data-slot="stat-value" className="font-mono text-xl tabular-nums text-foreground">
            {tx(item.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default StatRow;
