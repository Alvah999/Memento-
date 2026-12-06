from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings


@override_settings(
    ALLOWED_HOSTS=["testserver", "localhost", "127.0.0.1", "memento-os-api.vercel.app"],
    CSRF_TRUSTED_ORIGINS=["https://mementosadmin.vercel.app"],
    DEBUG=False,
    ALLOW_DJANGO_ADMIN=True,
)
class AdminBoundaryTests(TestCase):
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
        assert self.client.login(username="admin@memento.mn", password="CorrectAdminPass12")

    def test_spa_origin_cannot_read_admin(self):
        response = self.client.get(
            "/admin/",
            HTTP_ORIGIN="https://mementosadmin.vercel.app",
            HTTP_HOST="memento-os-api.vercel.app",
        )
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("Access-Control-Allow-Origin", response)

    def test_spa_preflight_admin_is_forbidden(self):
        response = self.client.options(
            "/admin/domain/brand/",
            HTTP_ORIGIN="https://mementosadmin.vercel.app",
            HTTP_HOST="memento-os-api.vercel.app",
        )
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("Access-Control-Allow-Origin", response)

    def test_same_origin_admin_still_works(self):
        response = self.client.get(
            "/admin/",
            HTTP_HOST="memento-os-api.vercel.app",
        )
        self.assertEqual(response.status_code, 200)

    def test_api_cors_still_allows_spa(self):
        response = self.client.get(
            "/api/v1/auth/csrf/",
            HTTP_ORIGIN="https://mementosadmin.vercel.app",
            HTTP_HOST="memento-os-api.vercel.app",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Access-Control-Allow-Origin"], "https://mementosadmin.vercel.app")


@override_settings(
    ALLOWED_HOSTS=["testserver", "localhost", "127.0.0.1", "memento-os-api.vercel.app"],
    DEBUG=False,
    ALLOW_DJANGO_ADMIN=False,
)
class AdminDisabledTests(TestCase):
    def test_admin_disabled_returns_404(self):
        client = Client()
        response = client.get("/admin/", HTTP_HOST="memento-os-api.vercel.app")
        self.assertEqual(response.status_code, 404)
