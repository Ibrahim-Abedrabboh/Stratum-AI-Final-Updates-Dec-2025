/**
 * B-014: refresh tokens live only in sessionStorage.
 *
 * The 401 interceptor in api/client.ts refreshes from sessionStorage, but
 * useLogin and TenantSwitcher wrote the refresh token to localStorage. That
 * left a long-lived token in persistent, XSS-reachable storage, and after a
 * tenant switch the interceptor kept refreshing with the *previous* tenant's
 * token, silently moving the user back to that tenant.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { setRefreshToken } from './client';

describe('setRefreshToken', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('stores the token in sessionStorage only', () => {
    setRefreshToken('rt-new');

    expect(sessionStorage.getItem('refresh_token')).toBe('rt-new');
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });

  it('removes a stale localStorage copy left by older builds', () => {
    localStorage.setItem('refresh_token', 'rt-stale');

    setRefreshToken('rt-new');

    expect(localStorage.getItem('refresh_token')).toBeNull();
  });

  it('clears both stores on null', () => {
    sessionStorage.setItem('refresh_token', 'rt');
    localStorage.setItem('refresh_token', 'rt');

    setRefreshToken(null);

    expect(sessionStorage.getItem('refresh_token')).toBeNull();
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });
});

describe('no module writes the refresh token to localStorage', () => {
  it('has no localStorage.setItem("refresh_token", ...) in src', () => {
    const sources = import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;

    // Guard against a glob that silently matches nothing.
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.keys(sources)).toContain('/src/api/client.ts');

    const offenders = Object.entries(sources)
      .filter(([, code]) => /localStorage\.setItem\(\s*['"]refresh_token['"]/.test(code))
      .map(([path]) => path);

    expect(offenders).toEqual([]);
  });
});
