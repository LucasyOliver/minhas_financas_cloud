from django.db import models
from django.db.models import F, Q


class BudgetType(models.TextChoices):
    EXPENSE = 'expense', 'Despesa'
    INCOME = 'income', 'Receita'


class BudgetScope(models.TextChoices):
    GENERAL = 'general', 'Geral'
    CATEGORY = 'category', 'Categoria'
    SUBCATEGORY = 'subcategory', 'Subcategoria'


class BudgetPeriodType(models.TextChoices):
    MONTHLY = 'monthly', 'Mensal'
    CUSTOM = 'custom', 'Personalizado'


class BudgetDateReference(models.TextChoices):
    TRANSACTION = 'transaction', 'Lançamento'
    DUE = 'due', 'Vencimento'
    EFFECTIVE = 'effective', 'Efetivação'


class Budget(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='budgets',
    )
    name = models.CharField(max_length=100)
    budget_type = models.CharField(
        max_length=10,
        choices=BudgetType.choices,
        default=BudgetType.EXPENSE,
    )
    scope = models.CharField(
        max_length=20,
        choices=BudgetScope.choices,
    )
    category = models.ForeignKey(
        'categories.Category',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='budgets',
    )
    period_type = models.CharField(
        max_length=10,
        choices=BudgetPeriodType.choices,
        default=BudgetPeriodType.MONTHLY,
    )
    start_month = models.CharField(max_length=7, null=True, blank=True)
    custom_start_date = models.DateField(null=True, blank=True)
    custom_end_date = models.DateField(null=True, blank=True)
    date_reference = models.CharField(
        max_length=15,
        choices=BudgetDateReference.choices,
        default=BudgetDateReference.DUE,
    )
    alert_threshold_percent = models.PositiveSmallIntegerField(default=80)
    include_in_forecast = models.BooleanField(default=False)
    color = models.CharField(max_length=20, blank=True, default='')
    icon = models.CharField(max_length=40, blank=True, default='')
    alert_enabled = models.BooleanField(default=True)
    show_on_dashboard = models.BooleanField(default=True)
    is_percentage_of_income = models.BooleanField(default=False)
    percentage_of_income_bps = models.PositiveIntegerField(
        null=True,
        blank=True,
    )
    include_ignored_transactions = models.BooleanField(default=False)
    ignore_in_breakdown = models.BooleanField(default=False)
    is_archived = models.BooleanField(default=False)
    archived_from_month = models.CharField(
        max_length=7,
        null=True,
        blank=True,
    )
    tags = models.ManyToManyField(
        'categories.Tag',
        through='BudgetTag',
        related_name='budgets',
    )
    credit_cards = models.ManyToManyField(
        'cards.CreditCard',
        through='BudgetCard',
        related_name='budgets',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'budgets'
        ordering = ['name', 'id']
        verbose_name = 'Orçamento'
        verbose_name_plural = 'Orçamentos'
        constraints = [
            models.CheckConstraint(
                condition=Q(
                    alert_threshold_percent__gte=1,
                    alert_threshold_percent__lte=100,
                ),
                name='ck_budget_alert_threshold_1_100',
            ),
            models.CheckConstraint(
                condition=(
                    Q(percentage_of_income_bps__isnull=True)
                    | Q(
                        percentage_of_income_bps__gte=1,
                        percentage_of_income_bps__lte=10000,
                    )
                ),
                name='ck_budget_pct_income_bps_1_10000',
            ),
            models.CheckConstraint(
                condition=(
                    Q(scope=BudgetScope.GENERAL, category__isnull=True)
                    | Q(
                        scope__in=[
                            BudgetScope.CATEGORY,
                            BudgetScope.SUBCATEGORY,
                        ],
                        category__isnull=False,
                    )
                ),
                name='ck_budget_scope_category_coherence',
            ),
            models.CheckConstraint(
                condition=(
                    Q(
                        period_type=BudgetPeriodType.MONTHLY,
                        start_month__isnull=False,
                    )
                    | Q(
                        period_type=BudgetPeriodType.CUSTOM,
                        custom_start_date__isnull=False,
                        custom_end_date__isnull=False,
                        custom_end_date__gte=F('custom_start_date'),
                    )
                ),
                name='ck_budget_period_coherence',
            ),
        ]
        indexes = [
            models.Index(
                fields=[
                    'profile',
                    'budget_type',
                    'period_type',
                    'is_archived',
                ],
                name='idx_budgets_profile',
            ),
        ]

    def __str__(self) -> str:
        return self.name


class BudgetLimitHistory(models.Model):
    budget = models.ForeignKey(
        Budget,
        on_delete=models.CASCADE,
        related_name='limit_history',
    )
    effective_from_month = models.CharField(max_length=7)
    limit_cents = models.BigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'budget_limit_history'
        ordering = ['-effective_from_month', '-id']
        verbose_name = 'Histórico de limite'
        verbose_name_plural = 'Históricos de limites'
        constraints = [
            models.CheckConstraint(
                condition=Q(limit_cents__gte=0),
                name='ck_budget_limit_gte_0',
            ),
            models.UniqueConstraint(
                fields=['budget', 'effective_from_month'],
                name='uq_budget_limit_month',
            ),
        ]
        indexes = [
            models.Index(
                fields=['budget', '-effective_from_month'],
                name='idx_budget_limit_lookup',
            ),
        ]

    def __str__(self) -> str:
        return (
            f'{self.budget.name} ({self.effective_from_month}: '
            f'{self.limit_cents}c)'
        )


class BudgetTag(models.Model):
    budget = models.ForeignKey(
        Budget,
        on_delete=models.CASCADE,
        related_name='budget_tags',
    )
    tag = models.ForeignKey(
        'categories.Tag',
        on_delete=models.PROTECT,
        related_name='budget_tags',
    )

    class Meta:
        db_table = 'budget_tags'
        verbose_name = 'Tag do orçamento'
        verbose_name_plural = 'Tags do orçamento'
        constraints = [
            models.UniqueConstraint(
                fields=['budget', 'tag'],
                name='uq_budget_tag',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.budget_id} - {self.tag_id}'


class BudgetCard(models.Model):
    budget = models.ForeignKey(
        Budget,
        on_delete=models.CASCADE,
        related_name='budget_cards',
    )
    credit_card = models.ForeignKey(
        'cards.CreditCard',
        on_delete=models.PROTECT,
        related_name='budget_cards',
    )

    class Meta:
        db_table = 'budget_cards'
        verbose_name = 'Cartão do orçamento'
        verbose_name_plural = 'Cartões do orçamento'
        constraints = [
            models.UniqueConstraint(
                fields=['budget', 'credit_card'],
                name='uq_budget_card',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.budget_id} - {self.credit_card_id}'
