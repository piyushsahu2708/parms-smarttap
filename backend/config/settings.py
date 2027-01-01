from datetime import timedelta
import os
from pathlib import Path
import re
import secrets
import sys

import dj_database_url
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / '.env')


def _split_env_list(name: str, default: str) -> list[str]:
    return [
        item.strip().rstrip('/')
        for item in os.environ.get(name, default).split(',')
        if item.strip()
    ]


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ('1', 'true', 'yes', 'on')


DEBUG = _env_bool('DEBUG', False)

_INSECURE_SECRET_KEYS = {
    '',
    'django-insecure-change-me-in-production-parms-smarttap',
    'change-me',
    'changeme',
    'secret',
}
_raw_secret_key = (
    os.environ.get('SECRET_KEY')
    or os.environ.get('DJANGO_SECRET_KEY')
    or ''
).strip()
_RUNNING_TESTS = len(sys.argv) > 1 and sys.argv[1] == 'test'

if _raw_secret_key in _INSECURE_SECRET_KEYS or _raw_secret_key.startswith('django-insecure-'):
    if DEBUG or _RUNNING_TESTS:
        SECRET_KEY = secrets.token_urlsafe(50)
    else:
        raise ImproperlyConfigured(
            'SECRET_KEY must be set to a strong, unique value when DEBUG is False.'
        )
else:
    SECRET_KEY = _raw_secret_key

ALLOWED_HOSTS = _split_env_list(
    'ALLOWED_HOSTS',
    '127.0.0.1,localhost,.onrender.com,smarttap.parmsgroup.in,parms-smarttap.onrender.com',
)

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # Third-party
    'rest_framework',
    'rest_framework_simplejwt',
    'corsheaders',
    # Local app
    'core',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'core.middleware.RequestContextLoggingMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'core.middleware.BrotliOrGZipMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'core.middleware.SecurityHeadersMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'

# Priority: Neon/Render DATABASE_URL (with optional DIRECT_DATABASE_URL for migrations)
# -> manual DB_* env vars -> local SQLite fallback
import sys as _sys


def _is_pooled_pg_host(host: str, raw_url: str = '') -> bool:
    if _env_bool('DB_USE_POOLER', False):
        return True
    combined = f'{host or ""} {raw_url or ""}'.lower()
    return '-pooler' in combined or 'pgbouncer' in combined or 'pooler.' in combined


def _configure_pg_options(cfg: dict, raw_url: str = '') -> dict:
    if not (cfg.get('ENGINE') or '').endswith('postgresql'):
        return cfg
    opts = dict(cfg.get('OPTIONS') or {})
    opts.setdefault('connect_timeout', int(os.environ.get('DB_CONNECT_TIMEOUT', '5')))
    if _env_bool('DB_SSL_REQUIRE', True):
        opts.setdefault('sslmode', 'require')

    # Never send `statement_timeout` in PostgreSQL startup `options`
    # (rejected by Neon PgBouncer poolers and causes migrate failures).
    existing_opt = str(opts.get('options') or '').strip()
    if existing_opt:
        cleaned_opt = re.sub(r'-c\s*statement_timeout=\S+', '', existing_opt, flags=re.IGNORECASE)
        cleaned_opt = re.sub(r'\bstatement_timeout=\S+', '', cleaned_opt, flags=re.IGNORECASE)
        cleaned_opt = re.sub(r'\s+', ' ', cleaned_opt).strip()
        if cleaned_opt:
            opts['options'] = cleaned_opt
        else:
            opts.pop('options', None)

    if _is_pooled_pg_host(cfg.get('HOST', ''), raw_url):
        cfg['DISABLE_SERVER_SIDE_CURSORS'] = True

    cfg['OPTIONS'] = opts
    return cfg


_RUNNING_MIGRATION = any(
    cmd in _sys.argv for cmd in ('migrate', 'makemigrations', 'sqlmigrate', 'showmigrations')
)
DIRECT_DATABASE_URL = os.environ.get('DIRECT_DATABASE_URL', '').strip()
DATABASE_URL = os.environ.get('DATABASE_URL', '').strip()
_ACTIVE_DB_URL = DIRECT_DATABASE_URL if (_RUNNING_MIGRATION and DIRECT_DATABASE_URL) else DATABASE_URL

if _ACTIVE_DB_URL:
    _pg_cfg = dj_database_url.parse(
        _ACTIVE_DB_URL,
        conn_max_age=0 if (_RUNNING_MIGRATION and DIRECT_DATABASE_URL) else 300,
        ssl_require=_env_bool('DB_SSL_REQUIRE', True),
    )
    DATABASES = {'default': _configure_pg_options(_pg_cfg, _ACTIVE_DB_URL)}
elif os.environ.get('DB_NAME'):
    _manual_cfg = {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': os.environ.get('DB_NAME'),
        'USER': os.environ.get('DB_USER'),
        'PASSWORD': os.environ.get('DB_PASSWORD'),
        'HOST': os.environ.get('DB_HOST', 'localhost'),
        'PORT': os.environ.get('DB_PORT', '5432'),
        'OPTIONS': {},
    }
    DATABASES = {'default': _configure_pg_options(_manual_cfg)}
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
            'OPTIONS': {'timeout': 10},
        }
    }

PASSWORD_HASHERS = [
    'core.hashers.ParmsArgon2idPasswordHasher',
    'django.contrib.auth.hashers.PBKDF2PasswordHasher',
    'django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher',
    'django.contrib.auth.hashers.Argon2PasswordHasher',
    'django.contrib.auth.hashers.BCryptSHA256PasswordHasher',
    'django.contrib.auth.hashers.ScryptPasswordHasher',
]

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'Asia/Kolkata'
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
USE_S3_STORAGE = _env_bool('USE_S3_STORAGE', False)
if USE_S3_STORAGE:
    STORAGES = {
        'default': {
            'BACKEND': 'storages.backends.s3.S3Boto3Storage',
            'OPTIONS': {
                'bucket_name': os.environ.get('AWS_STORAGE_BUCKET_NAME', '').strip(),
                'region_name': os.environ.get('AWS_S3_REGION_NAME', 'ap-south-1').strip(),
                'default_acl': 'private',
                'querystring_auth': True,
                'object_parameters': {'ServerSideEncryption': 'AES256'},
            },
        },
        'staticfiles': {
            'BACKEND': 'whitenoise.storage.CompressedManifestStaticFilesStorage',
        },
    }
else:
    STORAGES = {
        'default': {
            'BACKEND': 'django.core.files.storage.FileSystemStorage',
        },
        'staticfiles': {
            'BACKEND': 'whitenoise.storage.CompressedManifestStaticFilesStorage',
        },
    }

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# CORS & CSRF
_DEFAULT_DEV_ORIGINS = (
    'http://localhost:5173,http://127.0.0.1:5173,'
    'https://parms-smarttap.vercel.app,https://smarttap.parmsgroup.in,https://smarttap.parmax.in'
)
_DEFAULT_PROD_ORIGINS = (
    'https://parms-smarttap.vercel.app,https://smarttap.parmsgroup.in,https://smarttap.parmax.in'
)
_DEFAULT_ORIGINS = _DEFAULT_DEV_ORIGINS if DEBUG else _DEFAULT_PROD_ORIGINS

CORS_ALLOW_ALL_ORIGINS = _env_bool('CORS_ALLOW_ALL_ORIGINS', False) if DEBUG else False
CORS_ALLOWED_ORIGINS = _split_env_list('CORS_ALLOWED_ORIGINS', _DEFAULT_ORIGINS)
CORS_ALLOW_CREDENTIALS = True

CSRF_TRUSTED_ORIGINS = _split_env_list('CSRF_TRUSTED_ORIGINS', _DEFAULT_ORIGINS)

# Production HTTPS & security headers behind reverse proxy
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
SECURE_REFERRER_POLICY = 'strict-origin-when-cross-origin'
SECURE_CROSS_ORIGIN_OPENER_POLICY = 'same-origin'
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_HTTPONLY = False
CSRF_COOKIE_SAMESITE = 'Lax'
if not DEBUG:
    SECURE_SSL_REDIRECT = _env_bool('SECURE_SSL_REDIRECT', True)
    SECURE_HSTS_SECONDS = int(os.environ.get('SECURE_HSTS_SECONDS', '31536000'))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = _env_bool('SECURE_HSTS_PRELOAD', False)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True

# Cache: Redis when REDIS_URL is configured, local memory fallback for dev/tests
REDIS_URL = os.environ.get('REDIS_URL', '').strip()
if REDIS_URL:
    SESSION_ENGINE = 'django.contrib.sessions.backends.cached_db'
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.redis.RedisCache',
            'LOCATION': REDIS_URL,
            'TIMEOUT': 300,
        }
    }
else:
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
            'LOCATION': 'parms-smarttap-local',
            'TIMEOUT': 300,
        }
    }

# Uniform outbound HTTP timeout & P95 latency alert threshold
EXTERNAL_HTTP_TIMEOUT = int(os.environ.get('EXTERNAL_HTTP_TIMEOUT', '10'))
API_P95_ALERT_MS = int(os.environ.get('API_P95_ALERT_MS', '800'))

# Structured JSON logging with request-ID propagation & secret redaction
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'json': {
            '()': 'core.logging_utils.StructuredJsonFormatter',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'json',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': os.environ.get('LOG_LEVEL', 'INFO'),
    },
    'loggers': {
        'django': {
            'handlers': ['console'],
            'level': os.environ.get('DJANGO_LOG_LEVEL', 'WARNING'),
            'propagate': False,
        },
        'core': {
            'handlers': ['console'],
            'level': os.environ.get('LOG_LEVEL', 'INFO'),
            'propagate': False,
        },
        'security': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}

# Django REST Framework + SimpleJWT
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    'DEFAULT_PAGINATION_CLASS': 'core.pagination.BoundedPageNumberPagination',
    'PAGE_SIZE': 50,
}

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(hours=int(os.environ.get('JWT_ACCESS_HOURS', '12'))),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=int(os.environ.get('JWT_REFRESH_DAYS', '30'))),
    'ALGORITHM': 'HS256',
    'SIGNING_KEY': SECRET_KEY,
    'UPDATE_LAST_LOGIN': True,
}

# Email / Forgot Password
EMAIL_HOST = os.environ.get('EMAIL_HOST', 'smtp.gmail.com').strip()
EMAIL_PORT = int(os.environ.get('EMAIL_PORT') or '587')
EMAIL_USE_TLS = _env_bool('EMAIL_USE_TLS', True)
EMAIL_USE_SSL = _env_bool('EMAIL_USE_SSL', False)
EMAIL_HOST_USER = os.environ.get('EMAIL_HOST_USER', '').strip()
EMAIL_HOST_PASSWORD = os.environ.get('EMAIL_HOST_PASSWORD', '').strip()
EMAIL_TIMEOUT = int(os.environ.get('EMAIL_TIMEOUT') or '6')
DEFAULT_FROM_EMAIL = os.environ.get(
    'DEFAULT_FROM_EMAIL',
    EMAIL_HOST_USER or 'Parms SmartTap <noreply@parmsgroup.in>',
).strip()

EMAIL_BACKEND = os.environ.get(
    'EMAIL_BACKEND',
    'django.core.mail.backends.smtp.EmailBackend'
    if EMAIL_HOST_USER and EMAIL_HOST_PASSWORD
    else 'django.core.mail.backends.console.EmailBackend',
)

GMAIL_WEBHOOK_URL = os.environ.get('GMAIL_WEBHOOK_URL', '').strip()
GMAIL_WEBHOOK_SECRET = os.environ.get('GMAIL_WEBHOOK_SECRET', '').strip()

RESEND_API_KEY = os.environ.get('RESEND_API_KEY', '').strip()
RESEND_FROM_EMAIL = os.environ.get('RESEND_FROM_EMAIL', '').strip()

FRONTEND_URL = os.environ.get(
    'FRONTEND_URL',
    'https://parms-smarttap.vercel.app',
).rstrip('/')

BACKEND_PUBLIC_API_URL = os.environ.get(
    'BACKEND_PUBLIC_API_URL',
    'https://parms-smarttap.onrender.com/api',
).rstrip('/')

# AWS Cutover Relay (Render -> AWS API base URL without trailing slash)
MIGRATION_REDIRECT_BASE_URL = os.environ.get('MIGRATION_REDIRECT_BASE_URL', '').strip().rstrip('/')

# Razorpay Payment Gateway
RAZORPAY_KEY_ID = os.environ.get('RAZORPAY_KEY_ID', '').strip()
RAZORPAY_KEY_SECRET = os.environ.get('RAZORPAY_KEY_SECRET', '').strip()
RAZORPAY_WEBHOOK_SECRET = os.environ.get('RAZORPAY_WEBHOOK_SECRET', '').strip()
PARMS_DEFAULT_UPI_ID = os.environ.get('PARMS_DEFAULT_UPI_ID', 'parmsgroup@upi').strip()

PASSWORD_RESET_TIMEOUT = int(os.environ.get('PASSWORD_RESET_TIMEOUT', '1800'))
AUTOMATION_API_KEY = os.environ.get('AUTOMATION_API_KEY', '').strip()
FEEDBACK_ALERT_WEBHOOK_URL = os.environ.get('FEEDBACK_ALERT_WEBHOOK_URL', '').strip()

# Data Retention & Erasure Policy (DPDP Rule 8(3) & Rule 6(1)(e))
# Enforces a hard minimum of 365 days (also exceeds CERT-In 180-day baseline).
RETENTION_SECURITY_LOGS_DAYS = max(365, int(os.environ.get('RETENTION_SECURITY_LOGS_DAYS', '365')))
RETENTION_PROCESSING_LOGS_DAYS = max(365, int(os.environ.get('RETENTION_PROCESSING_LOGS_DAYS', '365')))
# Billing & tax records retained separately where financial laws require longer retention.
RETENTION_BILLING_RECORDS_DAYS = max(
    RETENTION_SECURITY_LOGS_DAYS,
    int(os.environ.get('RETENTION_BILLING_RECORDS_DAYS', '2920')),
)

# Digital receipt / invoice identity (GSTIN shown only when configured)
PARMS_LEGAL_NAME = os.environ.get('PARMS_LEGAL_NAME', 'Parms Group Company').strip()
PARMS_BUSINESS_CITY = os.environ.get('PARMS_BUSINESS_CITY', 'Pune, Maharashtra, India').strip()
PARMS_GSTIN = os.environ.get('PARMS_GSTIN', '').strip()