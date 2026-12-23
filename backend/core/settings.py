from pathlib import Path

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
    'apps.profiles.apps.ProfilesConfig',
    'apps.accounts.apps.AccountsConfig',
    'apps.categories.apps.CategoriesConfig',
    'apps.transactions.apps.TransactionsConfig',
    'apps.cards.apps.CardsConfig',
    'apps.budgets.apps.BudgetsConfig',
    'apps.reports.apps.ReportsConfig',
    'apps.backups.apps.BackupsConfig',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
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

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': DATABASE_PATH,
    }
}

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
