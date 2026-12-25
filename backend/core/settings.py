from pathlib import Path

import dj_database_url
from decouple import Csv, config

BACKEND_DIR = Path(__file__).resolve().parent.parent
BASE_DIR = BACKEND_DIR.parent

SECRET_KEY = config(
    'SECRET_KEY',
    default='local-desktop-dev-secret-key-minhas-financas',
)
DEBUG = config('DEBUG', default=True, cast=bool)
ALLOWED_HOSTS = config(
    'ALLOWED_HOSTS',
    default='127.0.0.1,localhost,testserver',
    cast=Csv(),
)

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # --- created apps ---
    'core.apps.CoreConfig',
    'apps.authentication.apps.AuthenticationConfig',
    'apps.profiles.apps.ProfilesConfig',
    'apps.accounts.apps.AccountsConfig',
    'apps.categories.apps.CategoriesConfig',
    'apps.transactions.apps.TransactionsConfig',
    'apps.cards.apps.CardsConfig',
    'apps.budgets.apps.BudgetsConfig',
    'apps.goals.apps.GoalsConfig',
    'apps.loans.apps.LoansConfig',
    'apps.notes.apps.NotesConfig',
    'apps.reports.apps.ReportsConfig',
    'apps.backups.apps.BackupsConfig',
    'apps.market.apps.MarketConfig',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'core.spa.SpaWhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'core.urls'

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

WSGI_APPLICATION = 'core.wsgi.application'

DATA_DIR = BASE_DIR / 'data'
DATA_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_PATH = BASE_DIR / config(
    'DATABASE_PATH',
    default='data/db.sqlite3',
)
ATTACHMENTS_DIR = BASE_DIR / config(
    'ATTACHMENTS_DIR',
    default='data/attachments',
)
ATTACHMENTS_DIR.mkdir(parents=True, exist_ok=True)
BACKUPS_DIR = BASE_DIR / config(
    'BACKUPS_DIR',
    default='data/backups',
)
BACKUPS_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = config('DATABASE_URL', default='')
DATABASE_SSL_REQUIRE = config(
    'DATABASE_SSL_REQUIRE',
    default=not DEBUG,
    cast=bool,
)

if DATABASE_URL:
    DATABASES = {
        'default': dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=60,
            ssl_require=DATABASE_SSL_REQUIRE,
        )
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': DATABASE_PATH,
        }
    }

GCS_BUCKET_NAME = config('GCS_BUCKET_NAME', default='')
AWESOMEAPI_API_KEY = config('AWESOMEAPI_API_KEY', default='').strip()
AUTH_REQUIRED = config('AUTH_REQUIRED', default=True, cast=bool)

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SECURE = config(
    'SESSION_COOKIE_SECURE',
    default=not DEBUG,
    cast=bool,
)
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_AGE = config(
    'SESSION_COOKIE_AGE',
    default=60 * 60 * 24 * 14,
    cast=int,
)
CSRF_COOKIE_SECURE = config(
    'CSRF_COOKIE_SECURE',
    default=not DEBUG,
    cast=bool,
)
CSRF_COOKIE_SAMESITE = 'Lax'
CSRF_TRUSTED_ORIGINS = config(
    'CSRF_TRUSTED_ORIGINS',
    default=(
        'http://localhost:5173,'
        'http://127.0.0.1:8000,'
        'http://127.0.0.1:18421,'
        'https://*.run.app'
    ),
    cast=Csv(),
)
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

LANGUAGE_CODE = 'pt-br'
TIME_ZONE = 'America/Sao_Paulo'
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
STATIC_ROOT.mkdir(parents=True, exist_ok=True)
FRONTEND_DIST_DIR = BASE_DIR / 'frontend' / 'dist'

WHITENOISE_USE_FINDERS = DEBUG
WHITENOISE_AUTOREFRESH = DEBUG
if FRONTEND_DIST_DIR.is_dir():
    WHITENOISE_ROOT = FRONTEND_DIST_DIR

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
APP_VERSION = '0.1.0'
