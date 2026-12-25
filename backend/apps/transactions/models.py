from django.db import models
from django.db.models import F, Q


class TransactionType(models.TextChoices):
    INCOME = 'income', 'Receita'
    EXPENSE = 'expense', 'Despesa'
    TRANSFER = 'transfer', 'Transferência'
    INVOICE_PAYMENT = 'invoice_payment', 'Pagamento de fatura'


class RecurrenceKind(models.TextChoices):
    FIXED = 'fixed', 'Fixa'
    INSTALLMENT = 'installment', 'Parcelada'


class RecurrenceRuleTransactionType(models.TextChoices):
    INCOME = 'income', 'Receita'
    EXPENSE = 'expense', 'Despesa'
    TRANSFER = 'transfer', 'Transferência'


class RecurrenceType(models.TextChoices):
    VARIABLE = 'variable', 'Variável'
    FIXED = 'fixed', 'Fixa'
    INSTALLMENT = 'installment', 'Parcelada'


class RecurrenceFrequency(models.TextChoices):
    DAILY = 'daily', 'Diária'
    WEEKLY = 'weekly', 'Semanal'
    BIWEEKLY = 'biweekly', 'Quinzenal'
    MONTHLY = 'monthly', 'Mensal'
    YEARLY = 'yearly', 'Anual'


class RecurrenceRule(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='recurrence_rules',
    )
    kind = models.CharField(
        max_length=20,
        choices=RecurrenceKind.choices,
    )
    transaction_type = models.CharField(
        max_length=20,
        choices=RecurrenceRuleTransactionType.choices,
    )
    description = models.CharField(max_length=200)
    amount_cents = models.BigIntegerField()
    account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='recurrence_rules',
    )
    destination_account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='incoming_transfer_rules',
    )
    credit_card = models.ForeignKey(
        'cards.CreditCard',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='recurrence_rules',
    )
    category = models.ForeignKey(
        'categories.Category',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='recurrence_rules',
    )
    frequency = models.CharField(
        max_length=20,
        choices=RecurrenceFrequency.choices,
        default=RecurrenceFrequency.MONTHLY,
    )
    interval_count = models.PositiveIntegerField(default=1)
    day_of_month = models.PositiveSmallIntegerField(null=True, blank=True)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    total_installments = models.PositiveIntegerField(null=True, blank=True)
    start_installment = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True)
    ignore_in_totals = models.BooleanField(default=False)
    notes = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'recurrence_rules'
        ordering = ['-created_at', '-id']
        verbose_name = 'Regra de recorrência'
        verbose_name_plural = 'Regras de recorrência'
        constraints = [
            models.CheckConstraint(
                condition=Q(amount_cents__gt=0),
                name='ck_rec_rule_amount_pos',
            ),
            models.CheckConstraint(
                condition=Q(interval_count__gte=1),
                name='ck_rec_rule_interval_gte_1',
            ),
            models.CheckConstraint(
                condition=(
                    Q(day_of_month__isnull=True)
                    | Q(day_of_month__gte=1, day_of_month__lte=31)
                ),
                name='ck_rec_rule_day_of_month',
            ),
            models.CheckConstraint(
                condition=(
                    Q(total_installments__isnull=True)
                    | Q(total_installments__gte=2)
                ),
                name='ck_rec_rule_total_inst_gte_2',
            ),
            models.CheckConstraint(
                condition=Q(start_installment__gte=1),
                name='ck_rec_rule_start_inst_gte_1',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'kind', 'is_active', 'start_date'],
                name='idx_rec_rules_active',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.description} ({self.get_kind_display()})'


class RecurrenceException(models.Model):
    recurrence_rule = models.ForeignKey(
        RecurrenceRule,
        on_delete=models.CASCADE,
        related_name='exceptions',
    )
    occurrence_date = models.DateField()
    reason = models.CharField(max_length=40, default='deleted_occurrence')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'recurrence_exceptions'
        ordering = ['occurrence_date']
        verbose_name = 'Exceção de recorrência'
        verbose_name_plural = 'Exceções de recorrência'
        constraints = [
            models.UniqueConstraint(
                fields=['recurrence_rule', 'occurrence_date'],
                name='uq_rec_exc_rule_date',
            ),
        ]

    def __str__(self) -> str:
        return f'Exceção #{self.recurrence_rule_id} em {self.occurrence_date}'


class Transaction(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='transactions',
    )
    type = models.CharField(
        max_length=20,
        choices=TransactionType.choices,
    )
    description = models.CharField(max_length=200)
    amount_cents = models.BigIntegerField()

    date_transaction = models.DateField()
    date_due = models.DateField()
    date_effective = models.DateField(null=True, blank=True)
    is_effective = models.BooleanField(default=False)

    account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='transactions',
    )
    destination_account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='incoming_transfers',
    )
    credit_card = models.ForeignKey(
        'cards.CreditCard',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='transactions',
    )
    invoice = models.ForeignKey(
        'cards.CardInvoice',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='transactions',
    )
    category = models.ForeignKey(
        'categories.Category',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='transactions',
    )

    recurrence_type = models.CharField(
        max_length=20,
        choices=RecurrenceType.choices,
        default=RecurrenceType.VARIABLE,
    )
    recurrence_rule = models.ForeignKey(
        RecurrenceRule,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='transactions',
    )
    occurrence_date = models.DateField(null=True, blank=True)
    installment_number = models.PositiveIntegerField(null=True, blank=True)
    installment_total = models.PositiveIntegerField(null=True, blank=True)
    is_recurrence_override = models.BooleanField(default=False)
    ignore_in_totals = models.BooleanField(default=False)

    notes = models.TextField(null=True, blank=True)
    attachment_path = models.CharField(max_length=500, null=True, blank=True)
    tags = models.ManyToManyField(
        'categories.Tag',
        through='TransactionTag',
        related_name='transactions',
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'transactions'
        ordering = ['-date_due', '-id']
        verbose_name = 'Lançamento'
        verbose_name_plural = 'Lançamentos'
        constraints = [
            models.CheckConstraint(
                condition=Q(amount_cents__gt=0),
                name='ck_tx_amount_pos',
            ),
            models.CheckConstraint(
                condition=(
                    Q(is_effective=False, date_effective__isnull=True)
                    | Q(is_effective=True, date_effective__isnull=False)
                ),
                name='ck_tx_effective_coherence',
            ),
            models.CheckConstraint(
                condition=(
                    (
                        Q(type=TransactionType.TRANSFER)
                        & Q(account__isnull=False)
                        & Q(destination_account__isnull=False)
                        & ~Q(account=F('destination_account'))
                        & Q(credit_card__isnull=True)
                        & Q(invoice__isnull=True)
                    )
                    | (
                        Q(type=TransactionType.INVOICE_PAYMENT)
                        & Q(account__isnull=False)
                        & Q(invoice__isnull=False)
                        & Q(destination_account__isnull=True)
                        & Q(credit_card__isnull=True)
                    )
                    | (
                        Q(
                            type__in=[
                                TransactionType.INCOME,
                                TransactionType.EXPENSE,
                            ]
                        )
                        & Q(destination_account__isnull=True)
                        & (
                            (
                                Q(account__isnull=False)
                                & Q(credit_card__isnull=True)
                                & Q(invoice__isnull=True)
                            )
                            | (
                                Q(account__isnull=True)
                                & Q(credit_card__isnull=False)
                                & Q(invoice__isnull=False)
                            )
                        )
                    )
                ),
                name='ck_tx_type_accounts',
            ),
            models.CheckConstraint(
                condition=(
                    Q(installment_number__isnull=True)
                    | Q(installment_number__gte=1)
                ),
                name='ck_tx_inst_num_gte_1',
            ),
            models.CheckConstraint(
                condition=(
                    Q(installment_total__isnull=True)
                    | Q(installment_total__gte=2)
                ),
                name='ck_tx_inst_total_gte_2',
            ),
            models.UniqueConstraint(
                fields=['recurrence_rule', 'occurrence_date'],
                condition=(
                    Q(recurrence_rule__isnull=False)
                    & Q(occurrence_date__isnull=False)
                ),
                name='uq_tx_rule_occurrence',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'type', 'is_effective', 'date_due'],
                name='idx_tx_profile_due',
            ),
            models.Index(
                fields=[
                    'profile',
                    'type',
                    'is_effective',
                    'date_transaction',
                ],
                name='idx_tx_profile_tx_date',
            ),
            models.Index(
                fields=['profile', 'is_effective', 'date_effective'],
                name='idx_tx_profile_eff_date',
            ),
            models.Index(
                fields=[
                    'account',
                    'is_effective',
                    'type',
                    'date_due',
                    'date_effective',
                ],
                name='idx_tx_account_balance',
            ),
            models.Index(
                fields=[
                    'destination_account',
                    'is_effective',
                    'date_due',
                    'date_effective',
                ],
                condition=Q(destination_account__isnull=False),
                name='idx_tx_dest_account_bal',
            ),
            models.Index(
                fields=['profile', 'category', 'type', 'date_due'],
                name='idx_tx_category',
            ),
            models.Index(
                fields=['invoice', 'type', 'date_transaction'],
                condition=Q(invoice__isnull=False),
                name='idx_tx_invoice_items',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.description} ({self.date_due})'


class TransactionTag(models.Model):
    transaction = models.ForeignKey(
        Transaction,
        on_delete=models.CASCADE,
        related_name='transaction_tags',
    )
    tag = models.ForeignKey(
        'categories.Tag',
        on_delete=models.PROTECT,
        related_name='transaction_tags',
    )

    class Meta:
        db_table = 'transaction_tags'
        verbose_name = 'Tag do lançamento'
        verbose_name_plural = 'Tags do lançamento'
        constraints = [
            models.UniqueConstraint(
                fields=['transaction', 'tag'],
                name='uq_tx_tag',
            ),
        ]
        indexes = [
            models.Index(
                fields=['tag', 'transaction'],
                name='idx_tx_tags_tag',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.transaction_id} - {self.tag_id}'
