"""Pure checks for SPA origin allowlisting (no DB)."""

from __future__ import annotations

from django.test import SimpleTestCase, override_settings


class SpaOriginTests(SimpleTestCase):
    @override_settings(
        DEBUG=False,
        CSRF_TRUSTED_ORIGINS=[
            "https://mementosadmin.vercel.app",
            "https://memento-os-api.vercel.app",
            "https://memento-os-git-cursor-me-f8b9a1-aaminkhuslen-gmailcoms-projects.vercel.app",
        ],
        CORS_ALLOWED_ORIGINS=[],
    )
    def test_exact_allowlist_only(self):
        from config.origins import is_allowed_spa_origin

        self.assertTrue(is_allowed_spa_origin("https://mementosadmin.vercel.app"))
        self.assertTrue(
            is_allowed_spa_origin(
                "https://memento-os-git-cursor-me-f8b9a1-aaminkhuslen-gmailcoms-projects.vercel.app"
            )
        )

        # Hash Preview hosts are denied unless explicitly listed.
        self.assertFalse(
            is_allowed_spa_origin("https://memento-9spw4mfjd-aaminkhuslen-gmailcoms-projects.vercel.app")
        )
        # Claimable / spoofable patterns
        self.assertFalse(is_allowed_spa_origin("https://memento-os.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("https://memento-os-attacker.vercel.app"))
        self.assertFalse(
            is_allowed_spa_origin(
                "https://memento-abc-foo-aaminkhuslen-gmailcoms-projects.vercel.app"
            )
        )
        self.assertFalse(is_allowed_spa_origin("https://evil.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("http://memento-os-omega.vercel.app"))

    @override_settings(
        DEBUG=False,
        CSRF_TRUSTED_ORIGINS=[
            "https://mementosadmin.vercel.app",
            "https://mementos-app.vercel.app",
        ],
        CORS_ALLOWED_ORIGINS=[],
    )
    def test_owner_approved_spa_hosts(self):
        from config.origins import is_allowed_spa_origin

        self.assertTrue(is_allowed_spa_origin("https://mementosadmin.vercel.app"))
        self.assertTrue(is_allowed_spa_origin("https://mementos-app.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("https://mementos.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("https://mementos-admin-app.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("https://memento-os-omega.vercel.app"))

    @override_settings(
        DEBUG=False,
        CSRF_TRUSTED_ORIGINS=["https://mementosadmin.vercel.app"],
        CORS_ALLOWED_ORIGINS=[
            "https://memento-hi9hdx6zo-aaminkhuslen-gmailcoms-projects.vercel.app",
        ],
    )
    def test_cors_allowed_origins_extra(self):
        from config.origins import is_allowed_spa_origin

        self.assertTrue(
            is_allowed_spa_origin(
                "https://memento-hi9hdx6zo-aaminkhuslen-gmailcoms-projects.vercel.app"
            )
        )
