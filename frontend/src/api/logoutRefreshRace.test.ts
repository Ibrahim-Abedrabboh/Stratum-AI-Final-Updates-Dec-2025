/**
 * A refresh still in flight when the user logs out must not sign them back in.
 *
 * The 401 interceptor posts the refresh token and, when the reply arrives,
 * stores the new access and refresh tokens. If the user logged out while it
 * was in flight, logout ended only the old refresh token, and the reply then
 * put a new 7-day refresh token and an access token back in the tab.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';

import { apiClient, endClientSession, getAccessToken, setAccessToken } from './client';

const errorHandler = (apiClient.interceptors.response as any).handlers[0].rejected;

describe('logout during a token refresh', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let postSpy: ReturnType<typeof vi.spyOn>;
  const originalLocation = window.location;

  beforeEach(() => {
    sessionStorage.clear();
    setAccessToken('at-old');
    sessionStorage.setItem('refresh_token', 'rt-old');
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    postSpy = vi.spyOn(axios, 'post');
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: 'http://localhost/app' },
    });
  });

  afterEach(() => {
    postSpy.mockRestore();
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });

  function deferredRefresh() {
    let resolve!: (v: unknown) => void;
    let reject!: (e: unknown) => void;
    postSpy.mockReturnValueOnce(
      new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      })
    );
    return { resolve, reject };
  }

  it('drops the tokens a refresh returns after logout and revokes the new refresh token', async () => {
    const refresh = deferredRefresh();
    const pending = errorHandler({ response: { status: 401 }, config: { headers: {} } });

    // The user logs out while the refresh is in flight.
    endClientSession();
    sessionStorage.removeItem('refresh_token');

    refresh.resolve({ data: { data: { access_token: 'at-new', refresh_token: 'rt-new' } } });
    await expect(pending).rejects.toBeDefined();

    expect(sessionStorage.getItem('refresh_token')).toBeNull();
    expect(sessionStorage.getItem('access_token')).toBeNull();
    expect(getAccessToken()).toBeNull();
    const revokes = fetchMock.mock.calls.filter(([url]) => /\/auth\/revoke$/.test(String(url)));
    expect(revokes).toHaveLength(1);
    expect(JSON.parse(revokes[0][1].body)).toEqual({ refresh_token: 'rt-new' });
    // Logout owns the navigation; the interceptor must not add a redirect.
    expect(window.location.href).toBe('http://localhost/app');
  });

  it('does not send the user to the session-expired page when a refresh fails after logout', async () => {
    const refresh = deferredRefresh();
    const pending = errorHandler({ response: { status: 401 }, config: { headers: {} } });

    endClientSession();
    refresh.reject({ response: { status: 503 } });
    await expect(pending).rejects.toBeDefined();

    expect(window.location.href).toBe('http://localhost/app');
  });

  it('endClientSession clears the in-memory access token', () => {
    setAccessToken('at-live');
    endClientSession();
    expect(getAccessToken()).toBeNull();
    expect(sessionStorage.getItem('access_token')).toBeNull();
  });

  it('a refresh without a logout still stores the new tokens', async () => {
    postSpy.mockResolvedValueOnce({
      data: { data: { access_token: 'at-new', refresh_token: 'rt-new' } },
    });
    // The retried request goes through apiClient; make it resolve.
    const adapter = vi.fn().mockResolvedValue({ status: 200, data: {}, headers: {}, config: {} });
    await errorHandler({ response: { status: 401 }, config: { headers: {}, adapter } });

    expect(sessionStorage.getItem('refresh_token')).toBe('rt-new');
    expect(getAccessToken()).toBe('at-new');
  });
});
