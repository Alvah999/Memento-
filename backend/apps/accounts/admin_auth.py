from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError

from .lockout import LOCKOUT_MESSAGE, is_locked, normalize_email, record_attempt


class LockedAdminAuthenticationForm(AdminAuthenticationForm):
    """Same 5-failures / 15-minute lockout as `/api/v1/auth/login/`."""

    def clean(self):
        username = self.cleaned_data.get("username")
        email = normalize_email(username or "")
        if email and is_locked(email):
            raise ValidationError(LOCKOUT_MESSAGE, code="locked")

        try:
            cleaned = super().clean()
        except ValidationError:
            if email:
                record_attempt(email, success=False)
            raise

        if email:
            record_attempt(email, success=True)
        return cleaned
