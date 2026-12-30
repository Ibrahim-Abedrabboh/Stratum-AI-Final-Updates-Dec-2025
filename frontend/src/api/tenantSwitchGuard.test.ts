/**
 * A workspace switch ends the access token it was made with (#847), so
 * requests still in flight with that token get 401. The interceptor must not
 * treat those as an expired session: refreshing with the refresh token the
 * switch just ended fails and signs the user out, and refreshing with the new
 * one brings back home-workspace tokens. While a switch is in progress such
 * 401s are rejected as they are; the page reloads after the switch.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';

import { apiClient, beginTenantSwitch, endTenantSwitch, setAccessToken } from './client';

const errorHandler = (apiClient.interceptors.response as any).handlers[0].rejected;

describe('401s during a workspace switch', () => {
  let postSpy: ReturnType<typeof vi.spyOn>;
  const originalLocation = window.location;

  beforeEach(() => {
    sessionStorage.clear();
    setAccessToken('at-old');
    sessionStorage.setItem('refresh_token', 'rt-old');
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true }) as unknown as typeof fetch;
    postSpy = vi.spyOn(axios, 'post');
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: 'http://localhost/app' },
    });
  });

  afterEach(() => {
    endTenantSwitch();
    postSpy.mockRestore();
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });

  it('rejects a 401 from another request without refreshing or redirecting', async () => {
    await beginTenantSwitch();
    const error = { response: { status: 401 }, config: { url: '/dashboard/summary', headers: {} } };

    await expect(errorHandler(error)).rejects.toBe(error);
    expect(postSpy).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('refresh_token')).toBe('rt-old');
    expect(window.location.href).toBe('http://localhost/app');
  });

  it('still refreshes for the switch request itself', async () => {
    await beginTenantSwitch();
    postSpy.mockRejectedValueOnce({ response: { status: 401 } });
    await errorHandler({
      response: { status: 401 },
      config: { url: '/auth/switch-tenant', headers: {} },
    }).catch(() => undefined);

    expect(postSpy).toHaveBeenCalledTimes(1);
  });

  it('refreshes normally again once the switch has ended', async () => {
    await beginTenantSwitch();
    endTenantSwitch();
    postSpy.mockRejectedValueOnce({ response: { status: 401 } });
    await errorHandler({
      response: { status: 401 },
      config: { url: '/dashboard/summary', headers: {} },
    }).catch(() => undefined);

    expect(postSpy).toHaveBeenCalledTimes(1);
  });

  it('waits for a refresh already in flight, so the switch uses the new tokens', async () => {
    let reply!: (value: unknown) => void;
    postSpy.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)) as never);
    const adapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) =>
      ({ data: {}, status: 200, statusText: 'OK', headers: {}, config }) as never;
    try {
      const request = errorHandler({
        response: { status: 401 },
        config: { url: '/dashboard/summary', headers: {} },
      });
      let started = false;
      const begin = beginTenantSwitch().then(() => (started = true));
      await Promise.resolve();
      expect(started).toBe(false);

      reply({ data: { data: { access_token: 'at-new', refresh_token: 'rt-new' } } });
      await begin;
      await request;
      expect(sessionStorage.getItem('refresh_token')).toBe('rt-new');
    } finally {
      apiClient.defaults.adapter = adapter;
    }
  });

  it('does not wait forever after a 401 with no refresh token', async () => {
    sessionStorage.removeItem('refresh_token');
    const error = { response: { status: 401 }, config: { url: '/dashboard/summary', headers: {} } };
    await errorHandler(error).catch(() => undefined);

    const outcome = await Promise.race([
      beginTenantSwitch().then(() => 'started'),
      new Promise((resolve) => setTimeout(() => resolve('stuck'), 200)),
    ]);
    expect(outcome).toBe('started');
  });
});
