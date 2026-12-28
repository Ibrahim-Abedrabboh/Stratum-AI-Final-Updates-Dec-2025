import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

export const DEMO_OUT_DIR = 'dist-demo';

/**
 * Settings that must not come from the shell or an .env file: a production
 * VITE_API_URL left in the environment must never reach the demo bundle.
 */
export const demoDefine = {
  'import.meta.env.VITE_API_URL': JSON.stringify('/api/v1'),
  'import.meta.env.VITE_WS_URL': JSON.stringify(''),
  'import.meta.env.VITE_SENTRY_DSN': JSON.stringify(''),
};

/** Turns the normal build into the public demo: `vite build --mode demo`. */
export function demoSite(): Plugin {
  return {
    name: 'stratum-demo-site',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html
          .replace('/src/main.tsx', '/src/demo/main.tsx')
          .replace(/<title>.*<\/title>/, '<title>Stratum AI demo - sample data</title>')
          .replace('</title>', '</title>\n    <meta name="robots" content="noindex, nofollow" />'),
    },
    closeBundle() {
      const out = path.resolve(import.meta.dirname, DEMO_OUT_DIR);
      // public/ also holds old standalone pages with login and sign-up forms.
      for (const file of readdirSync(out)) {
        if ((file.endsWith('.html') && file !== 'index.html') || file === 'env-config.js') {
          rmSync(path.join(out, file));
        }
      }
      writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
      writeFileSync(path.join(out, '_headers'), headers(readFileSync(path.join(out, 'index.html'), 'utf8')));
    },
  };
}

/** Cloudflare `_headers`. connect-src 'self' makes the browser block any other API. */
function headers(html: string): string {
  const inlineScripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`
  );
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${inlineScripts.join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; ');
  return [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Robots-Tag: noindex, nofollow',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '',
  ].join('\n');
}
