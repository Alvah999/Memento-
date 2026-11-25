"""Pure checks for SPA origin allowlisting (no DB)."""

from __future__ import annotations

from django.test import SimpleTestCase, override_settings


class SpaOriginTests(SimpleTestCase):
    @override_settings(
        DEBUG=False,
        CSRF_TRUSTED_ORIGINS=[
            "https://memento-os-omega.vercel.app",
            "https://memento-os-api.vercel.app",
        ],
    )
    def test_preview_and_blocklist(self):
        from config.origins import is_allowed_spa_origin

        self.assertTrue(
            is_allowed_spa_origin("https://memento-9spw4mfjd-aaminkhuslen-gmailcoms-projects.vercel.app")
        )
        self.assertTrue(
            is_allowed_spa_origin(
                "https://memento-os-git-cursor-me-711407-aaminkhuslen-gmailcoms-projects.vercel.app"
            )
        )
        self.assertTrue(is_allowed_spa_origin("https://memento-os-omega.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("https://memento-os.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("https://evil.vercel.app"))
        self.assertFalse(is_allowed_spa_origin("http://memento-os-omega.vercel.app"))
