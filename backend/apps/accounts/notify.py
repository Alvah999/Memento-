"""Notify the Super Admin Gmail inbox about signup / gated login requests."""

from __future__ import annotations

import logging
import os
from datetime import date

from django.conf import settings
from django.core.mail import send_mail
from django.db import IntegrityError, transaction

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


SIGNUP_NOTIFY_DAILY_CAP = 30


def _claim_notify_slot(key: str) -> bool:
    """Persist daily dedupe in Postgres so Vercel instances share the cooldown."""
    from apps.accounts.models import AdminNotifyDedupe

    try:
        with transaction.atomic():
            AdminNotifyDedupe.objects.create(key=key)
        return True
    except IntegrityError:
        return False
    except Exception:
        logger.exception("admin notify dedupe claim failed")
        return False


def _signup_notify_under_daily_cap(*, today: str) -> bool:
    """Bound distinct-email signup floods (shared across instances via Postgres)."""
    from apps.accounts.models import AdminNotifyDedupe

    prefix = f"admin_notify:signup_request:"
    used = AdminNotifyDedupe.objects.filter(key__startswith=prefix, key__endswith=f":{today}").count()
    return used < SIGNUP_NOTIFY_DAILY_CAP


def notify_signup_request(*, email: str, name: str, request_id: str | None = None) -> bool:
    """Daily per-email dedupe + global daily cap so RegisterView cannot flood SMTP."""
    normalized = (email or "").strip().lower()
    if not normalized:
        return False
    today = date.today().isoformat()
    if not _signup_notify_under_daily_cap(today=today):
        return False
    key = f"admin_notify:signup_request:{normalized}:{today}"
    if not _claim_notify_slot(key):
        return False
    return notify_admin(
        subject=f"[MEMENTO] Signup request — {normalized}",
        body=(
            "A new signup request needs Super Admin review.\n\n"
            f"Name: {name or '—'}\n"
            f"Email: {normalized}\n"
            f"Request ID: {request_id or '—'}\n\n"
            "SPA admin: https://mementosadmin.vercel.app/admin\n"
            "Django admin: https://memento-os-api.vercel.app/admin/\n"
        ),
    )


def notify_login_request(*, email: str, reason: str) -> bool:
    """Daily-dedupe gated login alerts so one pending account cannot flood SMTP."""
    normalized = (email or "").strip().lower()
    if not normalized:
        return False
    key = f"admin_notify:login_request:{normalized}:{date.today().isoformat()}"
    if not _claim_notify_slot(key):
        return False
    sent = notify_admin(
        subject=f"[MEMENTO] Login request — {normalized}",
        body=(
            "A gated login attempt was recorded.\n\n"
            f"Email: {normalized}\n"
            f"Reason: {reason}\n\n"
            "SPA admin: https://mementosadmin.vercel.app/admin\n"
        ),
    )
    return sent
