"""CDN settings exist, so the CMS cache purge cannot crash on lookup.

B-079: _invalidate_cdn_cache read settings.cdn_provider and friends, but
Settings never declared them (extra="ignore"), so the first publish with
the purge enabled would raise AttributeError.
"""

from app.core.config import Settings


def test_cdn_settings_default_to_disabled():
    settings = Settings()
    assert settings.cdn_provider is None
    assert settings.cdn_api_key is None
    assert settings.cdn_zone_id is None
    assert settings.cdn_base_url is None


def test_cdn_settings_read_from_environment(monkeypatch):
    monkeypatch.setenv("CDN_PROVIDER", "cloudflare")
    monkeypatch.setenv("CDN_ZONE_ID", "zone-1")
    assert Settings().cdn_provider == "cloudflare"
    assert Settings().cdn_zone_id == "zone-1"
