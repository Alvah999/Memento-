from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.domain.access import me_payload
from apps.domain.models import EmployeeProfile, Membership, Organization, RegistrationRequest
from config.authentication import SpaSessionAuthentication

from .lockout import LOCKOUT_MESSAGE, is_locked, normalize_email, record_attempt
from .models import User
from .notify import notify_login_request, notify_signup_request


def ensure_csrf(request):
    """Login and register are anonymous, so DRF skips its session CSRF check."""
    SpaSessionAuthentication().enforce_csrf(request)


def error(status, code, message, details=None):
    return Response(
        {"error": {"code": code, "message": message, "details": details or {}}},
        status=status,
    )


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        # Return the token in the body so cross-origin SPAs (VITE_API_BASE) can
        # send X-CSRFToken when the cookie is not readable on the SPA origin.
        return Response({"ok": True, "csrfToken": get_token(request)})


class RegisterView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        ensure_csrf(request)
        data = request.data
        email = (data.get("email") or "").strip().lower()
        password = data.get("password") or ""
        confirm = data.get("password_confirm") or ""
        first = (data.get("first_name") or "").strip()
        last = (data.get("last_name") or "").strip()
        if not email or not first or not last:
            return error(400, "validation", "Нэр, овог, имэйл заавал.")
        if password != confirm:
            return error(400, "validation", "Нууц үг таарахгүй байна.")
        if User.objects.filter(email=email).exists():
            return error(409, "duplicate_email", "Энэ имэйл бүртгэлтэй байна.")
        try:
            validate_password(password)
        except ValidationError as exc:
            return error(400, "validation", " ".join(exc.messages))
        org = Organization.objects.order_by("created_at").first()
        if org is None:
            return error(409, "no_organization", "Байгууллага үүсээгүй байна.")
        user = User(email=email, first_name=first, last_name=last, phone=(data.get("phone") or "").strip())
        user.email_verified = True
        user.set_password(password)
        user.save()
        request_row = RegistrationRequest.objects.create(user=user, organization=org, status="pending")
        emailed = notify_signup_request(
            email=email,
            name=user.full_name,
            request_id=str(request_row.id),
        )
        message = (
            "Хүсэлт илгээгдлээ. Super Admin имэйл рүү мэдэгдэл илгээгдлээ. Зөвшөөрсний дараа нэвтэрнэ."
            if emailed
            else "Хүсэлт илгээгдлээ. Super Admin зөвшөөрсний дараа нэвтэрнэ."
        )
        return Response(
            {
                "status": "pending",
                "message": message,
            },
            status=201,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        ensure_csrf(request)
        email = normalize_email(request.data.get("email") or "")
        password = request.data.get("password") or ""
        if is_locked(email):
            return error(429, "locked", LOCKOUT_MESSAGE)
        user = authenticate(request, email=email, password=password)
        if user is None:
            record_attempt(email, success=False)
            return error(401, "invalid_credentials", "Имэйл эсвэл нууц үг буруу.")
        membership = Membership.objects.filter(user=user).select_related("organization").first()
        request_row = RegistrationRequest.objects.filter(user=user).order_by("-created_at").first()
        if membership is None or membership.status != "active":
            record_attempt(email, success=False)
            if request_row and request_row.status == "pending":
                notify_login_request(email=email, reason="pending_registration")
                return error(403, "pending", "Бүртгэл Super Admin-ийн зөвшөөрөл хүлээж байна.")
            if request_row and request_row.status == "rejected":
                notify_login_request(email=email, reason="rejected_registration")
                return error(403, "rejected", request_row.reason or "Бүртгэлийг татгалзсан.")
            if membership and membership.status == "suspended":
                notify_login_request(email=email, reason="suspended")
                return error(403, "suspended", "Бүртгэл түдгэлзсэн.")
            notify_login_request(email=email, reason="inactive")
            return error(403, "inactive", "Идэвхтэй бүртгэл алга.")
        login(request, user)
        record_attempt(email, success=True)
        return Response(me_payload(user, membership))


class LogoutView(APIView):
    def post(self, request):
        logout(request)
        return Response({"ok": True})


class MeView(APIView):
    def get(self, request):
        membership = (
            Membership.objects.filter(user=request.user, status="active").select_related("organization").first()
        )
        if membership is None:
            return error(403, "inactive", "Идэвхтэй бүртгэл алга.")
        return Response(me_payload(request.user, membership))


class PasswordChangeView(APIView):
    def post(self, request):
        current = request.data.get("current_password") or ""
        password = request.data.get("password") or ""
        confirm = request.data.get("password_confirm") or ""
        if not request.user.check_password(current):
            return error(400, "validation", "Одоогийн нууц үг буруу.")
        if password != confirm:
            return error(400, "validation", "Нууц үг таарахгүй байна.")
        try:
            validate_password(password, request.user)
        except ValidationError as exc:
            return error(400, "validation", " ".join(exc.messages))
        request.user.set_password(password)
        request.user.save()
        login(request, request.user)
        return Response({"ok": True})
