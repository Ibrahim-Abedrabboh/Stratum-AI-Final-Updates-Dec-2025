/**
 * Answers every API call inside the browser, so the demo build never contacts
 * a backend. Reads return sample data; anything that would change data is
 * refused with a message.
 */

import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { apiClient } from '@/api/client';
import { toast } from '@/components/ui/use-toast';
import { sampleResponse } from './sampleData';

const API_PREFIX = '/api/v1';
export const READ_ONLY_MESSAGE = 'This is a demo with sample data, so changes are turned off.';

interface DemoResponse {
  status: number;
  data: unknown;
}

export function answer(method: string, path: string, params: URLSearchParams): DemoResponse {
  if (method.toUpperCase() !== 'GET') {
    toast({ title: 'Demo', description: READ_ONLY_MESSAGE });
    return { status: 409, data: { detail: READ_ONLY_MESSAGE } };
  }
  const data = sampleResponse(path, params);
  return data === undefined
    ? { status: 404, data: { detail: 'This is not part of the demo.' } }
    : { status: 200, data };
}

function resolve(url: string, extraParams?: Record<string, unknown>) {
  const parsed = new URL(url, window.location.origin);
  for (const [key, value] of Object.entries(extraParams ?? {})) {
    if (value !== undefined && value !== null) parsed.searchParams.set(key, String(value));
  }
  return { path: parsed.pathname.replace(API_PREFIX, ''), params: parsed.searchParams };
}

const demoAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const { path, params } = resolve(config.url ?? '/', config.params);
  const { status, data } = answer(config.method ?? 'get', path, params);
  const response = { data, status, statusText: '', headers: {}, config, request: {} };
  if (status >= 400) {
    throw new AxiosError(`Demo response ${status}`, undefined, config, {}, response);
  }
  return response;
};

/** Must run before the first render. */
export function installDemoApi(): void {
  apiClient.defaults.adapter = demoAdapter;
  axios.defaults.adapter = demoAdapter;

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    const isAsset = url.origin === window.location.origin && !url.pathname.startsWith('/api/');
    if (isAsset) return realFetch(input, init);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const { path, params } = resolve(url.href);
    const { status, data } = answer(method, path, params);
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}
