/**
 * Static pages in public/ must not share a name with an app route.
 *
 * Cloudflare serves `public/login.html` at `/login` before the app loads, so a
 * typed address, a refresh or a session-expired redirect would open the static
 * copy instead of the real page.
 */

import { describe, expect, it } from 'vitest';
import appSource from './App.tsx?raw';

// Still hides /glossary: it has terms the app's glossary page lacks. Remove this
// entry once those are moved or dropped.
const KNOWN_CONFLICTS = ['/glossary'];

const staticPages = Object.keys(import.meta.glob('/public/**/*.html'));
const routes = [...appSource.matchAll(/path="(\/[^"]*)"/g)].map((match) => match[1]);

describe('static pages', () => {
  it('finds the static pages and the routes to compare', () => {
    expect(staticPages).toContain('/public/landing.html');
    expect(routes).toContain('/login');
  });

  it('never hide an app route', () => {
    const addresses = staticPages.map((file) =>
      file.replace(/^\/public/, '').replace(/(\/index)?\.html$/, '')
    );

    expect(addresses.filter((address) => routes.includes(address || '/'))).toEqual(
      KNOWN_CONFLICTS
    );
  });
});
