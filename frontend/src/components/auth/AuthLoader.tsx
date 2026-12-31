import { tx } from '@/i18n/tx';
/**
 * AuthLoader — figma-themed full-screen Suspense fallback for auth routes.
 * Used while /login, /signup, /forgot-password, /verify-email chunks load.
 * Keeps the ink/ember theme cohesive with the landing → form transition.
 */

export default function AuthLoader() {
  return (
    <div
      className="min-h-screen flex items-center justify-center bg-background text-foreground"
    >
      <div className="flex flex-col items-center gap-4 relative z-10">
        <div
          className="w-7 h-7 rounded-full border-2 border-border border-t-primary animate-spin"
          role="status"
          aria-label={tx('Loading')}
        />
        <span
          className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground"
            >
          {tx('Loading')}
        </span>
      </div>
    </div>
  );
}
