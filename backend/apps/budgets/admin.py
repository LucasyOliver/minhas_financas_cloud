from django.contrib import admin

from apps.budgets.models import (
    Budget,
    BudgetCard,
    BudgetLimitHistory,
    BudgetTag,
)


@admin.register(Budget)
class BudgetAdmin(admin.ModelAdmin):
    list_select_related = ('profile', 'category')
    list_display = (
        'id',
        'name',
        'profile',
        'budget_type',
        'scope',
        'category',
        'period_type',
        'start_month',
        'date_reference',
        'alert_threshold_percent',
        'alert_enabled',
        'show_on_dashboard',
        'is_percentage_of_income',
        'percentage_of_income_bps',
        'include_in_forecast',
        'include_ignored_transactions',
        'ignore_in_breakdown',
        'is_archived',
        'archived_from_month',
        'created_at',
    )
    list_filter = (
        'profile',
        'budget_type',
        'scope',
        'period_type',
        'date_reference',
        'alert_enabled',
        'show_on_dashboard',
        'is_percentage_of_income',
        'include_in_forecast',
        'include_ignored_transactions',
        'ignore_in_breakdown',
        'is_archived',
    )
    search_fields = ('name', 'category__name')
    ordering = ('name', 'id')


@admin.register(BudgetLimitHistory)
class BudgetLimitHistoryAdmin(admin.ModelAdmin):
    list_select_related = ('budget', 'budget__profile')
    list_display = (
        'id',
        'budget',
        'effective_from_month',
        'limit_cents',
        'created_at',
        'updated_at',
    )
    list_filter = ('effective_from_month', 'budget__profile')
    search_fields = ('budget__name',)
    ordering = ('-effective_from_month', '-id')


@admin.register(BudgetTag)
class BudgetTagAdmin(admin.ModelAdmin):
    list_select_related = ('budget', 'tag')
    list_display = ('id', 'budget', 'tag')
    list_filter = ('budget__profile',)
    search_fields = ('budget__name', 'tag__name')


@admin.register(BudgetCard)
class BudgetCardAdmin(admin.ModelAdmin):
    list_select_related = ('budget', 'credit_card')
    list_display = ('id', 'budget', 'credit_card')
    list_filter = ('budget__profile',)
    search_fields = ('budget__name', 'credit_card__name')
