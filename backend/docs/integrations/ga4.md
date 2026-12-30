# Google Analytics 4

Compares the revenue each ad platform reports with the revenue GA4 measured for
that platform's paid traffic. The result fills the variance part of the trust
gate panel and the attribution variance page. Without a connection, variance
stays "Not measured" and is left out of the score.

## Set up the server (once)

1. In a Google Cloud project, turn on the **Google Analytics Data API** and the
   **Google Analytics Admin API**.
2. Fill in the OAuth consent screen and add one scope:
   `https://www.googleapis.com/auth/analytics.readonly`.
3. Create an OAuth client of type **Web application** with this redirect URI,
   where the first part is the server's `OAUTH_REDIRECT_BASE_URL`:
   `https://api.stratumai.app/api/v1/oauth/ga4/callback`
4. Set `GA4_CLIENT_ID` and `GA4_CLIENT_SECRET` on the API **and** the worker.
   Set both or neither: production refuses to start with only one.

Until Google has reviewed the app, users see a warning page and the number of
users is limited. See
[Google's verification requirements](https://support.google.com/cloud/answer/13464321).

## Connect a workspace

An admin opens Settings, Integrations, **Connect with Google**, then chooses a
property. The plan must include attribution variance.

The public callback only passes Google's one-time code to the dashboard. The
signed-in admin who started the flow completes it. A link started by someone
else cannot attach a company's Analytics to another workspace.

## What is stored

`tenant_ga4_connections` holds one row per workspace: the refresh token,
encrypted with the workspace's key, and the property's ID and name. Access
tokens are never stored. Disconnecting revokes access at Google and deletes the
row. Past comparisons in `fact_attribution_variance_daily` are kept.

## How the comparison works

`tasks.attribution_variance_rollup` runs at 02:15 UTC.

- **Days:** two to four days ago. GA4 can take a day or two to finish a day,
  and repeating three days lets late data correct earlier results.
- **Traffic:** sessions with a paid medium (`cpc`, `ppc`, `paid...`,
  `retargeting`), matched to a platform by the words in the source.
- **Values:** `purchaseRevenue` and `ecommercePurchases`, converted by Google
  to the currency of the platform's campaigns.
- **Not measured:** a platform with no paid sessions in GA4 (usually missing
  UTM tags), or whose campaigns use several currencies. No row is written.
- **Zero revenue in GA4** while the platform reports sales is a 100% mismatch.

One workspace's Google failure does not stop the others. It is recorded in
`last_error`. When Google refuses access, the status becomes `error` until a
later run succeeds or an admin reconnects.

## Known limits

- A day follows the GA4 property's time zone and the ad account's time zone.
  If they differ, the days do not line up exactly.
- Platforms and GA4 attribute sales differently, so some difference is normal.
  The variance part of the score starts to drop above 10% and is zero from
  20%, which can take up to 20 points off the total.
- Only purchases are compared. Accounts that optimise for leads show zero
  revenue on both sides.
