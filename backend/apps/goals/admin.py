from django.contrib import admin

from apps.goals.models import Goal, GoalContribution


@admin.register(Goal)
class GoalAdmin(admin.ModelAdmin):
    list_select_related = ('profile', 'linked_account')
    list_display = (
        'id',
        'name',
        'profile',
        'status',
        'target_cents',
        'initial_cents',
        'target_date',
        'linked_account',
        'completed_at',
        'created_at',
    )
    list_filter = ('profile', 'status')
    search_fields = ('name', 'notes', 'linked_account__name')
    ordering = ('status', 'target_date', '-created_at')


@admin.register(GoalContribution)
class GoalContributionAdmin(admin.ModelAdmin):
    list_select_related = ('goal', 'goal__profile', 'transaction')
    list_display = (
        'id',
        'goal',
        'amount_cents',
        'contribution_date',
        'transaction',
        'created_at',
    )
    list_filter = ('goal__profile', 'contribution_date')
    search_fields = ('goal__name', 'notes', 'transaction__description')
    ordering = ('-contribution_date', '-created_at')
