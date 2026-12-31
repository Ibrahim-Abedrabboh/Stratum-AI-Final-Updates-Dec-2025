/**
 * Demo Banner Component - Shows when in demo mode
 *
 * Displays a prominent banner indicating demo mode is active
 * with CTA to sign up for a real account.
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Play, Sparkles, X } from 'lucide-react';
import { useDemo } from '@/contexts/DemoContext';
import { tx } from '@/i18n/tx';

interface DemoBannerProps {
  variant?: 'top' | 'floating';
}

export function DemoBanner({ variant = 'top' }: DemoBannerProps) {
  const { isDemoMode, exitDemoMode } = useDemo();
  const [isMinimized, setIsMinimized] = useState(false);
  const navigate = useNavigate();

  if (!isDemoMode) return null;

  if (variant === 'floating' && isMinimized) {
    return (
      <button
        onClick={() => setIsMinimized(false)}
        className="fixed bottom-4 end-4 z-50 flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-medium shadow-lg hover:shadow-xl transition-colors"
      >
        <Play className="h-4 w-4" />
        {tx('Demo Mode')}
      </button>
    );
  }

  if (variant === 'floating') {
    return (
      <div className="fixed bottom-4 end-4 z-50 w-80 rounded-2xl bg-card border shadow-2xl overflow-hidden animate-in slide-in-from-bottom-5">
        {/* Header */}
        <div className="bg-primary text-primary-foreground px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-primary-foreground">
            <Sparkles className="h-4 w-4" />
            <span className="font-semibold text-sm">{tx('Demo Mode Active')}</span>
          </div>
          <button onClick={() => setIsMinimized(true)} aria-label={tx('Minimize demo banner')} className="text-foreground/70 hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-3">
          <p className="text-sm text-muted-foreground">
            {tx('You\'re exploring Stratum AI with sample data. Ready to use your own data?')}
          </p>

          <div className="flex gap-2">
            <button
              onClick={() => navigate('/signup')}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
            >
              {tx('Start Free Trial')}
              <ArrowRight className="rtl-flip h-4 w-4" />
            </button>
            <button
              onClick={exitDemoMode}
              className="px-4 py-2 rounded-lg border text-sm font-medium hover:bg-accent"
            >
              {tx('Exit')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Top banner variant
  return (
    <div className="bg-primary text-primary-foreground">
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-foreground/20 text-xs font-medium">
            <Play className="h-3 w-3" />
            {tx('DEMO MODE')}
          </div>
          <span className="text-sm">
            {tx('Exploring with sample data from')} <strong>{tx('Acme Commerce')}</strong>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/signup')}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-card text-primary text-sm font-semibold hover:bg-foreground/90 transition-colors"
          >
            {tx('Start Free Trial')}
            <ArrowRight className="rtl-flip h-4 w-4" />
          </button>
          <button
            onClick={exitDemoMode}
            className="p-1.5 rounded-lg hover:bg-foreground/10 transition-colors"
            title={tx('Exit demo mode')}
            aria-label={tx('Exit demo mode')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Demo CTA Card - Shown on landing page to enter demo mode
 */
export function DemoCtaCard() {
  const { enterDemoMode } = useDemo();
  const navigate = useNavigate();

  const handleEnterDemo = () => {
    enterDemoMode();
    navigate('/dashboard/overview');
  };

  return (
    <div className="relative overflow-hidden rounded-2xl bg-card border p-8">
      <div className="relative">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 rounded-xl bg-primary flex items-center justify-center">
            <Play className="h-6 w-6 text-primary-foreground" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-foreground">{tx('Try Interactive Demo')}</h3>
            <p className="text-sm text-muted-foreground">{tx('No signup required')}</p>
          </div>
        </div>

        <p className="text-muted-foreground mb-6">
          {tx('Experience Stratum AI with real sample data. Explore trust gates, CDP profiles, audience sync, and AI predictions - all in your browser.')}
        </p>

        <div className="flex flex-wrap gap-3 mb-6">
          <span className="px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium">
            {tx('Trust Engine')}
          </span>
          <span className="px-3 py-1 rounded-full bg-accent/10 text-accent text-xs font-medium">
            {tx('CDP Profiles')}
          </span>
          <span className="px-3 py-1 rounded-full bg-success/10 text-success text-xs font-medium">
            {tx('AI Predictions')}
          </span>
          <span className="px-3 py-1 rounded-full bg-secondary/10 text-secondary text-xs font-medium">
            {tx('Audience Sync')}
          </span>
        </div>

        <button
          onClick={handleEnterDemo}
          className="w-full flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition-colors shadow-lg"
        >
          <Sparkles className="h-5 w-5" />
          {tx('Launch Interactive Demo')}
          <ArrowRight className="rtl-flip h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

export default DemoBanner;
