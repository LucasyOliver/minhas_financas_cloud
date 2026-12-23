from django.contrib import admin
from django.urls import path, re_path

from core.api import api
from core.spa import api_not_found_view, spa_index_view

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/', api.urls),
    re_path(r'^api/.*$', api_not_found_view, name='api-not-found'),
    re_path(
        r'^(?!api/|admin/|static/).*$',
        spa_index_view,
        name='spa-index',
    ),
]
