/**
 * Error Boundary Component
 * Catches JavaScript errors in child components and displays fallback UI.
 * Reports caught errors to Sentry by default; opt out with `reportToSentry={false}`.
 */

import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import * as Sentry from '@sentry/react';
import { cn } from '@/lib/utils';
import { tx } from '@/i18n/tx';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
  className?: string;
  /** Optional error message to display in the default fallback UI */
  message?: string;
  /** Tag attached to Sentry events from this boundary (e.g. "lazy-route", "chart"). */
  boundaryTag?: string;
  /** Disable automatic Sentry reporting (default: true). */
  reportToSentry?: boolean;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Sentry by default. Chunk-load errors are noisy in CI/preview deploys
    // so we tag them but still report — the team can suppress at the
    // Sentry-rule level rather than swallowing here.
    if (this.props.reportToSentry !== false) {
      Sentry.captureException(error, {
        tags: {
          boundary: this.props.boundaryTag ?? 'react-error-boundary',
        },
        extra: {
          componentStack: errorInfo.componentStack,
        },
      });
    }
    this.props.onError?.(error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const isChunkError =
        this.state.error?.message?.includes('Failed to fetch dynamically imported module') ||
        this.state.error?.message?.includes('Loading chunk') ||
        this.state.error?.message?.includes('Loading CSS chunk') ||
        this.state.error?.name === 'ChunkLoadError';

      return (
        <div
          className={cn(
            'flex flex-col items-center justify-center p-8 rounded-xl border bg-card',
            this.props.className
          )}
        >
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <h3 className="text-lg font-semibold text-foreground mb-2">
            {isChunkError ? tx('New version available') : tx('Something went wrong')}
          </h3>
          <p className="text-sm text-muted-foreground text-center mb-4 max-w-sm">
            {isChunkError
              ? tx('A new version of the app has been deployed. Please reload the page.')
              : tx(this.props.message) ||
                tx('We encountered an error while rendering this component. Please try again.')}
          </p>
          {this.state.error && (
            <p className="text-xs text-muted-foreground/60 text-center mb-4 max-w-md font-mono break-all">
              {tx(this.state.error.message)}
            </p>
          )}
          <button
            onClick={isChunkError ? () => window.location.reload() : this.handleRetry}
            className="inline-flex items-center px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <RefreshCw className="w-4 h-4 me-2" />
            {isChunkError ? tx('Reload Page') : tx('Try Again')}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

// Chart-specific error fallback
export function ChartErrorFallback({
  onRetry,
  height = 300,
}: {
  onRetry?: () => void;
  height?: number;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-xl border bg-card"
      style={{ height }}
    >
      <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center mb-3">
        <AlertTriangle className="w-5 h-5 text-amber-500" />
      </div>
      <p className="text-sm font-medium text-foreground mb-1">{tx('Chart unavailable')}</p>
      <p className="text-xs text-muted-foreground mb-3">{tx('Failed to render chart data')}</p>
      {onRetry && (
        <button onClick={onRetry} className="text-xs text-primary hover:underline">
          {tx('Retry')}
        </button>
      )}
    </div>
  );
}

// Widget error fallback
export function WidgetErrorFallback({ title, onRetry }: { title?: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border bg-card p-6">
      {title && <h3 className="text-lg font-semibold text-foreground mb-4">{tx(title)}</h3>}
      <div className="flex flex-col items-center justify-center py-8">
        <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center mb-3">
          <AlertTriangle className="w-5 h-5 text-destructive" />
        </div>
        <p className="text-sm text-muted-foreground text-center">{tx('Unable to load this widget')}</p>
        {onRetry && (
          <button
            onClick={onRetry}
            className="mt-3 text-sm text-primary hover:underline inline-flex items-center"
          >
            <RefreshCw className="w-3 h-3 me-1" />
            {tx('Retry')}
          </button>
        )}
      </div>
    </div>
  );
}

export default ErrorBoundary;
