from django.contrib import admin

from apps.accounts.models import Account


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_select_related = ('profile',)
    list_display = (
        'id',
        'name',
        'profile',
        'account_type',
        'institution',
        'initial_balance_cents',
        'include_in_balance',
        'is_default',
        'is_archived',
        'display_order',
        'created_at',
    )
    list_filter = (
        'profile',
        'account_type',
        'include_in_balance',
        'is_default',
        'is_archived',
    )
    search_fields = ('name', 'institution')
    ordering = ('display_order', '-is_default', 'name')
