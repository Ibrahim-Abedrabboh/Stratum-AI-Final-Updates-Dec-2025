# =============================================================================
# Stratum AI - Configuration Validation Test Suite
# =============================================================================
"""
Tests verifying that the Settings class correctly validates configuration:
- Weak/default keys are detected
- Database URL normalization works
- Required security fields are enforced
- Environment-specific behavior (dev vs production)
- Stripe configuration validation
"""

import os
import warnings

import pytest

# ---------------------------------------------------------------------------
# Helper: create a Settings instance with specific env vars
# ---------------------------------------------------------------------------


def _make_settings(**overrides):
    """Create a fresh Settings instance with specific overrides.

    We import Settings inside the function to avoid module-level side effects
    from the global settings singleton, and we pass overrides as environment
    variables.
    """
    # Save and set env vars
    saved = {}
    for key, val in overrides.items():
        env_key = key.upper()
        saved[env_key] = os.environ.get(env_key)
        os.environ[env_key] = str(val)

    try:
        # Import fresh to avoid cached settings
        from app.core.config import Settings

        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            s = Settings()
        return s, w
    finally:
        # Restore env vars
        for env_key, old_val in saved.items():
            if old_val is None:
                os.environ.pop(env_key, None)
            else:
                os.environ[env_key] = old_val


# ---------------------------------------------------------------------------
# 1. Security Key Validation
# ---------------------------------------------------------------------------


@pytest.mark.unit
class TestSecurityKeyValidation:
    """Tests that weak or missing security keys produce warnings."""

    def test_short_secret_key_warns(self) -> None:
        """A SECRET_KEY shorter than 32 chars triggers a warning."""
        _, w = _make_settings(
            secret_key="tooshort",
            jwt_secret_key="a" * 32,
            pii_encryption_key="b" * 32,
        )
        warning_messages = [str(warning.message) for warning in w]
        assert any("SECRET_KEY" in msg for msg in warning_messages)

    def test_short_jwt_key_warns(self) -> None:
        """A JWT_SECRET_KEY shorter than 32 chars triggers a warning."""
        _, w = _make_settings(
            secret_key="a" * 32,
            jwt_secret_key="short",
            pii_encryption_key="b" * 32,
        )
        warning_messages = [str(warning.message) for warning in w]
        assert any("JWT_SECRET_KEY" in msg for msg in warning_messages)

    def test_short_pii_key_warns(self) -> None:
        """A PII_ENCRYPTION_KEY shorter than 32 chars triggers a warning."""
        _, w = _make_settings(
            secret_key="a" * 32,
            jwt_secret_key="b" * 32,
            pii_encryption_key="short",
        )
        warning_messages = [str(warning.message) for warning in w]
        assert any("PII_ENCRYPTION_KEY" in msg for msg in warning_messages)

    def test_strong_keys_no_key_length_warning(self) -> None:
        """Strong 32+ char random keys should not trigger length warnings."""
        import secrets

        _, w = _make_settings(
            secret_key=secrets.token_urlsafe(32),
            jwt_secret_key=secrets.token_urlsafe(32),
            pii_encryption_key=secrets.token_urlsafe(32),
        )
        # Filter for length-related warnings only
        length_warnings = [
            str(warning.message)
            for warning in w
            if "must be set and be at least 32" in str(warning.message)
        ]
        assert len(length_warnings) == 0


# ---------------------------------------------------------------------------
# 2. Weak Key Pattern Detection
# ---------------------------------------------------------------------------


@pytest.mark.unit
class TestWeakKeyPatterns:
    """Tests that common weak key patterns are detected."""

    @pytest.mark.parametrize(
        "weak_value",
        [
            "dev-secret-key-that-is-long-enough-32chars",
            "changeme-this-is-my-super-long-secret-key",
            "test-key-long-enough-for-thirty-two-chars",
            "placeholder-value-that-is-really-long-xxx",
            "insecure-key-aaaaaaaaaaaaaaaaaaaaaaaaa",
        ],
    )
    def test_weak_patterns_detected(self, weak_value: str) -> None:
        """Keys containing common weak patterns produce warnings."""
        _, w = _make_settings(
            secret_key=weak_value,
            jwt_secret_key="x" * 32,
            pii_encryption_key="y" * 32,
        )
        warning_messages = " ".join(str(warning.message) for warning in w)
        assert (
            "weak" in warning_messages.lower() or "SECURITY WARNING" in warning_messages
        )


# ---------------------------------------------------------------------------
# 3. Database URL Normalization
# ---------------------------------------------------------------------------


@pytest.mark.unit
class TestDatabaseURLNormalization:
    """Tests for automatic database URL driver normalization."""

    def test_async_url_gets_asyncpg_driver(self) -> None:
        """DATABASE_URL starting with postgresql:// gets asyncpg driver added."""
        s, _ = _make_settings(
            database_url="postgresql://user:pass@localhost:5432/db",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
        )
        assert s.database_url.startswith("postgresql+asyncpg://")

    def test_postgres_shorthand_normalized(self) -> None:
        """DATABASE_URL starting with postgres:// (Heroku/Railway style) is normalized."""
        s, _ = _make_settings(
            database_url="postgres://user:pass@host:5432/db",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
        )
        assert s.database_url.startswith("postgresql+asyncpg://")

    def test_sync_url_strips_asyncpg(self) -> None:
        """DATABASE_URL_SYNC should NOT have asyncpg driver."""
        s, _ = _make_settings(
            database_url_sync="postgresql+asyncpg://user:pass@localhost:5432/db",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
        )
        assert not s.database_url_sync.startswith("postgresql+asyncpg://")
        assert s.database_url_sync.startswith("postgresql://")


# ---------------------------------------------------------------------------
# 4. Environment Properties
# ---------------------------------------------------------------------------


@pytest.mark.unit
class TestEnvironmentProperties:
    """Tests for environment detection properties."""

    def test_is_development_true_by_default(self) -> None:
        """Default APP_ENV is 'development'."""
        s, _ = _make_settings(
            app_env="development",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
        )
        assert s.is_development is True
        assert s.is_production is False

    def test_is_production_when_set(self) -> None:
        """APP_ENV=production sets is_production to True."""
        s, _ = _make_settings(
            app_env="production",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
            use_mock_ad_data="false",
            cors_origins="https://app.stratum.ai",
            frontend_url="https://app.stratum.ai",
            metrics_api_key="ci-metrics-key",
        )
        assert s.is_production is True
        assert s.is_development is False


# ---------------------------------------------------------------------------
# 5. Insecure Database Password Detection
# ---------------------------------------------------------------------------


@pytest.mark.unit
class TestInsecureDatabasePasswords:
    """Tests that default/weak database passwords produce warnings."""

    @pytest.mark.parametrize(
        "weak_password",
        ["changeme", "password", "123456", "admin", "root"],
    )
    def test_weak_db_password_warns(self, weak_password: str) -> None:
        """Database URLs containing weak passwords produce warnings."""
        _, w = _make_settings(
            database_url=f"postgresql+asyncpg://user:{weak_password}@localhost:5432/db",
            database_url_sync=f"postgresql://user:{weak_password}@localhost:5432/db",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
        )
        warning_messages = " ".join(str(warning.message) for warning in w)
        assert (
            "insecure password" in warning_messages.lower()
            or "SECURITY WARNING" in warning_messages
        )


# ---------------------------------------------------------------------------
# 6. CORS Configuration
# ---------------------------------------------------------------------------


@pytest.mark.unit
class TestCORSConfiguration:
    """Tests for CORS origins parsing."""

    def test_cors_origins_list_splits_correctly(self) -> None:
        """Comma-separated CORS origins are split into a list.

        The cors_origins_list property always appends frontend_url
        (default http://localhost:5173) if not already present.
        """
        s, _ = _make_settings(
            cors_origins="https://app.stratum.ai,https://staging.stratum.ai",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
        )
        assert s.cors_origins_list == [
            "https://app.stratum.ai",
            "https://staging.stratum.ai",
            "http://localhost:5173",
        ]

    def test_cors_origins_handles_spaces(self) -> None:
        """CORS origins with spaces around commas are trimmed.

        The cors_origins_list property always appends frontend_url
        (default http://localhost:5173) if not already present.
        """
        s, _ = _make_settings(
            cors_origins="https://a.com , https://b.com",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
        )
        assert s.cors_origins_list == [
            "https://a.com",
            "https://b.com",
            "http://localhost:5173",
        ]


# ---------------------------------------------------------------------------
# 7. Production CORS Safety
# ---------------------------------------------------------------------------


@pytest.mark.unit
class TestProductionCORSSafety:
    """Tests that localhost and wildcard origins are rejected in production/staging."""

    def _prod_settings(self, **overrides):
        """Helper with production-safe defaults."""
        defaults = dict(
            app_env="production",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
            use_mock_ad_data="false",
            cors_origins="https://app.stratum.ai",
            frontend_url="https://app.stratum.ai",
            metrics_api_key="ci-metrics-key",
        )
        defaults.update(overrides)
        return _make_settings(**defaults)

    def test_localhost_in_cors_origins_rejected(self) -> None:
        with pytest.raises(ValueError, match="CORS_ORIGINS contains insecure origin"):
            self._prod_settings(cors_origins="http://localhost:3000")

    def test_127_0_0_1_in_cors_origins_rejected(self) -> None:
        with pytest.raises(ValueError, match="CORS_ORIGINS contains insecure origin"):
            self._prod_settings(cors_origins="http://127.0.0.1:3000")

    def test_wildcard_in_cors_origins_rejected(self) -> None:
        with pytest.raises(ValueError, match="CORS_ORIGINS contains insecure origin"):
            self._prod_settings(cors_origins="*")

    def test_localhost_in_frontend_url_rejected(self) -> None:
        with pytest.raises(ValueError, match="FRONTEND_URL"):
            self._prod_settings(frontend_url="http://localhost:5173")

    def test_safe_cors_origins_accepted(self) -> None:
        s, _ = self._prod_settings(cors_origins="https://a.com,https://b.com")
        assert "https://a.com" in s.cors_origins_list
        assert "https://b.com" in s.cors_origins_list

    def test_staging_also_rejects_localhost(self) -> None:
        with pytest.raises(ValueError, match="CORS_ORIGINS contains insecure origin"):
            self._prod_settings(app_env="staging", cors_origins="http://localhost:3000")

    def test_production_requires_metrics_api_key(self) -> None:
        with pytest.raises(ValueError, match="METRICS_API_KEY must be explicitly set"):
            self._prod_settings(metrics_api_key="")


@pytest.mark.unit
class TestProductionRejectsPlaceholderSecrets:
    """B-007: production/staging must not start with published template secrets.

    Anyone who has read .env.example knows those values, so a JWT key copied
    from it lets them forge tokens, and a copied PII key decrypts PII.
    """

    def _prod_settings(self, **overrides):
        defaults = dict(
            app_env="production",
            secret_key="x" * 32,
            jwt_secret_key="y" * 32,
            pii_encryption_key="z" * 32,
            use_mock_ad_data="false",
            cors_origins="https://app.stratum.ai",
            frontend_url="https://app.stratum.ai",
            metrics_api_key="ci-metrics-key",
        )
        defaults.update(overrides)
        return _make_settings(**defaults)

    @pytest.mark.parametrize("app_env", ["production", "staging"])
    @pytest.mark.parametrize(
        "field,value",
        [
            # Values shipped in the repository's env templates.
            ("secret_key", "your-super-secret-key-min-32-chars-long"),
            ("secret_key", "your-super-secret-key-change-in-production-min-32-chars"),
            ("jwt_secret_key", "your-jwt-secret-key-change-in-production"),
            ("pii_encryption_key", "your-32-byte-base64-encoded-encryption-key"),
            ("pii_encryption_key", "your-32-character-encryption-key"),
            ("jwt_secret_key", "CHANGE_ME_generate_a_long_random_value_here"),
            ("secret_key", "replace-me-with-a-long-random-production-value"),
            # Too short to be a real key, even without a marker.
            ("jwt_secret_key", "short-but-random-9f3k"),
            ("pii_encryption_key", "a" * 31),
        ],
    )
    def test_placeholder_or_short_key_is_rejected(
        self, app_env: str, field: str, value: str
    ) -> None:
        with pytest.raises(ValueError, match=field.upper()):
            self._prod_settings(app_env=app_env, **{field: value})

    def test_strong_keys_are_accepted(self) -> None:
        import secrets

        s, _ = self._prod_settings(
            secret_key=secrets.token_urlsafe(48),
            jwt_secret_key=secrets.token_urlsafe(48),
            pii_encryption_key=secrets.token_urlsafe(32),
        )
        assert s.is_production is True

    def test_development_still_only_warns(self) -> None:
        s, _ = _make_settings(
            app_env="development",
            jwt_secret_key="your-jwt-secret-key-change-in-production",
        )
        assert s.is_development is True
