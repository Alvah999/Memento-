"""Notify the Super Admin Gmail inbox about signup / gated login requests."""

from __future__ import annotations

import logging
import os

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger(__name__)

DEFAULT_ADMIN_EMAIL = "aaminkhuslen@gmail.com"


def admin_notify_email() -> str:
    return (os.environ.get("ADMIN_NOTIFY_EMAIL") or DEFAULT_ADMIN_EMAIL).strip().lower()


def notify_admin(*, subject: str, body: str) -> bool:
    """Best-effort email to the Super Admin. Never raises to callers."""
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


def notify_signup_request(*, email: str, name: str, request_id: str | None = None) -> None:
    notify_admin(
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


def notify_login_request(*, email: str, reason: str) -> None:
    notify_admin(
        subject=f"[MEMENTO] Login request — {email}",
        body=(
            "A gated login attempt was recorded.\n\n"
            f"Email: {email}\n"
            f"Reason: {reason}\n\n"
            "SPA control: https://memento-os-omega.vercel.app/control\n"
        ),
    )
