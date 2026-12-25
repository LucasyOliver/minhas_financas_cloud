from django.db import models
from django.db.models import F, Q


class LoanDirection(models.TextChoices):
    LENT = 'lent', 'Emprestei'
    BORROWED = 'borrowed', 'Tomei emprestado'


class LoanStatus(models.TextChoices):
    OPEN = 'open', 'Em aberto'
    PAID = 'paid', 'Quitado'
    CANCELLED = 'cancelled', 'Cancelado'


class LoanCetMode(models.TextChoices):
    MONTHLY = 'monthly', 'CET Mensal (% a.m.)'
    ANNUAL = 'annual', 'CET Anual (% a.a.)'


class Loan(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='loans',
    )
    account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='loans',
    )
    category = models.ForeignKey(
        'categories.Category',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='loans',
    )
    recurrence_rule = models.ForeignKey(
        'transactions.RecurrenceRule',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='loans',
    )
    direction = models.CharField(
        max_length=12,
        choices=LoanDirection.choices,
    )
    counterparty_name = models.CharField(max_length=120)
    description = models.CharField(max_length=200, blank=True, default='')
    principal_cents = models.BigIntegerField()
    cet_mode = models.CharField(
        max_length=10,
        choices=LoanCetMode.choices,
        default=LoanCetMode.MONTHLY,
    )
    interest_rate_bps = models.PositiveIntegerField(null=True, blank=True)
    total_expected_cents = models.BigIntegerField()
    start_date = models.DateField()
    due_date = models.DateField(null=True, blank=True)
    installments_count = models.PositiveIntegerField(default=1)
    start_installment = models.PositiveIntegerField(default=1)
    status = models.CharField(
        max_length=12,
        choices=LoanStatus.choices,
        default=LoanStatus.OPEN,
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'loans'
        ordering = ['status', 'due_date', '-created_at']
        verbose_name = 'Empréstimo'
        verbose_name_plural = 'Empréstimos'
        constraints = [
            models.CheckConstraint(
                condition=Q(principal_cents__gt=0),
                name='ck_loan_principal_cents_pos',
            ),
            models.CheckConstraint(
                condition=Q(total_expected_cents__gte=F('principal_cents')),
                name='ck_loan_total_gte_principal',
            ),
            models.CheckConstraint(
                condition=Q(installments_count__gte=1),
                name='ck_loan_installments_gte_1',
            ),
            models.CheckConstraint(
                condition=(
                    Q(start_installment__gte=1)
                    & Q(start_installment__lte=F('installments_count'))
                ),
                name='ck_loan_start_inst_range',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'direction', 'status'],
                name='idx_loans_prof_dir_status',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.counterparty_name} ({self.get_direction_display()})'


class LoanPayment(models.Model):
    loan = models.ForeignKey(
        Loan,
        on_delete=models.PROTECT,
        related_name='payments',
    )
    amount_cents = models.BigIntegerField()
    payment_date = models.DateField()
    transaction = models.ForeignKey(
        'transactions.Transaction',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='loan_payments',
    )
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'loan_payments'
        ordering = ['-payment_date', '-created_at']
        verbose_name = 'Pagamento de empréstimo'
        verbose_name_plural = 'Pagamentos de empréstimos'
        constraints = [
            models.CheckConstraint(
                condition=Q(amount_cents__gt=0),
                name='ck_loan_payment_amount_pos',
            ),
        ]
        indexes = [
            models.Index(
                fields=['loan', 'payment_date'],
                name='idx_loan_pay_loan_date',
            ),
        ]

    def __str__(self) -> str:
        return (
            f'{self.loan.counterparty_name} '
            f'({self.amount_cents}c em {self.payment_date})'
        )
