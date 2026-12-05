from django.core import mail
from django.test import TestCase, override_settings

from apps.accounts.models import AdminNotifyDedupe
from apps.accounts.notify import (
    SIGNUP_NOTIFY_DAILY_CAP,
    mail_delivery_enabled,
    notify_admin,
    notify_login_request,
    notify_signup_request,
)


class AdminNotifyTests(TestCase):
    @override_settings(DEBUG=False, EMAIL_BACKEND="django.core.mail.backends.dummy.EmailBackend")
    def test_prod_dummy_backend_skips_delivery(self):
        self.assertFalse(mail_delivery_enabled())
        self.assertFalse(notify_admin(subject="x", body="y"))

    @override_settings(DEBUG=False, EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend")
    def test_prod_console_backend_skips_delivery(self):
        self.assertFalse(mail_delivery_enabled())

    @override_settings(DEBUG=True, EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend")
    def test_debug_console_backend_allowed(self):
        self.assertTrue(mail_delivery_enabled())

    @override_settings(DEBUG=True, EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_login_request_daily_dedupe(self):
        self.assertTrue(notify_login_request(email="pending@example.com", reason="pending_registration"))
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(AdminNotifyDedupe.objects.count(), 1)
        self.assertFalse(notify_login_request(email="pending@example.com", reason="pending_registration"))
        self.assertEqual(len(mail.outbox), 1)

    @override_settings(DEBUG=True, EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_signup_request_daily_dedupe_and_cap(self):
        self.assertTrue(notify_signup_request(email="one@example.com", name="One", request_id="1"))
        self.assertEqual(len(mail.outbox), 1)
        self.assertFalse(notify_signup_request(email="one@example.com", name="One", request_id="1"))
        self.assertEqual(len(mail.outbox), 1)
        for i in range(SIGNUP_NOTIFY_DAILY_CAP - 1):
            self.assertTrue(notify_signup_request(email=f"u{i}@example.com", name="U", request_id=str(i)))
        self.assertEqual(len(mail.outbox), SIGNUP_NOTIFY_DAILY_CAP)
        self.assertFalse(notify_signup_request(email="overflow@example.com", name="X", request_id="x"))
        self.assertEqual(len(mail.outbox), SIGNUP_NOTIFY_DAILY_CAP)
