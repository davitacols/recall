import os
import ssl
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from decouple import config
import dj_database_url
from corsheaders.defaults import default_headers

try:
    import sentry_sdk
    from sentry_sdk.integrations.django import DjangoIntegration
except Exception:  # pragma: no cover - optional dependency in local envs
    sentry_sdk = None
    DjangoIntegration = None

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _env_bool(key, default=False):
    raw = config(key, default=str(default))
    if isinstance(raw, bool):
        return raw
    value = str(raw).strip().lower()
    if value in {'1', 'true', 't', 'yes', 'y', 'on'}:
        return True
    if value in {'0', 'false', 'f', 'no', 'n', 'off', ''}:
        return False
    # Fail closed for ambiguous non-boolean values (e.g. "release", "prod").
    return bool(default)


SECRET_KEY = config('SECRET_KEY')
DEBUG = _env_bool('DEBUG', default=False)
ALLOWED_HOSTS = [host.strip() for host in config('ALLOWED_HOSTS', default='localhost,127.0.0.1').split(',') if host.strip()]
ALLOWED_HOSTS.extend([
    'localhost',
    '127.0.0.1',
    '[::1]',
    '.localhost',
])
if not DEBUG:
    ALLOWED_HOSTS.extend([
        host.strip()
        for host in config('EXTRA_ALLOWED_HOSTS', default='.onrender.com').split(',')
        if host.strip()
    ])
if _env_bool('ALLOW_ALL_HOSTS', default=False):
    ALLOWED_HOSTS.append('*')
ALLOWED_HOSTS = list(dict.fromkeys(ALLOWED_HOSTS))

SENTRY_DSN = config('SENTRY_DSN', default='').strip()
SENTRY_ENVIRONMENT = config('SENTRY_ENVIRONMENT', default='development').strip()
SENTRY_TRACES_SAMPLE_RATE = config('SENTRY_TRACES_SAMPLE_RATE', default=0.0, cast=float)

if sentry_sdk and SENTRY_DSN:
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[DjangoIntegration()] if DjangoIntegration else [],
        environment=SENTRY_ENVIRONMENT,
        traces_sample_rate=SENTRY_TRACES_SAMPLE_RATE,
        send_default_pii=False,
    )

# Security Settings
SECURE_BROWSER_XSS_FILTER = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
SECURE_HSTS_SECONDS = 31536000 if not DEBUG else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
SECURE_SSL_REDIRECT = not DEBUG
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_SAMESITE = 'Lax'
SECURE_REFERRER_POLICY = 'strict-origin-when-cross-origin'
SECURE_CROSS_ORIGIN_OPENER_POLICY = 'same-origin'
# Behind Render/other reverse proxies, trust forwarded HTTPS headers to avoid redirect loops.
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
USE_X_FORWARDED_HOST = True
SECURE_REDIRECT_EXEMPT = [r'^api/health/']

# security.W001 warns that django.middleware.security.SecurityMiddleware is
# absent from MIDDLEWARE and that the SECURE_* settings above therefore do
# nothing. It is absent by name only: LocalDevelopmentSecurityMiddleware
# subclasses it, so all of that behaviour runs. The check compares the literal
# dotted path and does not resolve subclasses.
#
# Silencing a security warning deserves evidence rather than an argument, so
# this was verified against production rather than reasoned about:
#
#   $ curl -sSI https://www.knoledgr.com/api/health/
#   Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
#   X-Content-Type-Options: nosniff
#   Referrer-Policy: strict-origin-when-cross-origin
#   $ curl -sSI http://www.knoledgr.com/   ->   301 to https://
#
# If the subclass is ever removed, this silence hides a real finding — so the
# subclass is the thing to check first if these headers ever go missing.
SILENCED_SYSTEM_CHECKS = ['security.W001']

# Custom User Model
AUTH_USER_MODEL = 'organizations.User'

INSTALLED_APPS = [
    'daphne',
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',
    'channels',
    'apps.organizations',
    'apps.conversations',
    'apps.decisions',
    'apps.knowledge',
    'apps.users',
    'apps.notifications.apps.NotificationsConfig',
    'apps.agile',
    'apps.business',
    'apps.integrations',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'config.security_middleware.LocalDevelopmentSecurityMiddleware',
    'config.security_middleware.RequestSecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'apps.organizations.middleware.OrganizationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'config.media_middleware.MediaNotFoundMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

DATABASES = {
    'default': dj_database_url.config(
        default=config('DATABASE_URL', default='sqlite:///db.sqlite3'),
        conn_max_age=600,
        conn_health_checks=True,
    )
}

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_THROTTLE_CLASSES': [
        'rest_framework.throttling.AnonRateThrottle',
        'rest_framework.throttling.UserRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'anon': config('DRF_ANON_THROTTLE_RATE', default='60/min'),
        'user': config('DRF_USER_THROTTLE_RATE', default='300/min'),
    },
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20
}

# AWS Cognito removed: the credentials were rejected with 403, no user was ever
# linked to a Cognito identity, and Google OAuth plus SimpleJWT cover auth.
# Keeping a dead second authenticator on the hot path meant every token
# SimpleJWT declined triggered an outbound JWKS fetch to AWS.
GOOGLE_CLIENT_ID = config('GOOGLE_CLIENT_ID', default='')
GOOGLE_OAUTH_ENABLED = _env_bool('GOOGLE_OAUTH_ENABLED', default=bool(GOOGLE_CLIENT_ID))
GOOGLE_CLIENT_SECRET = config('GOOGLE_CLIENT_SECRET', default='')
CALENDAR_OAUTH_REDIRECT_URI = config('CALENDAR_OAUTH_REDIRECT_URI', default='')
MICROSOFT_CLIENT_ID = config('MICROSOFT_CLIENT_ID', default='')
MICROSOFT_CLIENT_SECRET = config('MICROSOFT_CLIENT_SECRET', default='')
MICROSOFT_TENANT_ID = config('MICROSOFT_TENANT_ID', default='common')

AUTH_RATE_LIMITS = {
    'login': {
        'limit': config('AUTH_LOGIN_RATE_LIMIT', default=5, cast=int),
        'window': config('AUTH_LOGIN_RATE_WINDOW', default=3600, cast=int),
    },
    'google_login': {
        'limit': config('AUTH_GOOGLE_LOGIN_RATE_LIMIT', default=10, cast=int),
        'window': config('AUTH_GOOGLE_LOGIN_RATE_WINDOW', default=3600, cast=int),
    },
    'register': {
        'limit': config('AUTH_REGISTER_RATE_LIMIT', default=5, cast=int),
        'window': config('AUTH_REGISTER_RATE_WINDOW', default=3600, cast=int),
    },
    'forgot_password': {
        'limit': config('AUTH_FORGOT_PASSWORD_RATE_LIMIT', default=10, cast=int),
        'window': config('AUTH_FORGOT_PASSWORD_RATE_WINDOW', default=3600, cast=int),
    },
    'workspace_switch_code': {
        'limit': config('AUTH_WORKSPACE_SWITCH_CODE_RATE_LIMIT', default=20, cast=int),
        'window': config('AUTH_WORKSPACE_SWITCH_CODE_RATE_WINDOW', default=3600, cast=int),
    },
    'workspace_switch': {
        'limit': config('AUTH_WORKSPACE_SWITCH_RATE_LIMIT', default=30, cast=int),
        'window': config('AUTH_WORKSPACE_SWITCH_RATE_WINDOW', default=3600, cast=int),
    },
    'invite_send': {
        'limit': config('AUTH_INVITE_SEND_RATE_LIMIT', default=20, cast=int),
        'window': config('AUTH_INVITE_SEND_RATE_WINDOW', default=3600, cast=int),
    },
    'invite_resend': {
        'limit': config('AUTH_INVITE_RESEND_RATE_LIMIT', default=60, cast=int),
        'window': config('AUTH_INVITE_RESEND_RATE_WINDOW', default=3600, cast=int),
    },
}

# Celery Configuration
redis_url = config('REDIS_URL', default='redis://localhost:6379/0')
if DEBUG:
    # Use synchronous task execution for local development
    CELERY_TASK_ALWAYS_EAGER = True
    CELERY_TASK_EAGER_PROPAGATES = True
CELERY_BROKER_URL = redis_url
CELERY_RESULT_BACKEND = redis_url
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = 'UTC'
CELERY_TASK_TRACK_STARTED = True
CELERY_TASK_TIME_LIMIT = 30 * 60

# Shared cache. Without this Django falls back to LocMemCache, which is
# per-process — and production runs gunicorn with 3 workers. Anything written
# by one worker is invisible to the other two, which silently broke two things:
#
#   - The GitHub install CSRF state. It was issued by whichever worker served
#     install-url/ and looked up by whichever worker served callback/, so the
#     connection failed roughly two times in three with "Install state did not
#     match" and no way for the user to make progress by retrying.
#   - Rate limiting. Every counter was per-worker, so the real ceiling was
#     three times the configured limit.
#
# Redis is already a hard dependency here (Celery broker and channel layer),
# so this adds no new failure mode. The key prefix keeps cache keys from
# colliding with Celery's on the same database.
CACHES = {
    'default': {
        'BACKEND': 'django.core.cache.backends.redis.RedisCache',
        'LOCATION': redis_url,
        'KEY_PREFIX': 'knoledgr',
    }
}
NOTIFICATIONS_USE_CELERY = _env_bool('NOTIFICATIONS_USE_CELERY', default=True)
NOTIFICATION_EMAIL_QUEUE = config('NOTIFICATION_EMAIL_QUEUE', default='').strip()
if NOTIFICATION_EMAIL_QUEUE:
    CELERY_TASK_ROUTES = {
        'apps.notifications.tasks.send_notification_email': {'queue': NOTIFICATION_EMAIL_QUEUE},
    }

# AI Configuration
# AWS settings removed with Cognito — nothing else in the codebase used them.
CLAUDE_API_KEY = config('CLAUDE_API_KEY', default='').strip()
ANTHROPIC_API_KEY = config('ANTHROPIC_API_KEY', default=CLAUDE_API_KEY).strip()
CONVERSATION_INSIGHTS_LOCAL_URL = config('CONVERSATION_INSIGHTS_LOCAL_URL', default='').strip()
CLAUDE_MODEL = (
    config('CLAUDE_MODEL', default='').strip()
    or config('ANTHROPIC_MODEL', default='claude-sonnet-4-6').strip()
)

# Bot protection (Cloudflare Turnstile)
TURNSTILE_ENABLED = _env_bool('TURNSTILE_ENABLED', default=False)
TURNSTILE_SECRET_KEY = config('TURNSTILE_SECRET_KEY', default='')
TURNSTILE_VERIFY_URL = config(
    'TURNSTILE_VERIFY_URL',
    default='https://challenges.cloudflare.com/turnstile/v0/siteverify'
)
TURNSTILE_ALLOW_MOBILE_BYPASS = _env_bool('TURNSTILE_ALLOW_MOBILE_BYPASS', default=False)
TURNSTILE_MOBILE_BYPASS_TOKEN = config('TURNSTILE_MOBILE_BYPASS_TOKEN', default='').strip()

# Email Configuration (Resend)
RESEND_API_KEY = config('RESEND_API_KEY', default='')
DEFAULT_FROM_EMAIL = config('DEFAULT_FROM_EMAIL', default='Knoledgr <support@knoledgr.com>')
SUPPORT_EMAIL = config('SUPPORT_EMAIL', default='support@knoledgr.com')
FRONTEND_URL = config('FRONTEND_URL', default='http://localhost:3000')
PUBLIC_API_URL = config('PUBLIC_API_URL', default='').strip()

# Stripe Configuration
STRIPE_SECRET_KEY = config('STRIPE_SECRET_KEY', default='')
STRIPE_PUBLISHABLE_KEY = config('STRIPE_PUBLISHABLE_KEY', default='')
STRIPE_WEBHOOK_SECRET = config('STRIPE_WEBHOOK_SECRET', default='')
STRIPE_STARTER_PRICE_ID = config('STRIPE_STARTER_PRICE_ID', default='')
STRIPE_PROFESSIONAL_PRICE_ID = config('STRIPE_PROFESSIONAL_PRICE_ID', default='')
STRIPE_ENTERPRISE_PRICE_ID = config('STRIPE_ENTERPRISE_PRICE_ID', default='')

# PayPal Configuration
PAYPAL_CLIENT_ID = config('PAYPAL_CLIENT_ID', default='').strip()
PAYPAL_CLIENT_SECRET = config('PAYPAL_CLIENT_SECRET', default='').strip()
PAYPAL_API_BASE = config('PAYPAL_API_BASE', default='https://api-m.sandbox.paypal.com').strip()
PAYPAL_STARTER_PLAN_ID = config('PAYPAL_STARTER_PLAN_ID', default='').strip()
PAYPAL_PROFESSIONAL_PLAN_ID = config('PAYPAL_PROFESSIONAL_PLAN_ID', default='').strip()
PAYPAL_ENTERPRISE_PLAN_ID = config('PAYPAL_ENTERPRISE_PLAN_ID', default='').strip()

# Vector Database
CHROMA_PERSIST_DIRECTORY = config('CHROMA_PERSIST_DIRECTORY', default='./chroma_db')

# Private semantic embedding service.  Production points this at the internal
# TEI container; a blank URL keeps local development on keyword search only.
SEMANTIC_SEARCH_URL = config('SEMANTIC_SEARCH_URL', default='').strip().rstrip('/')
SEMANTIC_SEARCH_MODEL = config(
    'SEMANTIC_SEARCH_MODEL',
    default='sentence-transformers/all-MiniLM-L6-v2',
).strip()
SEMANTIC_SEARCH_TIMEOUT = config('SEMANTIC_SEARCH_TIMEOUT', default=15.0, cast=float)
SEMANTIC_SEARCH_BATCH_SIZE = config('SEMANTIC_SEARCH_BATCH_SIZE', default=32, cast=int)
SEMANTIC_SEARCH_CANDIDATE_LIMIT = config(
    'SEMANTIC_SEARCH_CANDIDATE_LIMIT', default=100, cast=int
)
SEMANTIC_SEARCH_MIN_SCORE = config('SEMANTIC_SEARCH_MIN_SCORE', default=0.28, cast=float)
SEMANTIC_SEARCH_CACHE_TIMEOUT = config(
    'SEMANTIC_SEARCH_CACHE_TIMEOUT', default=7 * 24 * 3600, cast=int
)
SEMANTIC_SEARCH_MAX_CHARS = config('SEMANTIC_SEARCH_MAX_CHARS', default=3000, cast=int)

# Model Cache Directories
HUGGINGFACE_HUB_CACHE = config('HUGGINGFACE_HUB_CACHE', default='D:\\\\huggingface_cache')
TRANSFORMERS_CACHE = config('TRANSFORMERS_CACHE', default='D:\\\\transformers_cache')
TEMP_DIR = config('TEMP_DIR', default='D:\\\\temp')

os.environ['HUGGINGFACE_HUB_CACHE'] = HUGGINGFACE_HUB_CACHE
os.environ['TRANSFORMERS_CACHE'] = TRANSFORMERS_CACHE
os.environ['TMPDIR'] = TEMP_DIR
os.environ['TEMP'] = TEMP_DIR
os.environ['TMP'] = TEMP_DIR

# CORS Configuration
def _parse_csv(value):
    return [item.strip() for item in value.split(',') if item.strip()]

CORS_ALLOWED_ORIGINS = _parse_csv(
    config(
        'CORS_ALLOWED_ORIGINS',
        default='http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001'
    )
)

if not DEBUG:
    CORS_ALLOWED_ORIGINS.extend([
        'https://knoledgr.com',
        'https://www.knoledgr.com',
        'https://recall-frontend.onrender.com',
        'https://recall.dev',
        FRONTEND_URL.strip(),
    ])
    CORS_ALLOWED_ORIGIN_REGEXES = []
else:
    CORS_ALLOWED_ORIGIN_REGEXES = []

# Remove duplicates while preserving order.
CORS_ALLOWED_ORIGINS = list(dict.fromkeys(CORS_ALLOWED_ORIGINS))

SECURITY_PREFLIGHT_REQUIRED_ORIGINS = _parse_csv(
    config(
        'SECURITY_PREFLIGHT_REQUIRED_ORIGINS',
        default='https://knoledgr.com,https://www.knoledgr.com'
    )
)

# Additional response header policies.
SECURITY_ENABLE_CSP = _env_bool('SECURITY_ENABLE_CSP', default=False)
SECURITY_CSP_REPORT_ONLY = _env_bool('SECURITY_CSP_REPORT_ONLY', default=True)
SECURITY_CSP_POLICY = config(
    'SECURITY_CSP_POLICY',
    default=(
        "default-src 'self'; "
        "base-uri 'self'; "
        "frame-ancestors 'none'; "
        "object-src 'none'; "
        "img-src 'self' data: https:; "
        "style-src 'self' 'unsafe-inline' https:; "
        "font-src 'self' data: https:; "
        "connect-src 'self' https: wss:; "
        "script-src 'self' https://accounts.google.com https://apis.google.com https://www.gstatic.com; "
        "frame-src https://accounts.google.com https://challenges.cloudflare.com;"
    )
)
SECURITY_PERMISSIONS_POLICY = config(
    'SECURITY_PERMISSIONS_POLICY',
    default='camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
)

CORS_ALLOW_ALL_ORIGINS = _env_bool('CORS_ALLOW_ALL_ORIGINS', default=DEBUG)
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = list(default_headers) + [
    'cache-control',
    'pragma',
    'expires',
]
CSRF_TRUSTED_ORIGINS = _parse_csv(
    config(
        'CSRF_TRUSTED_ORIGINS',
        default='http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001'
    )
)
if not DEBUG:
    CSRF_TRUSTED_ORIGINS.extend([
        'https://knoledgr.com',
        'https://www.knoledgr.com',
        'https://recall-frontend.onrender.com',
        'https://recall.dev',
        FRONTEND_URL.strip(),
    ])
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys(CSRF_TRUSTED_ORIGINS))

# Request size limits to reduce abuse and parser pressure.
API_MAX_BODY_SIZE_BYTES = config('API_MAX_BODY_SIZE_BYTES', default=10 * 1024 * 1024, cast=int)
DATA_UPLOAD_MAX_MEMORY_SIZE = config('DATA_UPLOAD_MAX_MEMORY_SIZE', default=10 * 1024 * 1024, cast=int)
FILE_UPLOAD_MAX_MEMORY_SIZE = config('FILE_UPLOAD_MAX_MEMORY_SIZE', default=10 * 1024 * 1024, cast=int)
DATA_UPLOAD_MAX_NUMBER_FIELDS = config('DATA_UPLOAD_MAX_NUMBER_FIELDS', default=2000, cast=int)

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = os.path.join(BASE_DIR, 'staticfiles')

MEDIA_URL = '/media/'
MEDIA_ROOT = os.path.join(BASE_DIR, 'media')
STORAGES = {
    'default': {
        'BACKEND': 'django.core.files.storage.FileSystemStorage',
    },
    'staticfiles': {
        'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage',
    },
}
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'

# Parse Redis URL for CHANNEL_LAYERS
if DEBUG and redis_url == 'redis://localhost:6379/0':
    # Use in-memory channel layer for local development
    CHANNEL_LAYERS = {
        'default': {
            'BACKEND': 'channels.layers.InMemoryChannelLayer'
        }
    }
else:
    redis_host = redis_url
    parsed_redis = urlparse(redis_url)
    redis_query = dict(parse_qsl(parsed_redis.query, keep_blank_values=True))
    redis_query.pop('ssl', None)
    redis_query.pop('ssl_cert_reqs', None)
    normalized_redis_url = urlunparse(parsed_redis._replace(query=urlencode(redis_query)))

    if redis_url.startswith('rediss://'):
        ssl_mode = config('REDIS_SSL_CERT_REQS', default='none').strip().lower()
        ssl_cert_reqs = ssl.CERT_NONE
        if ssl_mode in ('required', 'require', 'cert_required'):
            ssl_cert_reqs = ssl.CERT_REQUIRED
        elif ssl_mode in ('optional', 'cert_optional'):
            ssl_cert_reqs = ssl.CERT_OPTIONAL

        redis_host = {
            'address': normalized_redis_url,
            # channels_redis expects SSL kwargs at the host dict top-level.
            # Nesting under "ssl" passes an unsupported "ssl" kwarg to redis.asyncio.
            'ssl_cert_reqs': ssl_cert_reqs,
        }
    else:
        redis_host = normalized_redis_url

    CHANNEL_LAYERS = {
        'default': {
            'BACKEND': 'channels_redis.core.RedisChannelLayer',
            'CONFIG': {
                'hosts': [redis_host],
                'capacity': config('CHANNELS_CAPACITY', default=1500, cast=int),
                'expiry': config('CHANNELS_EXPIRY', default=60, cast=int),
            },
        },
    }

# GitHub App integration (replaces the legacy PAT-based GitHubIntegration).
# All four must be set for the App endpoints to come online — when any are
# missing the install-url endpoint returns 503 so the UI can render a
# "not configured for this deployment" state rather than crashing.
#
# Private key is the App's RSA private key as a PEM string. Render and
# similar PaaS providers escape newlines as \n; the helper module
# normalizes those back to real newlines before signing.
GITHUB_APP_ID = config('GITHUB_APP_ID', default='')
GITHUB_APP_SLUG = config('GITHUB_APP_SLUG', default='')
GITHUB_APP_PRIVATE_KEY = config('GITHUB_APP_PRIVATE_KEY', default='')
GITHUB_APP_WEBHOOK_SECRET = config('GITHUB_APP_WEBHOOK_SECRET', default='')

from datetime import timedelta
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(hours=config('JWT_ACCESS_TOKEN_HOURS', default=8, cast=int)),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=config('JWT_REFRESH_TOKEN_DAYS', default=7, cast=int)),
    'ROTATE_REFRESH_TOKENS': _env_bool('JWT_ROTATE_REFRESH_TOKENS', default=True),
    'BLACKLIST_AFTER_ROTATION': _env_bool('JWT_BLACKLIST_AFTER_ROTATION', default=True),
    'UPDATE_LAST_LOGIN': True,
    'ALGORITHM': 'HS256',
    'SIGNING_KEY': SECRET_KEY,
    'AUTH_HEADER_TYPES': ('Bearer',),
}

# Logging Configuration
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'level': 'DEBUG' if DEBUG else 'INFO',
            'class': 'logging.StreamHandler',
            'formatter': 'verbose',
        },
    },
    'loggers': {
        'django': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}
