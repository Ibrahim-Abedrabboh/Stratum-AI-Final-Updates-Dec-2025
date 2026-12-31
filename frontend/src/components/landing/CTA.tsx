import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { tx } from '@/i18n/tx';

/**
 * Closing panel. The line under the button states only what is true and
 * checkable. Don't add ratings, team counts or logos here without approval.
 */
export function CTA() {
  return (
    <section className="mkt-top">
      <div className="mkt-wrap">
        <div className="mkt-on-ember dark rounded-[clamp(28px,4vw,57px)] bg-primary p-[clamp(24px,5vw,80px)] text-primary-foreground">
          <p className="text-[15px] font-semibold">{tx('14-day free trial')}</p>
          <div className="mt-4 flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
            <h2 className="mkt-xl lg:max-w-[6.5em]">
              {tx('Spend with proof')}
            </h2>
            <div className="lg:max-w-[42ch]">
              <p className="text-[clamp(16px,1.3vw,20px)] leading-normal">
                {tx('Connect an ad account and see how healthy its data is. No credit card required to start.')}
              </p>
              <Link to="/signup" className="mkt-btn mkt-btn-ink mt-5">
                {tx('Start free trial')}
                <ArrowRight className="rtl-flip h-5 w-5" />
              </Link>
              <p className="mt-5 text-sm font-medium">
                {tx('Every automated action gated, logged, and reversible')}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
