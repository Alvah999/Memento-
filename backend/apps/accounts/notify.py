"""Notify the Super Admin Gmail inbox about signup / gated login requests."""

from __future__ import annotations

import logging
import os
from datetime import date

from django.conf import settings
from django.core.cache import cache
from django.core.mail import send_mail

logger = logging.getLogger(__name__)

DEFAULT_ADMIN_EMAIL = "aaminkhuslen@gmail.com"
_UNSAFE_SINKS = {
    "django.core.mail.backends.console.EmailBackend",
    "django.core.mail.backends.dummy.EmailBackend",
    "django.core.mail.backends.locmem.EmailBackend",
}


def admin_notify_email() -> str:
    return (os.environ.get("ADMIN_NOTIFY_EMAIL") or DEFAULT_ADMIN_EMAIL).strip().lower()


def mail_delivery_enabled() -> bool:
    """Skip notify when SMTP is unset so production logs never hold request PII."""
    backend = getattr(settings, "EMAIL_BACKEND", "")
    if backend in _UNSAFE_SINKS and not settings.DEBUG:
        return False
    if backend == "django.core.mail.backends.dummy.EmailBackend":
        return False
    return True


def notify_admin(*, subject: str, body: str) -> bool:
    """Best-effort email to the Super Admin. Never raises to callers."""
    if not mail_delivery_enabled():
        return False
    to = admin_notify_email()
    if not to:
        return False
    try:
        sent = send_mail(
            subject=subject,
            message=body,
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None) or f"MEMENTO OS <{to}>",
            recipient_list=[to],
            fail_silently=True,
        )
        return bool(sent)
    except Exception:
        logger.exception("admin notify failed")
        return False


def notify_signup_request(*, email: str, name: str, request_id: str | None = None) -> bool:
    return notify_admin(
        subject=f"[MEMENTO] Signup request — {email}",
        body=(
            "A new signup request needs Super Admin review.\n\n"
            f"Name: {name or '—'}\n"
            f"Email: {email}\n"
            f"Request ID: {request_id or '—'}\n\n"
            "SPA control: https://memento-os-omega.vercel.app/control\n"
            "Django admin: https://memento-os-api.vercel.app/admin/\n"
        ),
    )


def notify_login_request(*, email: str, reason: str) -> bool:
    """Daily-dedupe gated login alerts so one pending account cannot flood SMTP."""
    normalized = (email or "").strip().lower()
    if not normalized:
        return False
    key = f"admin_notify:login_request:{normalized}:{date.today().isoformat()}"
    if cache.get(key):
        return False
    sent = notify_admin(
        subject=f"[MEMENTO] Login request — {normalized}",
        body=(
            "A gated login attempt was recorded.\n\n"
            f"Email: {normalized}\n"
            f"Reason: {reason}\n\n"
            "SPA control: https://memento-os-omega.vercel.app/control\n"
        ),
    )
    if sent:
        cache.set(key, "1", timeout=60 * 60 * 24)
    return sent
