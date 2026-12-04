"""Keep Django admin same-origin — not usable from the SPA CORS/CSRF boundary."""

from __future__ import annotations

from urllib.parse import urlparse

from django.http import HttpResponseForbidden


def is_admin_path(path: str) -> bool:
    return path == "/admin" or path.startswith("/admin/")


def origin_matches_request_host(request, origin: str) -> bool:
    try:
        parsed = urlparse(origin)
    except ValueError:
        return False
    if not parsed.scheme or not parsed.hostname:
        return False
    host = (request.get_host() or "").split(":")[0].lower()
    return parsed.hostname.lower() == host


class AdminBoundaryMiddleware:
    """
    Reject cross-origin calls to /admin/ even when the Origin is an allowlisted SPA.

    Admin is operated in the browser on the API host itself. SPA JavaScript must
    not be able to drive ModelAdmin with a shared staff session cookie.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if is_admin_path(request.path):
            origin = request.headers.get("Origin", "")
            if origin and not origin_matches_request_host(request, origin):
                return HttpResponseForbidden("Admin is same-origin only.")
        return self.get_response(request)
