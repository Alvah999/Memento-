"""Shared credential lockout for API login and Django admin."""

from __future__ import annotations

from datetime import timedelta

from django.utils import timezone

from .models import LoginAttempt

LOCKOUT_WINDOW = timedelta(minutes=15)
LOCKOUT_LIMIT = 5
LOCKOUT_MESSAGE = "5 удаа буруу оруулсан тул 15 минут хүлээнэ үү."


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def recent_failure_count(email: str) -> int:
    email = normalize_email(email)
    if not email:
        return 0
    since = timezone.now() - LOCKOUT_WINDOW
    return LoginAttempt.objects.filter(email=email, success=False, created_at__gte=since).count()


def is_locked(email: str) -> bool:
    return recent_failure_count(email) >= LOCKOUT_LIMIT


def record_attempt(email: str, *, success: bool) -> None:
    email = normalize_email(email)
    if not email:
        return
    LoginAttempt.objects.create(email=email, success=success)
