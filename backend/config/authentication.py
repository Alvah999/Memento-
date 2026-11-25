"""DRF session auth that uses SpaCsrfViewMiddleware for Preview Origins."""

from __future__ import annotations

from rest_framework import exceptions
from rest_framework.authentication import SessionAuthentication

from config.csrf import SpaCsrfViewMiddleware


class SpaCSRFCheck(SpaCsrfViewMiddleware):
    """Match DRF CSRFCheck: return the failure reason instead of an HttpResponse."""

    def _reject(self, request, reason):
        return reason


class SpaSessionAuthentication(SessionAuthentication):
    """
    DRF instantiates django.middleware.csrf.CsrfViewMiddleware directly, so
    MIDDLEWARE SpaCsrfViewMiddleware alone is not enough for authenticated
    POSTs (logout, etc.). Route CSRF Origin checks through our allowlist.
    """

    def enforce_csrf(self, request):
        def dummy_get_response(request):  # pragma: no cover
            return None

        check = SpaCSRFCheck(dummy_get_response)
        check.process_request(request)
        reason = check.process_view(request, None, (), {})
        if reason:
            raise exceptions.PermissionDenied("CSRF Failed: %s" % reason)
