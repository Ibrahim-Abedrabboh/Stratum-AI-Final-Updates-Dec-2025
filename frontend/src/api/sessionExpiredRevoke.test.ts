/**
 * A failed refresh must not leave a live refresh token behind.
 *
 * When /auth/refresh fails, the 401 interceptor discards the refresh token
 * and sends the user to the login page. A 429, a 503 or a network error does
 * not mean the token is dead, so it stayed usable server-side for up to
 * 7 days with nobody holding it legitimately. It is now revoked first, best
 * effort, through /auth/revoke. A 401 from /auth/refresh means the token is
 * already dead, so there is nothing to revoke.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';

import { apiClient } from './client';

const errorHandler = (apiClient.interceptors.response as any).handlers[0].rejected;

function revokeCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([url]) => /\/auth\/revoke$/.test(String(url)));
}

describe('session-expired path revokes a refresh token it throws away', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let postSpy: ReturnType<typeof vi.spyOn>;
  const originalLocation = window.location;

  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem('refresh_token', 'rt-live');
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    postSpy = vi.spyOn(axios, 'post');
    // The interceptor navigates to /login; keep jsdom from trying.
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: 'http://localhost/' },
    });
  });

  afterEach(() => {
    postSpy.mockRestore();
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });

  async function triggerFailedRefresh() {
    await errorHandler({ response: { status: 401 }, config: { headers: {} } }).catch(
      () => undefined
    );
  }

  it.each([
    ['a 503', { response: { status: 503 } }],
    ['a 429', { response: { status: 429 } }],
    ['a network error', { message: 'Network Error' }],
  ])('revokes the token when refresh fails with %s', async (_label, failure) => {
    postSpy.mockRejectedValueOnce(failure);
    await triggerFailedRefresh();

    const calls = revokeCalls(fetchMock);
    expect(calls).toHaveLength(1);
    const [, init] = calls[0];
    expect(init.method).toBe('POST');
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(init.body)).toEqual({ refresh_token: 'rt-live' });
    expect(sessionStorage.getItem('refresh_token')).toBeNull();
    expect(window.location.href).toContain('/login?reason=session_expired');
  });

  it('revokes the token when the refresh reply carries no access token', async () => {
    postSpy.mockResolvedValueOnce({ data: { data: {} } });
    await triggerFailedRefresh();

    expect(revokeCalls(fetchMock)).toHaveLength(1);
    expect(sessionStorage.getItem('refresh_token')).toBeNull();
  });

  it('does not call revoke when refresh says the token is already dead (401)', async () => {
    postSpy.mockRejectedValueOnce({ response: { status: 401 } });
    await triggerFailedRefresh();

    expect(revokeCalls(fetchMock)).toHaveLength(0);
    expect(sessionStorage.getItem('refresh_token')).toBeNull();
    expect(window.location.href).toContain('/login?reason=session_expired');
  });

  it('still clears the session when revoke itself fails', async () => {
    postSpy.mockRejectedValueOnce({ response: { status: 503 } });
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await triggerFailedRefresh();

    expect(sessionStorage.getItem('refresh_token')).toBeNull();
    expect(window.location.href).toContain('/login?reason=session_expired');
  });
});
