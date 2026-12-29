/**
 * Authentication Context
 * Manages user authentication state across the application
 */

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { queryClient } from '@/lib/queryClient';
import { endClientSession } from '@/api/client';
import { useTenantStore } from '@/stores/tenantStore';
import { useIdleTimeout } from '@/hooks/useIdleTimeout';
import IdleTimeoutWarning from '@/components/auth/IdleTimeoutWarning';
import { tx } from '@/i18n/tx';

const API_BASE =
  window.__RUNTIME_CONFIG__?.VITE_API_URL || import.meta.env.VITE_API_URL || '/api/v1';

/**
 * Whether demo login is enabled. Controlled by VITE_ENABLE_DEMO_MODE env var.
 * Defaults to false in production builds. Evaluated lazily so runtime config
 * can be injected after module load.
 */
function isDemoModeEnabled(): boolean {
  return (
    window.__RUNTIME_CONFIG__?.VITE_ENABLE_DEMO_MODE === 'true' ||
    import.meta.env.VITE_ENABLE_DEMO_MODE === 'true'
  );
}

/**
 * Demo credentials loaded lazily — only pulled into memory when demo mode is active.
 * Tree-shaken in production builds when VITE_ENABLE_DEMO_MODE is not 'true'.
 */
let _demoCreds: Record<string, { email: string; password: string; user: User }> | null = null;
function getDemoCredentials(): Record<string, { email: string; password: string; user: User }> {
  if (!_demoCreds) {
    _demoCreds = {
      superadmin: {
        email: 'demo-superadmin@stratum.ai',
        password: 'demo-only-not-real',
        user: {
          id: 'demo-sa-001',
          email: 'demo-superadmin@stratum.ai',
          name: 'Demo Super Admin',
          role: 'superadmin',
          organization: 'Demo Organization',
          permissions: ['all'],
          tenant_id: 1,
          user_type: 'agency',
          cms_role: 'super_admin',
        },
      },
      admin: {
        email: 'demo-admin@stratum.ai',
        password: 'demo-only-not-real',
        user: {
          id: 'demo-admin-001',
          email: 'demo-admin@stratum.ai',
          name: 'Demo Admin',
          role: 'admin',
          organization: 'Demo Commerce',
          permissions: ['all'],
          tenant_id: 1,
          user_type: 'agency',
          cms_role: 'admin',
        },
      },
      manager: {
        email: 'demo-manager@stratum.ai',
        password: 'demo-only-not-real',
        user: {
          id: 'demo-mgr-001',
          email: 'demo-manager@stratum.ai',
          name: 'Demo Manager',
          role: 'manager',
          organization: 'Demo Commerce',
          permissions: ['read'],
          tenant_id: 1,
          user_type: 'agency',
        },
      },
      analyst: {
        email: 'demo-analyst@stratum.ai',
        password: 'demo-only-not-real',
        user: {
          id: 'demo-analyst-001',
          email: 'demo-analyst@stratum.ai',
          name: 'Demo Analyst',
          role: 'analyst',
          organization: 'Demo Commerce',
          permissions: ['read'],
          tenant_id: 1,
          user_type: 'agency',
        },
      },
      viewer: {
        email: 'demo-viewer@stratum.ai',
        password: 'demo-only-not-real',
        user: {
          id: 'demo-viewer-001',
          email: 'demo-viewer@stratum.ai',
          name: 'Demo Client Viewer',
          role: 'viewer',
          organization: 'Demo Commerce',
          permissions: ['read'],
          tenant_id: 1,
          user_type: 'portal',
          client_id: 1,
        },
      },
    };
  }
  return _demoCreds;
}

/** Decode JWT payload without a library */
function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64));
  } catch {
    return {};
  }
}

/**
 * Ask the server to end this session's tokens. Never throws and never blocks.
 *
 * Clearing storage alone left the refresh token usable for up to 7 days, so a
 * copy of it (a shared machine, an extension, an XSS) outlived the logout.
 * The refresh token always goes to /auth/revoke, which needs no access token:
 * an idle logout usually comes after the 30-minute access token has expired,
 * and /auth/logout refuses that. The browser clock or a rate limit could also
 * make /auth/logout refuse a token that looks valid here, and the idle path
 * navigates away before any fallback could run, so the refresh token is never
 * left to /auth/logout alone. When the access token still looks usable it is
 * ended too, through /auth/logout. ``keepalive`` lets both requests finish
 * after the caller navigates away (idle timeout does, straight after).
 */
function endServerSession(accessToken: string | null, refreshToken: string | null): void {
  const exp = accessToken ? Number(decodeJwtPayload(accessToken).exp) : NaN;
  // A 30-second margin so the token cannot expire while the request is in flight.
  const accessUsable = !!accessToken && Number.isFinite(exp) && exp * 1000 > Date.now() + 30_000;

  const requests: Promise<Response>[] = [];
  if (refreshToken) {
    requests.push(
      fetch(`${API_BASE}/auth/revoke`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      })
    );
  }
  if (accessUsable) {
    requests.push(
      fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        keepalive: true,
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    );
  }
  // Best effort: local sign-out must not wait on, or fail with, the network.
  requests.forEach((request) => request?.catch(() => undefined));
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'superadmin' | 'admin' | 'manager' | 'analyst' | 'viewer';
  avatar?: string;
  organization?: string;
  permissions: string[];
  tenant_id?: number | null;
  /** "agency" (default) or "portal" (client viewer) */
  user_type?: 'agency' | 'portal';
  /** Client ID for portal (VIEWER) users */
  client_id?: number | null;
  /** CMS-specific role (separate from platform role) */
  cms_role?: string | null;
  /** CMS permission map fetched from the backend */
  cms_permissions?: Record<string, boolean>;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isDemoSession: boolean;
  login: (
    email: string,
    password: string
  ) => Promise<{
    success: boolean;
    error?: string;
    lockoutSeconds?: number;
    mfaRequired?: boolean;
    mfaToken?: string;
  }>;
  loginMfa: (
    email: string,
    mfaToken: string,
    code: string
  ) => Promise<{ success: boolean; error?: string }>;
  demoLogin: (
    role: 'superadmin' | 'admin' | 'manager' | 'analyst' | 'viewer'
  ) => Promise<{ success: boolean; error?: string; lockoutSeconds?: number }>;
  logout: () => void;
  updateUser: (userData: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_STORAGE_KEY = 'stratum_auth';
const ACCESS_TOKEN_KEY = 'access_token';
const REFRESH_TOKEN_KEY = 'refresh_token';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDemoSession, setIsDemoSession] = useState(false);

  // Check for existing session on mount and sync tenant store
  useEffect(() => {
    const isDemo = localStorage.getItem('stratum_demo_mode') === 'true';
    setIsDemoSession(isDemo);

    const stored = localStorage.getItem(AUTH_STORAGE_KEY);
    if (stored) {
      try {
        const parsedUser = JSON.parse(stored) as User;

        // Validate required fields before trusting the stored session
        if (!parsedUser.id || !parsedUser.email || !parsedUser.role) {
          throw new Error('Invalid stored user: missing required fields');
        }

        setUser(parsedUser);

        // Sync tenant context to Zustand store on session restore
        const tenantStore = useTenantStore.getState();
        if (parsedUser.tenant_id && !tenantStore.tenantId) {
          tenantStore.setTenantId(parsedUser.tenant_id);
        }
      } catch (e) {
        localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    }
    setIsLoading(false);
  }, []);

  // Establish the client session from a successful token response. Shared by
  // password login and the MFA second-factor exchange.
  const establishSession = async (data: any, email: string): Promise<void> => {
    // A new session never sees data cached by the previous one (e.g. a
    // session that expired without logout, then another user signed in).
    queryClient.clear();
    if (data.data?.access_token) {
      sessionStorage.setItem(ACCESS_TOKEN_KEY, data.data.access_token);
    }
    if (data.data?.refresh_token) {
      sessionStorage.setItem(REFRESH_TOKEN_KEY, data.data.refresh_token);
    }

    if (data.data?.available_tenants && Array.isArray(data.data.available_tenants)) {
      localStorage.setItem(
        'stratum_available_tenants',
        JSON.stringify(data.data.available_tenants)
      );
    }

    const jwtPayload = data.data?.access_token ? decodeJwtPayload(data.data.access_token) : {};
    const jwtTenantId = jwtPayload.tenant_id as number | undefined;

    const userResponse = await fetch(`${API_BASE}/users/me`, {
      headers: { Authorization: `Bearer ${data.data.access_token}` },
    });

    let userInfo: User;
    if (userResponse.ok) {
      const userData = await userResponse.json();
      const tenantId = userData.data.tenant_id ?? jwtTenantId ?? null;
      const backendRole = userData.data.role || 'analyst';
      const validRoles = ['superadmin', 'admin', 'manager', 'analyst', 'viewer'];
      const mappedRole = validRoles.includes(backendRole) ? backendRole : 'analyst';
      userInfo = {
        id: String(userData.data.id),
        email: userData.data.email,
        name: userData.data.full_name || userData.data.email,
        role: mappedRole as User['role'],
        permissions: ['all'],
        tenant_id: tenantId,
        user_type: userData.data.user_type || 'agency',
        client_id: userData.data.client_id ?? null,
        cms_role: userData.data.cms_role ?? null,
      };
    } else {
      // Fallback if /me fails - create user from token claims
      userInfo = {
        id: String(jwtPayload.sub ?? '1'),
        email: email,
        name: email.split('@')[0],
        role: (jwtPayload.role as User['role']) ?? 'admin',
        permissions: ['all'],
        tenant_id: jwtTenantId ?? null,
        user_type: 'agency',
        cms_role: (jwtPayload.cms_role as string) ?? null,
      };
    }

    setUser(userInfo);
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userInfo));

    const tenantStore = useTenantStore.getState();
    if (userInfo.tenant_id) {
      tenantStore.setTenantId(userInfo.tenant_id);
    }
    tenantStore.setUser({
      id: Number(userInfo.id),
      email: userInfo.email,
      full_name: userInfo.name,
      role: userInfo.role,
      avatar_url: userInfo.avatar ?? null,
      locale: 'en',
      timezone: 'UTC',
      is_active: true,
      is_verified: true,
      last_login_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    });
  };

  const login = async (
    email: string,
    password: string
  ): Promise<{
    success: boolean;
    error?: string;
    lockoutSeconds?: number;
    mfaRequired?: boolean;
    mfaToken?: string;
  }> => {
    const MAX_RETRIES = 2;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        // Call the actual backend API
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);

        const response = await fetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email, password }),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        const data = await response.json();

        if (!response.ok) {
          // Handle 429 Too Many Requests — account lockout
          if (response.status === 429) {
            const retryAfter = response.headers.get('Retry-After');
            let lockoutSeconds = 900; // default 15 minutes
            if (retryAfter) {
              const parsed = parseInt(retryAfter, 10);
              if (!isNaN(parsed) && parsed > 0) lockoutSeconds = parsed;
            } else if (typeof data.detail === 'string') {
              // Try to extract seconds from detail message: "Try again in 123 seconds."
              const match = data.detail.match(/(\d+)\s*seconds?/i);
              if (match) lockoutSeconds = parseInt(match[1], 10);
            }
            return {
              success: false,
              error: 'Too many failed login attempts.',
              lockoutSeconds,
            };
          }

          // Handle Pydantic validation errors (array of {type, loc, msg, input, ctx})
          let errorMessage = 'Login failed';
          if (data.detail) {
            if (typeof data.detail === 'string') {
              errorMessage = data.detail;
            } else if (Array.isArray(data.detail) && data.detail.length > 0) {
              // Extract message from first validation error
              errorMessage = data.detail[0].msg || data.detail[0].message || 'Validation error';
            } else if (typeof data.detail === 'object' && data.detail.msg) {
              errorMessage = data.detail.msg;
            }
          }
          return { success: false, error: errorMessage };
        }

        // MFA gate: the backend withholds tokens until the second factor is
        // verified. Surface that to the UI instead of completing the session.
        if (data.data?.mfa_required) {
          return {
            success: false,
            mfaRequired: true,
            mfaToken: data.data.mfa_token as string,
          };
        }

        await establishSession(data, email);
        return { success: true };
      } catch (error) {
        // On last attempt, return the actual error details
        if (attempt === MAX_RETRIES) {
          const msg =
            error instanceof DOMException && error.name === 'AbortError'
              ? 'Connection timed out. The server may be starting up — please try again in a few seconds.'
              : error instanceof TypeError
                ? tx('Cannot reach server ({{server}}). Check your connection.', { server: API_BASE })
                : tx('Connection failed: {{reason}}', { reason: error instanceof Error ? error.message : tx('Unknown error') });

          return { success: false, error: msg };
        }
        // Wait briefly before retrying (1s, then 2s)
        await new Promise((r) => setTimeout(r, (attempt + 1) * 1000));
      }
    }

    return { success: false, error: 'Login failed. Please try again.' };
  };

  // Second step of MFA login: exchange the challenge token + TOTP/backup code
  // for real tokens, then establish the session.
  const loginMfa = async (
    email: string,
    mfaToken: string,
    code: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      const response = await fetch(`${API_BASE}/auth/login/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfa_token: mfaToken, code }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const data = await response.json();

      if (!response.ok) {
        let errorMessage = 'Verification failed';
        if (data.detail) {
          if (typeof data.detail === 'string') {
            errorMessage = data.detail;
          } else if (Array.isArray(data.detail) && data.detail.length > 0) {
            errorMessage = data.detail[0].msg || data.detail[0].message || 'Invalid code';
          } else if (typeof data.detail === 'object' && data.detail.msg) {
            errorMessage = data.detail.msg;
          }
        }
        return { success: false, error: errorMessage };
      }

      await establishSession(data, email);
      return { success: true };
    } catch (error) {
      const msg =
        error instanceof DOMException && error.name === 'AbortError'
          ? tx('Connection timed out. Please try again.')
          : tx('Connection failed: {{reason}}', { reason: error instanceof Error ? error.message : tx('Unknown error') });
      return { success: false, error: msg };
    }
  };

  /** Client-side demo login — creates a mock session without hitting the backend */
  const demoLogin = useCallback(
    async (
      role: 'superadmin' | 'admin' | 'manager' | 'analyst' | 'viewer'
    ): Promise<{ success: boolean; error?: string }> => {
      if (!isDemoModeEnabled()) return { success: false, error: 'Demo mode is disabled' };

      const demo = getDemoCredentials()[role];
      if (!demo) return { success: false, error: 'Unknown demo role' };

      // First try the real backend
      try {
        const result = await login(demo.email, demo.password);
        if (result.success) return result;
      } catch {
        // Backend unavailable — fall through to client-side fallback
      }

      // Client-side fallback: set user directly without API. Like a real
      // login, it never shows data cached by the previous session.
      queryClient.clear();
      const demoUser = { ...demo.user };

      setUser(demoUser);
      setIsDemoSession(true);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(demoUser));
      localStorage.setItem('stratum_demo_mode', 'true');

      // Set a placeholder token so the API interceptor doesn't redirect
      sessionStorage.setItem(ACCESS_TOKEN_KEY, 'demo-token');
      sessionStorage.setItem(REFRESH_TOKEN_KEY, 'demo-refresh-token');

      // Sync tenant store
      const tenantStore = useTenantStore.getState();
      if (demoUser.tenant_id) {
        tenantStore.setTenantId(demoUser.tenant_id);
      }
      tenantStore.setUser({
        id: Number(demoUser.id.replace(/\D/g, '')) || 1,
        email: demoUser.email,
        full_name: demoUser.name,
        role: demoUser.role,
        avatar_url: null,
        locale: 'en',
        timezone: 'UTC',
        is_active: true,
        is_verified: true,
        last_login_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      });

      return { success: true };
    },
    [login]
  );

  const logout = () => {
    // Read the tokens before they are cleared below.
    endServerSession(
      sessionStorage.getItem(ACCESS_TOKEN_KEY),
      sessionStorage.getItem(REFRESH_TOKEN_KEY)
    );
    // Drop the API client's in-memory token and discard any refresh in flight.
    endClientSession();
    setUser(null);
    setIsDemoSession(false);
    localStorage.removeItem(AUTH_STORAGE_KEY);
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem('stratum_demo_mode');
    // BUG-023: Clean up all onboarding-related localStorage keys on logout
    localStorage.removeItem('stratum_onboarding_progress');
    localStorage.removeItem('stratum_onboarding_dismissed');
    localStorage.removeItem('stratum_onboarding_skipped');
    localStorage.removeItem('stratum_onboarding_demo_dismissed');
    localStorage.removeItem('stratum_available_tenants');
    // Clear Zustand tenant store on logout
    useTenantStore.getState().logout();
    // Clear React Query cache to prevent stale tenant data after switching accounts
    queryClient.clear();
  };

  const updateUser = (userData: Partial<User>) => {
    if (user) {
      const updatedUser = { ...user, ...userData };
      setUser(updatedUser);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updatedUser));
    }
  };

  // Role-based idle timeout — stricter for privileged roles
  const ROLE_TIMEOUT_MS: Record<string, number> = {
    superadmin: 15 * 60 * 1000, // 15 min
    admin: 15 * 60 * 1000, // 15 min
    manager: 30 * 60 * 1000, // 30 min
    analyst: 30 * 60 * 1000, // 30 min
    viewer: 60 * 60 * 1000, // 60 min
  };
  const idleTimeout = user ? (ROLE_TIMEOUT_MS[user.role] ?? 30 * 60 * 1000) : 30 * 60 * 1000;

  const { isWarning, secondsLeft, resetTimer } = useIdleTimeout({
    timeout: idleTimeout,
    warningDuration: 60 * 1000, // 60-second warning
    onTimeout: () => {
      logout();
      window.location.href = '/login?reason=idle';
    },
    enabled: !!user, // Only active when logged in
  });

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: !!user,
      isLoading,
      isDemoSession,
      login,
      loginMfa,
      demoLogin,
      logout,
      updateUser,
    }),
    [user, isLoading, isDemoSession, login, loginMfa, demoLogin, logout, updateUser]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {isWarning && <IdleTimeoutWarning secondsLeft={secondsLeft} onStay={resetTimer} />}
    </AuthContext.Provider>
  );
}

/**
 * Like useAuth, but returns undefined outside an AuthProvider instead of
 * throwing. For UI that only adapts to the user's role (B-071): the backend
 * remains the authority on what each role may do.
 */
export function useOptionalAuth(): AuthContextType | undefined {
  return useContext(AuthContext);
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
