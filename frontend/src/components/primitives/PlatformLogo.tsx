/**
 * Badge with a platform's own logo and colours. Unknown platforms get a quiet
 * tile with a short label. Decorative: always show the platform's name beside it.
 */

import { cn } from '@/lib/utils';
import { getPlatformBrand } from './platformBrands';

interface PlatformLogoProps {
  /** Name or key: "Meta Ads", "google_ads", "tiktok". */
  platform: string;
  /** Shown when the platform is unknown. Defaults to its first letter. */
  fallback?: string;
  className?: string;
}

export function PlatformLogo({ platform, fallback, className }: PlatformLogoProps) {
  const brand = getPlatformBrand(platform);
  const base = cn(
    'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-bold ring-1 ring-inset ring-black/10',
    className
  );

  if (!brand) {
    return (
      <span aria-hidden="true" className={cn(base, 'bg-muted text-primary')}>
        {fallback || platform.charAt(0).toUpperCase()}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(base, 'text-white')}
      style={{ backgroundColor: brand.tile ?? brand.color }}
    >
      {brand.paths ? (
        <svg viewBox="0 0 24 24" className={brand.wide ? 'h-4/5 w-4/5' : 'h-1/2 w-1/2'}>
          {brand.paths.map(({ d, fill }) => (
            <path key={d} d={d} fill={fill} />
          ))}
        </svg>
      ) : (
        <span className="text-lg leading-none">{brand.letter}</span>
      )}
    </span>
  );
}
