import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    """Load KEY=VALUE pairs from a local .env without overriding real env vars."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if not key or key in os.environ:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
            value = value[1:-1]
        os.environ[key] = value


_load_dotenv(BASE_DIR / ".env")

DEBUG = os.environ.get("DJANGO_DEBUG", "1") == "1"
# ModelAdmin is password-only (no AAL2). Opt-in only — never default on from DEBUG.
ALLOW_DJANGO_ADMIN = os.environ.get("ALLOW_DJANGO_ADMIN", "0") == "1"
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("Set DJANGO_SECRET_KEY when DJANGO_DEBUG is off.")
    SECRET_KEY = "dev-only-memento-os-change-me"
raw_hosts = os.environ.get("DJANGO_ALLOWED_HOSTS", "")
if raw_hosts:
    ALLOWED_HOSTS = [host.strip() for host in raw_hosts.split(",") if host.strip()]
elif DEBUG:
    ALLOWED_HOSTS = ["127.0.0.1", "localhost"]
else:
    raise ImproperlyConfigured("Set DJANGO_ALLOWED_HOSTS when DJANGO_DEBUG is off.")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "apps.accounts",
    "apps.domain",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    # CORS before CommonMiddleware so preflight never hits APPEND_SLASH without ACAO.
    "config.cors.SimpleCorsMiddleware",
    # Block cross-origin /admin/ before session/CSRF (SPA must not drive ModelAdmin).
    "config.admin_boundary.AdminBoundaryMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "config.csrf.SpaCsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
AUTH_USER_MODEL = "accounts.User"

# Prefer Supabase/Postgres via SUPABASE_DB_URL (or DATABASE_URL). Fall back to SQLite for local demos.
_db_url = os.environ.get("SUPABASE_DB_URL") or os.environ.get("DATABASE_URL") or ""
if _db_url.startswith("postgres://"):
    _db_url = "postgresql://" + _db_url[len("postgres://") :]
if _db_url.startswith("postgresql://"):
    # django.db.backends.postgresql + psycopg3
    import urllib.parse as _urlparse

    _parsed = _urlparse.urlparse(_db_url)
    _qs = dict(_urlparse.parse_qsl(_parsed.query))
    _port = str(_parsed.port or 5432)
    # Transaction pooler (:6543) reassigns backends between queries — no sticky connections / prepared stmts.
    _transaction_pooler = _port == "6543"
    _options = {"sslmode": _qs.get("sslmode", "require")}
    if _transaction_pooler:
        _options["prepare_threshold"] = None
    _default_max_age = "0" if _transaction_pooler else "60"
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": (_parsed.path or "/postgres").lstrip("/") or "postgres",
            "USER": _urlparse.unquote(_parsed.username or "postgres"),
            "PASSWORD": _urlparse.unquote(_parsed.password or ""),
            "HOST": _parsed.hostname or "",
            "PORT": _port,
            "OPTIONS": _options,
            "CONN_MAX_AGE": int(os.environ.get("DJANGO_DB_CONN_MAX_AGE", _default_max_age)),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

# Supabase project metadata (optional; used by ops/docs and future clients)
SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "")

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]

LANGUAGE_CODE = "mn"
TIME_ZONE = "Asia/Ulaanbaatar"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": (
            "whitenoise.storage.CompressedManifestStaticFilesStorage"
            if not DEBUG
            else "django.contrib.staticfiles.storage.StaticFilesStorage"
        ),
    },
}
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
BACKUP_ROOT = BASE_DIR / "backups"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": [
            "django.template.context_processors.request",
            "django.contrib.auth.context_processors.auth",
            "django.contrib.messages.context_processors.messages",
        ]},
    }
]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        # Uses SpaCsrfViewMiddleware so Preview Origins pass DRF CSRF checks.
        "config.authentication.SpaSessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "UNAUTHENTICATED_USER": "django.contrib.auth.models.AnonymousUser",
    # ReportView uses ?format=xlsx|pdf for file export. Keep DRF's content-negotiation
    # override off so unknown suffixes do not 404 before role checks run.
    "URL_FORMAT_OVERRIDE": None,
}

# Production CSRF origins: permanent official SPA hosts + API. Localhost is DEBUG-only.
# Do NOT trust https://memento-os.vercel.app — that project is an unrelated wallet dapp.
# Owner-approved permanent pair (2026-12-06): mementosadmin + mementos-app.
# Unowned mementos.vercel.app is never an auth/CORS target (blocklisted below).
_csrf_defaults = [
    "https://mementosadmin.vercel.app",
    "https://mementos-app.vercel.app",
    "https://memento-os-api.vercel.app",
    "https://mementos-admin-aaminkhuslen-gmailcoms-projects.vercel.app",
    "https://memento-os-api-aaminkhuslen-gmailcoms-projects.vercel.app",
]
_csrf_blocklist = {
    "https://memento-os.vercel.app",
    "https://memento-os-omega.vercel.app",
    "https://mementos-admin-app.vercel.app",
    "https://mementos.vercel.app",
}
if DEBUG:
    _csrf_defaults = ["http://127.0.0.1:5173", "http://localhost:5173", *_csrf_defaults]
_csrf_extra = [o.strip() for o in os.environ.get("DJANGO_CSRF_TRUSTED_ORIGINS", "").split(",") if o.strip()]
# Do NOT auto-trust VERCEL_URL — that is this API host, not the SPA, and Preview
# SPA Origins must be listed explicitly (exact allowlist; no *.vercel.app patterns).
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys(_csrf_defaults + _csrf_extra))
CSRF_TRUSTED_ORIGINS = [o for o in CSRF_TRUSTED_ORIGINS if o.rstrip("/") not in _csrf_blocklist]
if not DEBUG:
    # Never trust loopback origins in production, even if present in env.
    CSRF_TRUSTED_ORIGINS = [
        o
        for o in CSRF_TRUSTED_ORIGINS
        if not o.startswith(("http://127.0.0.1", "http://localhost", "https://127.0.0.1", "https://localhost"))
    ]
# Optional exact CORS extras (comma-separated). Prefer DJANGO_CSRF_TRUSTED_ORIGINS.
_cors_extra = [o.strip() for o in os.environ.get("DJANGO_CORS_ALLOWED_ORIGINS", "").split(",") if o.strip()]
CORS_ALLOWED_ORIGINS = [o for o in _cors_extra if o.rstrip("/") not in _csrf_blocklist]
# Cross-site SPA (mementos-admin-app) → API (memento-os-api) needs SameSite=None on HTTPS.
# Opt-in via env (set DJANGO_CROSS_SITE_COOKIES=1 on the dual-host Vercel API).
_cross_site = os.environ.get("DJANGO_CROSS_SITE_COOKIES", "0") == "1"
CSRF_COOKIE_SAMESITE = "None" if _cross_site else "Lax"
SESSION_COOKIE_SAMESITE = "None" if _cross_site else "Lax"
CSRF_COOKIE_HTTPONLY = False
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_DOMAIN = os.environ.get("DJANGO_COOKIE_DOMAIN") or None
SESSION_COOKIE_DOMAIN = os.environ.get("DJANGO_COOKIE_DOMAIN") or None
if not DEBUG or _cross_site:
    CSRF_COOKIE_SECURE = True
    SESSION_COOKIE_SECURE = True



FILE_UPLOAD_MAX_MEMORY_SIZE = 50 * 1024 * 1024
DATA_UPLOAD_MAX_MEMORY_SIZE = 50 * 1024 * 1024

# Idle sessions expire after 14 days. Each authenticated request refreshes that window.
# Logout flushes the session immediately.
SESSION_COOKIE_AGE = 60 * 60 * 24 * 14
SESSION_SAVE_EVERY_REQUEST = True

# Admin inbox for signup / gated login alerts (default: Amka Gmail).
ADMIN_NOTIFY_EMAIL = os.environ.get("ADMIN_NOTIFY_EMAIL", "aaminkhuslen@gmail.com").strip().lower()
DEFAULT_FROM_EMAIL = os.environ.get("DJANGO_DEFAULT_FROM_EMAIL", f"MEMENTO OS <{ADMIN_NOTIFY_EMAIL}>")
EMAIL_HOST = os.environ.get("EMAIL_HOST", "")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "587") or "587")
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.environ.get("EMAIL_USE_TLS", "1") == "1"
if EMAIL_HOST and EMAIL_HOST_USER and EMAIL_HOST_PASSWORD:
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
elif os.environ.get("EMAIL_BACKEND"):
    EMAIL_BACKEND = os.environ["EMAIL_BACKEND"]
elif DEBUG:
    # Local-only sink. Never default to console in production (Vercel logs are shared).
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
else:
    EMAIL_BACKEND = "django.core.mail.backends.dummy.EmailBackend"
