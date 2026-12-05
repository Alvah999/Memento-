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
            # Count only failed authenticate (wrong password). Non-staff / inactive
            # users still bind get_user() after a correct password — do not lock API.
            if email and self.cleaned_data.get("password") and self.get_user() is None:
                record_attempt(email, success=False)
            raise

        # AdminAuthenticationForm skips authenticate when password is blank.
        user = self.get_user()
        if email and user is not None:
            record_attempt(email, success=True)
        return cleaned
