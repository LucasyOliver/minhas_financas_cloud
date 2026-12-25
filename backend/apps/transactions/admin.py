from django.contrib import admin

from apps.transactions.models import (
    RecurrenceException,
    RecurrenceRule,
    Transaction,
    TransactionTag,
)


@admin.register(RecurrenceRule)
class RecurrenceRuleAdmin(admin.ModelAdmin):
    list_select_related = (
        'profile',
        'account',
        'destination_account',
        'credit_card',
        'category',
    )
    list_display = (
        'id',
        'description',
        'profile',
        'kind',
        'transaction_type',
        'amount_cents',
        'frequency',
        'interval_count',
        'start_date',
        'end_date',
        'is_active',
        'ignore_in_totals',
        'created_at',
    )
    list_filter = (
        'profile',
        'kind',
        'transaction_type',
        'frequency',
        'is_active',
        'ignore_in_totals',
    )
    search_fields = ('description', 'notes')
    readonly_fields = ('created_at', 'updated_at')
    ordering = ('-created_at', '-id')


@admin.register(RecurrenceException)
class RecurrenceExceptionAdmin(admin.ModelAdmin):
    list_select_related = ('recurrence_rule',)
    list_display = (
        'id',
        'recurrence_rule',
        'occurrence_date',
        'reason',
        'created_at',
    )
    list_filter = ('reason',)
    search_fields = ('recurrence_rule__description',)
    readonly_fields = ('created_at',)
    ordering = ('-occurrence_date', '-id')


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_select_related = (
        'profile',
        'account',
        'destination_account',
        'credit_card',
        'invoice',
        'category',
        'recurrence_rule',
    )
    list_display = (
        'id',
        'description',
        'profile',
        'type',
        'amount_cents',
        'date_transaction',
        'date_due',
        'date_effective',
        'is_effective',
        'ignore_in_totals',
        'account',
        'category',
        'recurrence_type',
    )
    list_filter = (
        'profile',
        'type',
        'is_effective',
        'ignore_in_totals',
        'recurrence_type',
    )
    search_fields = ('description', 'notes')
    readonly_fields = ('created_at', 'updated_at')
    ordering = ('-date_due', '-id')


@admin.register(TransactionTag)
class TransactionTagAdmin(admin.ModelAdmin):
    list_select_related = ('transaction', 'tag')
    list_display = ('id', 'transaction', 'tag')
    search_fields = ('transaction__description', 'tag__name')
