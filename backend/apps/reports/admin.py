from django.contrib import admin

from apps.reports.models import SavedFilter


@admin.register(SavedFilter)
class SavedFilterAdmin(admin.ModelAdmin):
    list_select_related = ('profile',)
    list_display = (
        'id',
        'name',
        'profile',
        'report_type',
        'is_favorite',
        'created_at',
        'updated_at',
    )
    list_filter = (
        'profile',
        'report_type',
        'is_favorite',
    )
    search_fields = ('name',)
    ordering = ('-is_favorite', 'name')
