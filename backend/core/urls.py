from django.contrib import admin
from django.urls import path, re_path

from core.api import api
from core.spa import api_not_found_view, pwa_asset_view, spa_index_view

PWA_ASSETS_PATTERN = (
    r'^(?P<filename>'
    r'manifest\.webmanifest|'
    r'sw\.js|'
    r'icon\.svg|'
    r'icon-192\.png|'
    r'icon-512\.png|'
    r'icon-512-maskable\.png'
    r')$'
)

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/', api.urls),
    re_path(r'^api/.*$', api_not_found_view, name='api-not-found'),
    re_path(PWA_ASSETS_PATTERN, pwa_asset_view, name='pwa-asset'),
    re_path(
        r'^(?!api/|admin/|static/).*$',
        spa_index_view,
        name='spa-index',
    ),
]
