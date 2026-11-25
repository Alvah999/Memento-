"""CSRF middleware that trusts allowlisted MEMENTO Preview Origins dynamically."""

from __future__ import annotations

from urllib.parse import urlsplit

from django.middleware.csrf import REASON_BAD_REFERER, CsrfViewMiddleware, RejectRequest

from config.origins import is_allowed_spa_origin


class SpaCsrfViewMiddleware(CsrfViewMiddleware):
    """
    Django caches CSRF_TRUSTED_ORIGINS on the middleware instance. Mutating
    settings per Preview host therefore fails after the first unsafe request.
    Instead, accept Origins/Referers that pass is_allowed_spa_origin().
    """

    def _origin_verified(self, request):
        if super()._origin_verified(request):
            return True
        request_origin = request.META.get("HTTP_ORIGIN", "")
        return bool(request_origin and is_allowed_spa_origin(request_origin))

    def _check_referer(self, request):
        try:
            super()._check_referer(request)
        except RejectRequest as exc:
            referer = request.META.get("HTTP_REFERER")
            if not referer:
                raise
            try:
                parsed = urlsplit(referer)
            except ValueError as err:
                raise RejectRequest(REASON_BAD_REFERER % referer) from err
            origin = f"{parsed.scheme}://{parsed.netloc}"
            if is_allowed_spa_origin(origin):
                return
            raise exc
