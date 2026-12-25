from django.db import models
from django.db.models import Q


class GoalStatus(models.TextChoices):
    ACTIVE = 'active', 'Em andamento'
    COMPLETED = 'completed', 'Realizado'
    ARCHIVED = 'archived', 'Arquivado'


class Goal(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='goals',
    )
    linked_account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='goals',
    )
    name = models.CharField(max_length=120)
    icon = models.CharField(max_length=40, default='target')
    color = models.CharField(max_length=20, default='#DF9A26')
    target_cents = models.BigIntegerField()
    initial_cents = models.BigIntegerField(default=0)
    target_date = models.DateField(null=True, blank=True)
    status = models.CharField(
        max_length=12,
        choices=GoalStatus.choices,
        default=GoalStatus.ACTIVE,
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'goals'
        ordering = ['status', 'target_date', '-created_at']
        verbose_name = 'Objetivo'
        verbose_name_plural = 'Objetivos'
        constraints = [
            models.CheckConstraint(
                condition=Q(target_cents__gt=0),
                name='ck_goal_target_cents_pos',
            ),
            models.CheckConstraint(
                condition=Q(initial_cents__gte=0),
                name='ck_goal_initial_cents_gte_0',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'status'],
                name='idx_goals_profile_status',
            ),
        ]

    def __str__(self) -> str:
        return self.name


class GoalContribution(models.Model):
    goal = models.ForeignKey(
        Goal,
        on_delete=models.PROTECT,
        related_name='contributions',
    )
    amount_cents = models.BigIntegerField()
    contribution_date = models.DateField()
    transaction = models.ForeignKey(
        'transactions.Transaction',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='goal_contributions',
    )
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'goal_contributions'
        ordering = ['-contribution_date', '-created_at']
        verbose_name = 'Aporte de objetivo'
        verbose_name_plural = 'Aportes de objetivos'
        constraints = [
            models.CheckConstraint(
                condition=~Q(amount_cents=0),
                name='ck_goal_contrib_amount_nonzero',
            ),
        ]
        indexes = [
            models.Index(
                fields=['goal', 'contribution_date'],
                name='idx_goal_contrib_goal_date',
            ),
        ]

    def __str__(self) -> str:
        return (
            f'{self.goal.name} '
            f'({self.amount_cents}c em {self.contribution_date})'
        )
