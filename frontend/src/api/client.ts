/**
 * Stratum AI - API Client
 *
 * Centralized axios client with tenant context and authentication.
 * Re-exports the existing api client with tenant-aware features.
 */

import axios, { AxiosInstance, AxiosRequestConfig, AxiosError } from 'axios';

// Runtime config (injected in index.html) takes priority over build-time env.
// Exported for the few views that still call fetch() directly, so they never
// fall back to a hardcoded production host (B-018).
export const API_BASE_URL =
  window.__RUNTIME_CONFIG__?.VITE_API_URL || import.meta.env.VITE_API_URL || '/api/v1';

// Create axios instance with default config
export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Token management — use in-memory + sessionStorage to reduce XSS persistence
// (sessionStorage is cleared when the tab closes, unlike localStorage)
let accessToken: string | null = null;

export const setAccessToken = (token: string | null) => {
  accessToken = token;
  if (token) {
    sessionStorage.setItem('access_token', token);
  } else {
    sessionStorage.removeItem('access_token');
  }
};

/**
 * Store or clear the refresh token.
 *
 * Refresh tokens live only in sessionStorage, which is where the 401
 * interceptor below reads them. Writing them anywhere else left a persistent,
 * XSS-reachable copy and, after a tenant switch, made the interceptor refresh
 * with the previous tenant's token (B-014). Any copy an older build left in
 * localStorage is removed here.
 */
export const setRefreshToken = (token: string | null) => {
  localStorage.removeItem('refresh_token');
  if (token) {
    sessionStorage.setItem('refresh_token', token);
  } else {
    sessionStorage.removeItem('refresh_token');
  }
};

export const getAccessToken = (): string | null => {
  if (!accessToken) {
    accessToken = sessionStorage.getItem('access_token');
  }
  return accessToken;
};

// Tenant ID management
let currentTenantId: number | null = null;

export const setTenantId = (tenantId: number | null) => {
  currentTenantId = tenantId;
  if (tenantId) {
    localStorage.setItem('tenant_id', String(tenantId));
  } else {
    localStorage.removeItem('tenant_id');
  }
};

export const getTenantId = (): number | null => {
  if (!currentTenantId) {
    const stored = localStorage.getItem('tenant_id');
    currentTenantId = stored ? parseInt(stored, 10) : null;
  }
  return currentTenantId;
};

// Request interceptor - add auth token and tenant ID
// NOTE: X-Superadmin-Bypass removed — bypass must be validated server-side only
apiClient.interceptors.request.use(
  (config) => {
    const token = getAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // Add tenant ID header
    const tenantId = getTenantId();
    if (tenantId && config.headers) {
      config.headers['X-Tenant-ID'] = String(tenantId);
    }

    // Let axios set the correct Content-Type with boundary for FormData
    if (config.data instanceof FormData && config.headers) {
      delete config.headers['Content-Type'];
    }

    return config;
  },
  (error) => Promise.reject(error)
);

/**
 * Ask the server to end a refresh token we are discarding. Never throws or
 * blocks; ``keepalive`` lets it finish while the page navigates to /login.
 * /auth/revoke needs no access token (the caller's has just failed).
 */
function revokeRefreshTokenBestEffort(refreshToken: string): void {
  try {
    fetch(`${API_BASE_URL}/auth/revoke`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    })?.catch(() => undefined);
  } catch {
    // Best effort: the local sign-out goes ahead regardless.
  }
}

// Bumped by every sign-out. A token refresh that started before a sign-out
// must not store what it gets back, or it signs the user straight back in.
let sessionGeneration = 0;

/**
 * Forget this tab's session in the API client. Call on logout, before the
 * tokens are cleared from storage: drops the in-memory access token (which
 * would otherwise keep being sent until a reload) and makes any refresh
 * already in flight discard its result.
 */
export function endClientSession(): void {
  sessionGeneration += 1;
  setAccessToken(null);
  endRefresh();
  refreshSubscribers = [];
}

// True while POST /auth/switch-tenant is in flight. The switch ends the
// access token it was made with, so other requests still running with it get
// 401; refreshing then would use the refresh token the switch just ended
// (signing the user out) or bring back home-workspace tokens. Those 401s are
// rejected as they are, and the page reloads after the switch.
let tenantSwitchInProgress = false;

/**
 * Await before posting /auth/switch-tenant. Waits for a refresh already in
 * flight: it has rotated the refresh token the switch is about to send, so the
 * switch has to use the tokens that refresh brings back.
 */
export async function beginTenantSwitch(): Promise<void> {
  while (isRefreshing) {
    await new Promise<void>((resolve) => refreshSettledWaiters.push(resolve));
  }
  tenantSwitchInProgress = true;
}

/** Call if the switch fails; on success the page reloads. */
export function endTenantSwitch(): void {
  tenantSwitchInProgress = false;
}

// Token refresh mutex — prevents multiple concurrent 401s from each
// attempting their own refresh.  The first 401 triggers the refresh;
// subsequent 401s wait for the same promise to resolve.
let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];
let refreshSettledWaiters: (() => void)[] = [];

/** Release the mutex. Every way out of a refresh must call this. */
function endRefresh() {
  isRefreshing = false;
  const waiters = refreshSettledWaiters;
  refreshSettledWaiters = [];
  waiters.forEach((resolve) => resolve());
}

function subscribeTokenRefresh(cb: (token: string) => void) {
  refreshSubscribers.push(cb);
}

function onTokenRefreshed(newToken: string) {
  refreshSubscribers.forEach((cb) => cb(newToken));
  refreshSubscribers = [];
}

// Response interceptor - handle errors and token refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

    // Handle 401 - try to refresh token
    if (
      error.response?.status === 401 &&
      tenantSwitchInProgress &&
      !String(originalRequest?.url ?? '').endsWith('/auth/switch-tenant')
    ) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      // If a refresh is already in progress, queue this request
      if (isRefreshing) {
        return new Promise((resolve) => {
          subscribeTokenRefresh((newToken: string) => {
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${newToken}`;
            }
            resolve(apiClient(originalRequest));
          });
        });
      }

      isRefreshing = true;

      const refreshToken = sessionStorage.getItem('refresh_token');
      const generation = sessionGeneration;
      try {
        if (refreshToken) {
          const response = await axios.post(`${API_BASE_URL}/auth/refresh`, {
            refresh_token: refreshToken,
          });

          // Backend returns APIResponse wrapper: { success, data: { access_token, refresh_token, ... } }
          const tokenData = response.data?.data ?? response.data;
          const newAccessToken = tokenData.access_token;
          const newRefreshToken = tokenData.refresh_token;

          // The user logged out while this refresh was in flight. Logout
          // ended the old refresh token; the server has just issued a new
          // one, so end that too and store nothing.
          if (generation !== sessionGeneration) {
            if (newRefreshToken) {
              revokeRefreshTokenBestEffort(newRefreshToken);
            }
            return Promise.reject(error);
          }

          if (!newAccessToken) {
            throw new Error('No access_token in refresh response');
          }

          setAccessToken(newAccessToken);

          // Persist the rotated refresh token so future refreshes work
          if (newRefreshToken) {
            sessionStorage.setItem('refresh_token', newRefreshToken);
          }

          endRefresh();
          onTokenRefreshed(newAccessToken);

          if (originalRequest.headers) {
            originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
          }
          return apiClient(originalRequest);
        }
        // Nothing to refresh with: the 401 is handed back below.
        endRefresh();
      } catch (refreshError) {
        // Logged out meanwhile: logout already cleared the session, ended the
        // tokens and owns the navigation.
        if (generation !== sessionGeneration) {
          return Promise.reject(error);
        }
        endRefresh();
        refreshSubscribers = [];
        // A 429, a 503, a network error or a malformed reply does not mean the
        // refresh token is dead, and it is about to be thrown away, so end it
        // on the server first. A 401 means it already is.
        if (refreshToken && (refreshError as AxiosError)?.response?.status !== 401) {
          revokeRefreshTokenBestEffort(refreshToken);
        }
        // Refresh failed - logout user
        setAccessToken(null);
        sessionStorage.removeItem('refresh_token');
        window.location.href = '/login?reason=session_expired';
      }
    }

    // Handle 402 Payment Required — backend returns structured payload
    // when a tier limit is hit (see services/tenant/limits.py). Dispatch
    // a global event so the UpgradePromptProvider can render the
    // limit-triggered upgrade card without coupling every API caller
    // to billing logic.
    if (error.response?.status === 402) {
      const payload = (error.response.data as { detail?: Record<string, unknown> })?.detail;
      if (payload && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('stratum:upgrade-required', { detail: payload }));
      }
    }

    return Promise.reject(error);
  }
);

// API Response types
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  meta?: Record<string, any>;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  skip: number;
  limit: number;
}

export default apiClient;
