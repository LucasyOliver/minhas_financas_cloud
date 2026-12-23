from django.contrib import admin

from apps.profiles.models import Profile


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = (
        'id',
        'name',
        'icon',
        'color',
        'is_default',
        'is_archived',
        'created_at',
    )
    list_filter = ('is_default', 'is_archived')
    search_fields = ('name',)
    ordering = ('-is_default', 'name')
