/**
 * Shell for every public inner page: floating menu bar, cream page, night footer.
 *
 * The page is pinned to the light tokens and its hero, menu and footer to the
 * dark ones, so night and cream alternate whatever theme the visitor uses.
 * Pages without an `MktHero` pass `plain` to clear the floating menu bar.
 */

import { Footer } from './Footer';
import { PublicHeader } from './PublicHeader';

interface PageLayoutProps {
  children: React.ReactNode;
  plain?: boolean;
}

export function PageLayout({ children, plain = false }: PageLayoutProps) {
  return (
    <div className="mkt-page light flex min-h-screen flex-col bg-background text-foreground">
      <PublicHeader />
      <main className={`flex-1 pb-[clamp(64px,7vw,120px)] ${plain ? 'pt-[104px]' : ''}`}>{children}</main>
      <Footer />
    </div>
  );
}
