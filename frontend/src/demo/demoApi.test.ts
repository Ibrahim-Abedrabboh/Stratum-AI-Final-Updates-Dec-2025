import axios from 'axios';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { answer, installDemoApi, READ_ONLY_MESSAGE } from './demoApi';
import { sampleResponse } from './sampleData';

const none = new URLSearchParams();

describe('demo API', () => {
  const network = vi.fn(async () => new Response('asset'));
  const original = {
    fetch: window.fetch.bind(window),
    client: apiClient.defaults.adapter,
    axios: axios.defaults.adapter,
  };

  beforeAll(() => {
    window.fetch = network as unknown as typeof fetch;
    installDemoApi();
  });

  afterAll(() => {
    window.fetch = original.fetch;
    apiClient.defaults.adapter = original.client;
    axios.defaults.adapter = original.axios;
  });

  it('answers reads through axios without the network', async () => {
    const response = await apiClient.get('/campaigns', { params: { limit: 50 } });
    expect(response.data.data.items).toHaveLength(10);
    expect(network).not.toHaveBeenCalled();
  });

  it('never lets fetch reach an API, including another host', async () => {
    const local = await window.fetch('/api/v1/rules');
    const remote = await window.fetch('https://api.example.com/api/v1/rules');
    expect(local.status).toBe(200);
    expect(remote.status).toBe(200);
    expect(network).not.toHaveBeenCalled();
  });

  it('still loads the site’s own files', async () => {
    await window.fetch('/images/logo.png');
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each(['POST', 'put', 'PATCH', 'delete'])('refuses %s with an explanation', (method) => {
    expect(answer(method, '/campaigns', none)).toEqual({
      status: 409,
      data: { detail: READ_ONLY_MESSAGE },
    });
  });

  it('rejects refused writes the way axios callers expect', async () => {
    await expect(apiClient.post('/campaigns', {})).rejects.toMatchObject({
      response: { status: 409 },
    });
  });

  it('reports data the demo does not have as missing', () => {
    expect(answer('GET', '/users', none).status).toBe(404);
    expect(answer('GET', '/campaigns/999', none).status).toBe(404);
  });

  it('keeps totals consistent between pages', () => {
    const read = (path: string) =>
      (sampleResponse(path, none) as { data: Record<string, never> }).data as any;
    const listed = read('/campaigns').items.reduce((t: number, c: any) => t + c.revenue, 0);
    expect(read('/tenant/1/dashboard/overview').total_revenue).toBe(listed);
    expect(read('/profit/metrics/summary').totalRevenue).toBe(listed);
    expect(read('/attribution/summary').totalRevenue).toBe(listed);
  });
});
