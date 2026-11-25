"""CORS for the Vite SPA — credentialed, allowlisted MEMENTO origins only."""

from __future__ import annotations

from django.http import HttpResponse

from config.origins import ensure_csrf_trusted_origin, is_allowed_spa_origin


class SimpleCorsMiddleware:
    """
    Must run before CommonMiddleware so OPTIONS preflight never falls through
    to APPEND_SLASH redirects without ACAO headers.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        origin = request.headers.get("Origin", "")
        if origin and is_allowed_spa_origin(origin):
            ensure_csrf_trusted_origin(origin)

        if request.method == "OPTIONS" and origin:
            response = HttpResponse(status=204)
        else:
            response = self.get_response(request)

        if origin and is_allowed_spa_origin(origin):
            response["Access-Control-Allow-Origin"] = origin
            response["Access-Control-Allow-Credentials"] = "true"
            response["Access-Control-Allow-Headers"] = "Content-Type, X-CSRFToken, Accept"
            response["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
            response["Access-Control-Expose-Headers"] = "Content-Disposition"
            response["Access-Control-Max-Age"] = "600"
            response["Vary"] = "Origin"
        return response
