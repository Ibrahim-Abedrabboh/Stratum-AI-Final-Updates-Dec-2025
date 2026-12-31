"""HTTP client for Google sign-in and the GA4 Admin and Data APIs (read only).

API definitions: https://analyticsdata.googleapis.com/$discovery/rest?version=v1beta
and https://analyticsadmin.googleapis.com/$discovery/rest?version=v1beta
"""

import asyncio
import re
from dataclasses import dataclass
from datetime import date
from typing import Any, Optional
from urllib.parse import urlencode

import httpx

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

SCOPE = "https://www.googleapis.com/auth/analytics.readonly"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"  # nosec B105
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
ADMIN_URL = "https://analyticsadmin.googleapis.com/v1beta"
DATA_URL = "https://analyticsdata.googleapis.com/v1beta"

_TIMEOUT = httpx.Timeout(30.0, connect=5.0)
_ATTEMPTS = 3
_PAGE_SIZE = 10_000

# GA4's own definition of paid traffic (default channel group).
PAID_MEDIUM = r"^(.*cp.*|ppc|retargeting|paid.*)$"
_SOURCE_WORDS = {
    "meta": {"facebook", "fb", "instagram", "ig", "meta"},
    "google": {"google", "googleads", "adwords", "youtube"},
    "tiktok": {"tiktok", "tiktokads"},
    "snapchat": {"snapchat", "snap", "snapchatads"},
}


class GA4Error(Exception):
    """A Google call failed. ``code`` is safe to store and show."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class GA4AccessError(GA4Error):
    """Google refuses access; trying again will not help, reconnecting may."""


@dataclass(frozen=True)
class GA4Tokens:
    """Tokens from one sign-in. Never log or return them."""

    access_token: str
    refresh_token: Optional[str]
    scopes: frozenset[str]


@dataclass
class PlatformTotals:
    """Measured GA4 purchases from one ad platform's paid traffic."""

    revenue: float = 0.0
    conversions: int = 0


def is_configured() -> bool:
    """True when this deployment has a Google sign-in client for GA4."""
    return bool(settings.ga4_client_id and settings.ga4_client_secret)


def authorization_url(state: str, redirect_uri: str) -> str:
    """The Google consent page, asking for read-only Analytics access only."""
    return f"{AUTH_URL}?" + urlencode(
        {
            "client_id": settings.ga4_client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": SCOPE,
            "state": state,
            # Both are needed for Google to return a refresh token every time.
            "access_type": "offline",
            "prompt": "consent",
        }
    )


def _error_reason(response: httpx.Response) -> str:
    """Google's machine-readable reason for a refusal, or an empty string."""
    try:
        error = response.json().get("error")
    except (ValueError, AttributeError):
        return ""
    if isinstance(error, str):  # OAuth endpoints
        return error
    details = error.get("details") if isinstance(error, dict) else None
    for detail in details if isinstance(details, list) else []:
        if isinstance(detail, dict) and detail.get("reason"):
            return str(detail["reason"])
    return ""


async def _request(method: str, url: str, **kwargs: Any) -> dict[str, Any]:
    """Call Google, retrying rate limits and outages. Raises :class:`GA4Error`."""
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        for attempt in range(_ATTEMPTS):
            last = attempt == _ATTEMPTS - 1
            try:
                response = await client.request(method, url, **kwargs)
            except httpx.HTTPError as exc:
                if last:
                    raise GA4Error("google_unreachable") from exc
                await asyncio.sleep(2**attempt)
                continue
            if response.is_success:
                try:
                    body = response.json() if response.content else {}
                except ValueError as exc:
                    raise GA4Error("google_error") from exc
                return body if isinstance(body, dict) else {}
            if (response.status_code == 429 or response.status_code >= 500) and (
                not last
            ):
                await asyncio.sleep(2**attempt)
                continue
            # Bodies can echo request details, so only the status is logged.
            logger.warning("ga4_request_failed", status=response.status_code)
            if response.status_code == 429:
                raise GA4Error("google_rate_limited")
            reason = _error_reason(response)
            if reason == "invalid_grant":
                raise GA4AccessError("access_revoked")
            # A disabled API or a wrong client id is this deployment's fault,
            # not the customer's, so it must not ask them to reconnect.
            if url != TOKEN_URL and reason != "SERVICE_DISABLED":
                if response.status_code in (401, 403, 404):
                    raise GA4AccessError("property_not_accessible")
            raise GA4Error("google_error")
    raise GA4Error("google_error")  # pragma: no cover - the loop always returns


async def _token(**fields: str) -> GA4Tokens:
    data = await _request(
        "POST",
        TOKEN_URL,
        data={
            "client_id": settings.ga4_client_id,
            "client_secret": settings.ga4_client_secret,
            **fields,
        },
    )
    if not data.get("access_token"):
        raise GA4AccessError("access_revoked")
    return GA4Tokens(
        access_token=data["access_token"],
        refresh_token=data.get("refresh_token"),
        scopes=frozenset(str(data.get("scope", "")).split()),
    )


async def exchange_code(code: str, redirect_uri: str) -> GA4Tokens:
    """Trade the one-time code from the consent page for tokens."""
    return await _token(
        grant_type="authorization_code", code=code, redirect_uri=redirect_uri
    )


async def access_token_from(refresh_token: str) -> str:
    """A short-lived access token for a stored connection."""
    tokens = await _token(grant_type="refresh_token", refresh_token=refresh_token)
    return tokens.access_token


async def revoke(token: str) -> None:
    """Withdraw Stratum's access at Google."""
    await _request("POST", REVOKE_URL, data={"token": token})


def _auth(access_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {access_token}"}


async def list_properties(access_token: str) -> list[dict[str, str]]:
    """Every GA4 property the signed-in person can read."""
    properties: list[dict[str, str]] = []
    page_token = ""
    while True:
        params: dict[str, Any] = {"pageSize": 200}
        if page_token:
            params["pageToken"] = page_token
        data = await _request(
            "GET",
            f"{ADMIN_URL}/accountSummaries",
            headers=_auth(access_token),
            params=params,
        )
        for account in data.get("accountSummaries", []):
            for item in account.get("propertySummaries", []):
                properties.append(
                    {
                        "id": str(item.get("property", "")).removeprefix("properties/"),
                        "name": item.get("displayName") or "",
                        "account": account.get("displayName") or "",
                    }
                )
        page_token = data.get("nextPageToken") or ""
        if not page_token:
            return properties


def platform_for_source(source: str) -> Optional[str]:
    """The ad platform a GA4 session source belongs to, by whole words."""
    words = set(re.split(r"[^a-z0-9]+", source.lower()))
    for platform, names in _SOURCE_WORDS.items():
        if words & names:
            return platform
    return None


async def paid_totals(
    access_token: str, property_id: str, day: date, currency: str
) -> dict[str, PlatformTotals]:
    """GA4 purchases on ``day`` from paid traffic, per ad platform.

    A platform with no paid sessions that day is absent: GA4 cannot see its
    traffic (usually missing UTM tags), which is not the same as no sales.
    """
    totals: dict[str, PlatformTotals] = {}
    offset = 0
    while True:
        report = await _request(
            "POST",
            f"{DATA_URL}/properties/{property_id}:runReport",
            headers=_auth(access_token),
            json={
                "dateRanges": [
                    {"startDate": day.isoformat(), "endDate": day.isoformat()}
                ],
                "dimensions": [{"name": "sessionSource"}, {"name": "sessionMedium"}],
                "metrics": [
                    {"name": "sessions"},
                    {"name": "purchaseRevenue"},
                    {"name": "ecommercePurchases"},
                ],
                "dimensionFilter": {
                    "filter": {
                        "fieldName": "sessionMedium",
                        "stringFilter": {
                            "matchType": "FULL_REGEXP",
                            "value": PAID_MEDIUM,
                            "caseSensitive": False,
                        },
                    }
                },
                "currencyCode": currency,
                "limit": _PAGE_SIZE,
                "offset": offset,
            },
        )
        if report.get("metadata", {}).get("dataLossFromOtherRow"):
            # Some sources were merged into "(other)", so totals are too low.
            raise GA4Error("report_incomplete")
        rows = report.get("rows", [])
        try:
            for row in rows:
                platform = platform_for_source(row["dimensionValues"][0]["value"])
                if platform is None:
                    continue
                total = totals.setdefault(platform, PlatformTotals())
                total.revenue += float(row["metricValues"][1]["value"])
                total.conversions += int(float(row["metricValues"][2]["value"]))
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise GA4Error("google_error") from exc
        offset += len(rows)
        if not rows or offset >= int(report.get("rowCount", 0)):
            return totals
