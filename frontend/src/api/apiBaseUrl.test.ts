/**
 * B-018: views must not fall back to the production API host.
 *
 * Nine views computed `import.meta.env.VITE_API_URL || 'https://api.stratumai.app/api/v1'`.
 * They ignored window.__RUNTIME_CONFIG__, so a staging or self-hosted build
 * without VITE_API_URL baked in sent bearer tokens (and SQL editor queries)
 * to production. They must use the client's resolved base URL instead.
 */
import { describe, expect, it } from 'vitest';

import { API_BASE_URL } from './client';

describe('API base URL resolution', () => {
  it('is exported for views that cannot use apiClient directly', () => {
    expect(typeof API_BASE_URL).toBe('string');
    expect(API_BASE_URL.length).toBeGreaterThan(0);
  });

  it('no runtime module falls back to a hardcoded production API host', () => {
    const sources = import.meta.glob(
      ['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/views/pages/resources/docs/**'],
      { query: '?raw', import: 'default', eager: true }
    ) as Record<string, string>;

    // Guard against a glob that silently matches nothing.
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.keys(sources)).toContain('/src/api/client.ts');

    const offenders = Object.entries(sources)
      .filter(([, code]) => /\|\|\s*['"]https:\/\/api\.stratumai\.app/.test(code))
      .map(([path]) => path);

    expect(offenders).toEqual([]);
  });
});
