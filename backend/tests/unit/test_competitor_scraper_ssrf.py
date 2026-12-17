# =============================================================================
# Stratum AI - Competitor scraper SSRF tests (B-046)
# =============================================================================
"""The competitor domain is tenant input; the scraper must never fetch an
internal address, directly or through a redirect.

DNS is pinned with a fake ``getaddrinfo`` and HTTP with ``httpx.MockTransport``
so the tests are hermetic: ``public.example`` resolves to a public address,
``internal.example`` to a private one.
"""

import socket

import httpx
import pytest

from app.services import competitor_scraper

pytestmark = [pytest.mark.unit, pytest.mark.asyncio]

_ADDRESSES = {
    "public.example": "93.184.216.34",
    "www.facebook.com": "157.240.1.35",
    "internal.example": "10.0.0.5",
}


@pytest.fixture
def fake_dns(monkeypatch):
    real = socket.getaddrinfo

    def getaddrinfo(host, port, *args, **kwargs):
        if host in _ADDRESSES:
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (_ADDRESSES[host], 0))]
        return real(host, port, *args, **kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)


@pytest.fixture
def web(monkeypatch):
    """Route every httpx.AsyncClient through a recording mock transport."""
    seen: list[str] = []
    pages: dict[str, httpx.Response] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return pages.get(str(request.url), httpx.Response(404))

    real_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", client_factory)
    return seen, pages


def _html(title: str) -> httpx.Response:
    return httpx.Response(200, html=f"<html><head><title>{title}</title></head></html>")


async def test_private_address_is_never_fetched(web):
    seen, _ = web

    result = await competitor_scraper.scrape_website("http://169.254.169.254/latest/")

    assert seen == []
    assert result.meta_title is None
    assert result.scrape_error


async def test_redirect_to_internal_host_is_not_followed(fake_dns, web):
    seen, pages = web
    pages["https://public.example"] = httpx.Response(
        302, headers={"Location": "http://internal.example/secret"}
    )
    pages["http://internal.example/secret"] = _html("SECRET")

    result = await competitor_scraper.scrape_website("public.example")

    assert "http://internal.example/secret" not in seen
    assert result.meta_title != "SECRET"
    assert result.scrape_error


async def test_public_site_and_public_redirect_still_scrape(fake_dns, web):
    _, pages = web
    pages["https://public.example"] = httpx.Response(
        301, headers={"Location": "https://public.example/home"}
    )
    pages["https://public.example/home"] = _html("Acme Co")

    result = await competitor_scraper.scrape_website("public.example")

    assert result.scrape_error is None
    assert result.meta_title == "Acme Co"


async def test_facebook_lookup_refuses_private_address(web):
    seen, _ = web

    name = await competitor_scraper.fetch_fb_page_display_name("http://127.0.0.1/admin")

    assert name is None
    assert seen == []
