from django.contrib import admin

from apps.notes.models import FinancialNote


@admin.register(FinancialNote)
class FinancialNoteAdmin(admin.ModelAdmin):
    list_select_related = ('profile',)
    list_display = (
        'id',
        'title',
        'profile',
        'color',
        'is_pinned',
        'reminder_date',
        'is_archived',
        'updated_at',
        'created_at',
    )
    list_filter = ('profile', 'is_pinned', 'is_archived')
    search_fields = ('title', 'content')
    ordering = ('-is_pinned', '-updated_at', '-id')
