import os
from pathlib import Path

from django.conf import settings
from django.core.wsgi import get_wsgi_application
from whitenoise import WhiteNoise

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')

_django_application = get_wsgi_application()
application = WhiteNoise(
    _django_application,
    autorefresh=settings.DEBUG,
)

_frontend_dist_dir = Path(settings.FRONTEND_DIST_DIR)
if _frontend_dist_dir.is_dir():
    application.add_files(str(_frontend_dist_dir), prefix='/')
