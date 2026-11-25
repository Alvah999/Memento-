"""Authorized SPA origins for CORS + CSRF (MEMENTO hosts only)."""

from __future__ import annotations

from urllib.parse import urlparse

from django.conf import settings

# Unrelated wallet dapp on the same Vercel account — never trust.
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


def is_allowed_spa_origin(origin: str) -> bool:
    """
    Allow only MEMENTO SPA hosts:
    - Exact entries in CSRF_TRUSTED_ORIGINS / defaults
    - Preview aliases: memento-os-*.vercel.app (git / team aliases)
    - Deployment hosts: memento-*-aaminkhuslen-gmailcoms-projects.vercel.app
    Never allow CORS_ALLOW_ALL or arbitrary *.vercel.app.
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

    trusted = {_normalize(o) for o in (getattr(settings, "CSRF_TRUSTED_ORIGINS", []) or [])}
    if origin in trusted:
        return True

    if settings.DEBUG and host in {"127.0.0.1", "localhost"}:
        return True

    # Production + preview aliases for this product only.
    if host.endswith(".vercel.app"):
        if host.startswith("memento-os-"):
            return True
        # Hash deployment hosts for the team project (e.g. memento-9spw4mfjd-aaminkhuslen-...)
        if host.startswith("memento-") and host.endswith("-aaminkhuslen-gmailcoms-projects.vercel.app"):
            return True
    return False


def ensure_csrf_trusted_origin(origin: str) -> None:
    """Append a verified SPA Origin so Django CSRF accepts Preview hosts (no wildcards)."""
    origin = _normalize(origin)
    if not origin or not is_allowed_spa_origin(origin):
        return
    current = list(getattr(settings, "CSRF_TRUSTED_ORIGINS", []) or [])
    if origin not in current:
        settings.CSRF_TRUSTED_ORIGINS = [*current, origin]
