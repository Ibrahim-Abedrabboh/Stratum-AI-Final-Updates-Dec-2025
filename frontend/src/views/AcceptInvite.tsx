/**
 * Accept Invite Page - Stratum AI
 *
 * Allows invited users to set their password and full name.
 * Reads the invitation token from URL query params, submits to
 * POST /api/v1/auth/accept-invite, then redirects to /login on success.
 */

import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle, AlertCircle, AlertTriangle, Eye, EyeOff, Lock, User } from 'lucide-react';
import AuthLeftPanel from '@/components/auth/AuthLeftPanel';
import { tx } from '@/i18n/tx';

const API_BASE =
  window.__RUNTIME_CONFIG__?.VITE_API_URL ||
  import.meta.env.VITE_API_URL ||
  '/api/v1';

export default function AcceptInvite() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  // Form state
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Submission state
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [apiError, setApiError] = useState('');

  // Validation
  const [touched, setTouched] = useState<{
    fullName?: boolean;
    password?: boolean;
    confirmPassword?: boolean;
  }>({});

  const fullNameError =
    touched.fullName && !fullName.trim() ? tx('Full name is required') : '';
  const passwordError =
    touched.password && !password
      ? tx('Password is required')
      : touched.password && password.length > 0 && password.length < 8
        ? 'Password must be at least 8 characters'
        : '';
  const confirmPasswordError =
    touched.confirmPassword && !confirmPassword
      ? 'Please confirm your password'
      : touched.confirmPassword && confirmPassword && confirmPassword !== password
        ? "Passwords don't match"
        : '';

  // No token state
  if (!token) {
    return (
      <div className="min-h-screen flex bg-background text-foreground font-sans">
        <AuthLeftPanel />
        <section className="w-full lg:w-3/5 flex flex-col items-center justify-center p-6 lg:p-12 relative">
          <div className="w-full max-w-md bg-card border border-border rounded-xl p-8 shadow-xl text-center">
            <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto mb-6">
              <AlertTriangle className="w-6 h-6 text-red-400" />
            </div>
            <h1 className="text-2xl font-semibold text-foreground mb-3">
              {tx('Invalid invitation link')}
            </h1>
            <p className="text-sm text-muted-foreground mb-8">
              {tx('This invitation link is invalid or has expired. Please ask your administrator to send a new invitation.')}
            </p>
            <Link
              to="/login"
              className="block w-full bg-gradient-to-r from-primary to-secondary text-background font-semibold rounded-lg py-3 hover:brightness-110 transition-colors duration-200 text-center"
            >
              {tx('Go to login')}
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // Success state
  if (isSuccess) {
    return (
      <div className="min-h-screen flex bg-background text-foreground font-sans">
        <AuthLeftPanel />
        <section className="w-full lg:w-3/5 flex flex-col items-center justify-center p-6 lg:p-12 relative">
          <div className="w-full max-w-md bg-card border border-border rounded-xl p-8 shadow-xl text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-6">
              <CheckCircle className="w-6 h-6 text-emerald-400" />
            </div>
            <h1 className="text-2xl font-semibold text-foreground mb-3">
              {tx('Account activated')}
            </h1>
            <p className="text-sm text-muted-foreground mb-8">
              {tx('Your account has been set up successfully. You can now sign in with your new password.')}
            </p>
            <button
              onClick={() => navigate('/login', { state: { inviteAccepted: true } })}
              className="w-full bg-gradient-to-r from-primary to-secondary text-background font-semibold rounded-lg py-3 hover:brightness-110 transition-colors duration-200"
            >
              {tx('Sign in')}
            </button>
          </div>
        </section>
      </div>
    );
  }

  // Form submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiError('');

    // Mark all fields touched for validation
    setTouched({ fullName: true, password: true, confirmPassword: true });

    // Client-side validation
    if (!fullName.trim() || !password || !confirmPassword) {
      setApiError(tx('Please fill in all fields'));
      return;
    }
    if (password.length < 8) {
      setApiError(tx('Password must be at least 8 characters'));
      return;
    }
    if (password !== confirmPassword) {
      setApiError(tx('Passwords don\'t match'));
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch(`${API_BASE}/auth/accept-invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          full_name: fullName.trim(),
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        let errorMessage = 'Failed to accept invitation';
        if (data.detail) {
          if (typeof data.detail === 'string') {
            errorMessage = data.detail;
          } else if (Array.isArray(data.detail) && data.detail.length > 0) {
            errorMessage = data.detail[0].msg || data.detail[0].message || 'Validation error';
          } else if (typeof data.detail === 'object' && data.detail.msg) {
            errorMessage = data.detail.msg;
          }
        }
        setApiError(tx(errorMessage));
        return;
      }

      setIsSuccess(true);
    } catch {
      setApiError(tx('Network error. Please check your connection and try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  // Main form
  return (
    <div className="min-h-screen flex bg-background text-foreground font-sans">
      <AuthLeftPanel />

      <section className="w-full lg:w-3/5 flex flex-col items-center justify-center p-6 lg:p-12 relative">
        {/* Mobile logo */}
        <div className="lg:hidden mb-8">
          <img
            src="/images/stratum-logo.png"
            alt={tx('Stratum AI')}
            className="h-8"
            
            loading="lazy"
            decoding="async"
          />
        </div>

        <div className="w-full max-w-md bg-card border border-border rounded-xl p-8 shadow-xl">
          <h1 className="text-2xl font-semibold text-foreground mb-2">
            {tx('Join your team')}
          </h1>
          <p className="text-sm text-muted-foreground mb-6">
            {tx('You\'ve been invited to Stratum AI. Set up your account to get started.')}
          </p>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* API Error */}
            {apiError && (
              <div className="flex items-center gap-2 p-3 rounded-lg text-sm bg-red-500/10 border border-red-500/20 text-red-400">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{tx(apiError)}</span>
              </div>
            )}

            {/* Full Name */}
            <div className="space-y-2">
              <label htmlFor="invite-name" className="text-xs font-medium text-muted-foreground ms-1">
                {tx('Full Name')}
              </label>
              <div className="relative">
                <User className="absolute start-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  id="invite-name"
                  placeholder={tx('John Doe')}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, fullName: true }))}
                  className="w-full bg-muted border border-border rounded-lg ps-11 pe-4 py-3 text-sm text-foreground placeholder-muted-foreground outline-none focus:ring-2 focus:ring-secondary/30 focus:border-secondary/50 transition-colors duration-200"
                />
              </div>
              {fullNameError && (
                <p className="text-xs text-red-400 ms-1">{tx(fullNameError)}</p>
              )}
            </div>

            {/* Password */}
            <div className="space-y-2">
              <label htmlFor="invite-password" className="text-xs font-medium text-muted-foreground ms-1">
                {tx('Password')}
              </label>
              <div className="relative">
                <Lock className="absolute start-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="invite-password"
                  placeholder={tx('Min. 8 characters')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                  className="w-full bg-muted border border-border rounded-lg ps-11 pe-11 py-3 text-sm text-foreground placeholder-muted-foreground outline-none focus:ring-2 focus:ring-secondary/30 focus:border-secondary/50 transition-colors duration-200"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute end-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-muted-foreground transition-colors duration-200"
                  aria-label={showPassword ? tx('Hide password') : tx('Show password')}
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              {passwordError && (
                <p className="text-xs text-red-400 ms-1">{tx(passwordError)}</p>
              )}
            </div>

            {/* Confirm Password */}
            <div className="space-y-2">
              <label htmlFor="invite-confirm-password" className="text-xs font-medium text-muted-foreground ms-1">
                {tx('Confirm Password')}
              </label>
              <div className="relative">
                <Lock className="absolute start-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  id="invite-confirm-password"
                  placeholder={tx('Confirm your password')}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, confirmPassword: true }))}
                  className="w-full bg-muted border border-border rounded-lg ps-11 pe-11 py-3 text-sm text-foreground placeholder-muted-foreground outline-none focus:ring-2 focus:ring-secondary/30 focus:border-secondary/50 transition-colors duration-200"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute end-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-muted-foreground transition-colors duration-200"
                  aria-label={showConfirmPassword ? tx('Hide password') : tx('Show password')}
                >
                  {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              {confirmPasswordError && (
                <p className="text-xs text-red-400 ms-1">{tx(confirmPasswordError)}</p>
              )}
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-primary to-secondary text-background font-semibold rounded-lg py-3 hover:brightness-110 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isLoading ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  {tx('Activating account...')}
                </span>
              ) : (
                tx('Activate Account')
              )}
            </button>
          </form>

          {/* Footer link */}
          <p className="text-center text-sm mt-6 text-muted-foreground">
            {tx('Already have an account?')}{' '}
            <Link
              to="/login"
              className="text-secondary hover:text-secondary transition-colors duration-200 font-medium"
            >
              {tx('Sign in')}
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}

