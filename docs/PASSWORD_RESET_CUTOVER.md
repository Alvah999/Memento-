# Auth password reset after Singapore → Seoul cutover

Django Argon2id hashes were **not** imported. Six Auth users were created in Seoul with temporary bcrypt passwords (stored only in local gitignored `backend/migration_artifacts/AUTH_TEMP_PASSWORDS.txt`).

## Accounts (emails only)

| Email | Role |
|-------|------|
| admin@memento.mn | super_admin |
| ceo@memento.mn | ceo |
| manager@memento.mn | manager |
| nomin@memento.mn | employee |
| baterdene@memento.mn | employee |
| client@memento.mn | client |

## Invitation procedure

1. Ensure Supabase Auth email (SMTP / Resend) is configured on Seoul **or** hand temporary passwords from the local artifact file out of band.
2. Prefer: each user opens the SPA login → password recovery → sets a new ≥12 character password.
3. Privileged roles (super_admin / ceo / manager) must enroll MFA before finance/approval actions (`require_privileged_mfa`).

Do not commit temporary passwords. Rotate immediately after first successful login.
