from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings

from apps.accounts.lockout import LOCKOUT_LIMIT, LOCKOUT_MESSAGE
from apps.accounts.models import LoginAttempt


@override_settings(
    ALLOWED_HOSTS=["testserver", "localhost", "127.0.0.1"],
    ALLOW_DJANGO_ADMIN=True,
)
class AdminLoginLockoutTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(
            username="admin@memento.mn",
            email="admin@memento.mn",
            password="CorrectAdminPass12",
            is_staff=True,
            is_superuser=True,
        )
        self.client = Client()

    def _post_login(self, password: str):
        return self.client.post(
            "/admin/login/",
            {"username": "admin@memento.mn", "password": password, "next": "/admin/"},
        )

    def test_admin_lockout_after_five_failures(self):
        for _ in range(LOCKOUT_LIMIT):
            response = self._post_login("wrong-password")
            self.assertEqual(response.status_code, 200)
            self.assertContains(response, 'class="errornote"')

        self.assertEqual(
            LoginAttempt.objects.filter(email="admin@memento.mn", success=False).count(),
            LOCKOUT_LIMIT,
        )

        locked = self._post_login("wrong-password")
        self.assertEqual(locked.status_code, 200)
        self.assertContains(locked, LOCKOUT_MESSAGE)
        # Locked attempts do not record extra failures.
        self.assertEqual(
            LoginAttempt.objects.filter(email="admin@memento.mn", success=False).count(),
            LOCKOUT_LIMIT,
        )

        # Even the correct password is blocked while locked.
        still_locked = self._post_login("CorrectAdminPass12")
        self.assertEqual(still_locked.status_code, 200)
        self.assertContains(still_locked, LOCKOUT_MESSAGE)
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_blank_password_does_not_record_success(self):
        response = self.client.post(
            "/admin/login/",
            {"username": "admin@memento.mn", "password": "", "next": "/admin/"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(LoginAttempt.objects.count(), 0)

    def test_non_staff_correct_password_does_not_lock_api(self):
        User = get_user_model()
        User.objects.create_user(
            username="member@memento.mn",
            email="member@memento.mn",
            password="MemberPass12Aa",
            is_staff=False,
        )
        for _ in range(LOCKOUT_LIMIT):
            response = self.client.post(
                "/admin/login/",
                {"username": "member@memento.mn", "password": "MemberPass12Aa", "next": "/admin/"},
            )
            self.assertEqual(response.status_code, 200)
        self.assertEqual(
            LoginAttempt.objects.filter(email="member@memento.mn", success=False).count(),
            0,
        )
