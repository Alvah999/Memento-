"""Authorized SPA origins for CORS + CSRF (MEMENTO team hosts only)."""

from __future__ import annotations

from urllib.parse import urlparse

from django.conf import settings

# Team-scoped Vercel DNS suffix for this account — never trust bare *.vercel.app.
TEAM_VERCEL_SUFFIX = "-aaminkhuslen-gmailcoms-projects.vercel.app"

# Unrelated wallet dapp — never trust (prod alias or team previews).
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
    Allow only MEMENTO SPA hosts owned by this Vercel team:
    - Exact entries in CSRF_TRUSTED_ORIGINS / defaults
    - Preview / git aliases under *-aaminkhuslen-gmailcoms-projects.vercel.app
      whose name starts with memento- (SPA) but not memento-os-api-
    Never allow CORS_ALLOW_ALL, arbitrary *.vercel.app, or foreign memento-os-*.vercel.app.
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

    # Team-scoped Preview / git aliases only (public memento-os-*.vercel.app is claimable).
    if host.endswith(TEAM_VERCEL_SUFFIX) and host.startswith("memento-"):
        # API project hosts are not SPA origins for credentialed browser CORS.
        if host.startswith("memento-os-api-"):
            return False
        return True
    return False
