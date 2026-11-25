"""Authorized SPA origins for CORS + CSRF — exact allowlist only."""

from __future__ import annotations

from urllib.parse import urlparse

from django.conf import settings

# Unrelated wallet dapp — never trust.
BLOCKED_ORIGINS = frozenset(
    {
        "https://memento-os.vercel.app",
    }
)

BLOCKED_HOSTS = frozenset(
    {
        "memento-os.vercel.app",
    }
)


def _normalize(origin: str) -> str:
    return (origin or "").strip().rstrip("/")


def _trusted_origins() -> set[str]:
    """Exact Origins from CSRF_TRUSTED_ORIGINS (+ optional CORS_ALLOWED_ORIGINS)."""
    trusted = {_normalize(o) for o in (getattr(settings, "CSRF_TRUSTED_ORIGINS", []) or [])}
    extra = getattr(settings, "CORS_ALLOWED_ORIGINS", None) or []
    trusted.update(_normalize(o) for o in extra)
    trusted.discard("")
    return trusted - {_normalize(o) for o in BLOCKED_ORIGINS}


def is_allowed_spa_origin(origin: str) -> bool:
    """
    Allow only exact MEMENTO SPA Origins configured in settings/env.

    No hostname pattern matching on *.vercel.app (Vercel labels are hyphen-
    concatenated and suffix checks are spoofable). Preview hosts must be
    listed explicitly via DJANGO_CSRF_TRUSTED_ORIGINS.
    """
    origin = _normalize(origin)
    if not origin or origin in BLOCKED_ORIGINS:
        return False
    try:
        parsed = urlparse(origin)
    except ValueError:
        return False
    if parsed.scheme != "https" and not (
        settings.DEBUG and parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost"}
    ):
        return False
    host = (parsed.hostname or "").lower()
    if not host or host in BLOCKED_HOSTS:
        return False

    if origin in _trusted_origins():
        return True

    if settings.DEBUG and host in {"127.0.0.1", "localhost"}:
        return True

    return False
