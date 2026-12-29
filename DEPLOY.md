# Demo site: demo.stratumai.app

A static, read-only copy of the dashboard with invented sample data, hosted on
Cloudflare Workers. It has no backend: `frontend/src/demo/` answers every API
call inside the browser, and the site's security policy makes the browser block
calls to any other API.

It is a separate Worker (`stratumai-demo`). Production (`stratumai.app`,
`app.stratumai.app`) uses `wrangler.jsonc` and is not involved.

**Always pass `--config wrangler.demo.jsonc`.** Without it, Wrangler uses the
production config.

## First deploy

Needs Node 24 and access to the Cloudflare account that holds `stratumai.app`.
From the repository root:

```bash
npm --prefix frontend ci --legacy-peer-deps
npm --prefix frontend run build:demo
npx wrangler login
npx wrangler deploy --config wrangler.demo.jsonc
```

Cloudflare creates the `demo.stratumai.app` DNS record and certificate itself.
If a record with that name already exists, the deploy stops; remove the old
record first.

## Update

```bash
git pull
npm --prefix frontend ci --legacy-peer-deps
npm --prefix frontend run build:demo
npx wrangler deploy --config wrangler.demo.jsonc
```

## Preview on your computer

```bash
npm --prefix frontend run build:demo
npx wrangler dev --config wrangler.demo.jsonc
```

## Check after deploying

1. Open `https://demo.stratumai.app/dashboard/pacing` and refresh it.
2. In the browser's Network tab, filter for `api`. There should be no requests.
3. Open `https://app.stratumai.app` and confirm that it still works.

## Logs

The site is static files with no server code, so there are no application logs.
Traffic is shown in the Cloudflare dashboard under the `stratumai-demo` Worker.

## Roll back

```bash
npx wrangler deployments list --config wrangler.demo.jsonc
npx wrangler rollback --config wrangler.demo.jsonc
```

To take the demo offline, delete the `stratumai-demo` Worker in the Cloudflare
dashboard. Check the name first: `stratumai` is production.

## Change the content

- Sample data: `frontend/src/demo/sampleData.ts`
- Pages: `frontend/src/demo/DemoApp.tsx`
- Menu and sample-data notice: `frontend/src/demo/DemoLayout.tsx`
- Security headers: `frontend/vite.demo.ts`

Everything in the bundle is public. Never put real data or secrets in it.
