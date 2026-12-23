from django.db import models
from django.db.models import Q


class CardBrand(models.TextChoices):
    MASTERCARD = 'mastercard', 'Mastercard'
    VISA = 'visa', 'Visa'
    ELO = 'elo', 'Elo'
    AMEX = 'amex', 'Amex'
    HIPERCARD = 'hipercard', 'Hipercard'
    OTHER = 'other', 'Outra'


class ClosingMode(models.TextChoices):
    DAYS_BEFORE_DUE = 'days_before_due', 'Dias antes do vencimento'
    FIXED_DAY = 'fixed_day', 'Dia fixo'


class InvoiceStatus(models.TextChoices):
    OPEN = 'open', 'Aberta'
    CLOSED = 'closed', 'Fechada'
    PARTIALLY_PAID = 'partially_paid', 'Parcialmente paga'
    PAID = 'paid', 'Paga'


class CreditCard(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='credit_cards',
    )
    default_payment_account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        related_name='default_credit_cards',
    )
    name = models.CharField(max_length=100)
    brand = models.CharField(
        max_length=20,
        choices=CardBrand.choices,
        default=CardBrand.MASTERCARD,
    )
    institution = models.CharField(max_length=40, null=True, blank=True)
    icon = models.CharField(max_length=40, default='credit-card')
    color = models.CharField(max_length=20, default='#7C3AED')
    credit_limit_cents = models.BigIntegerField()
    closing_mode = models.CharField(
        max_length=20,
        choices=ClosingMode.choices,
        default=ClosingMode.DAYS_BEFORE_DUE,
    )
    closing_days_before_due = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
    )
    closing_day = models.PositiveSmallIntegerField(null=True, blank=True)
    due_day = models.PositiveSmallIntegerField()
    is_default = models.BooleanField(default=False)
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'credit_cards'
        ordering = ['-is_default', 'name']
        verbose_name = 'Cartão de crédito'
        verbose_name_plural = 'Cartões de crédito'
        constraints = [
            models.UniqueConstraint(
                fields=['profile', 'name'],
                name='uq_credit_card_profile_name',
            ),
            models.CheckConstraint(
                condition=Q(credit_limit_cents__gte=0),
                name='ck_credit_card_limit_gte_0',
            ),
            models.CheckConstraint(
                condition=(
                    Q(closing_days_before_due__isnull=True)
                    | Q(
                        closing_days_before_due__gte=1,
                        closing_days_before_due__lte=28,
                    )
                ),
                name='ck_credit_card_closing_days_1_28',
            ),
            models.CheckConstraint(
                condition=(
                    Q(closing_day__isnull=True)
                    | Q(closing_day__gte=1, closing_day__lte=31)
                ),
                name='ck_credit_card_closing_day_1_31',
            ),
            models.CheckConstraint(
                condition=Q(due_day__gte=1, due_day__lte=31),
                name='ck_credit_card_due_day_1_31',
            ),
            models.CheckConstraint(
                condition=(
                    Q(
                        closing_mode=ClosingMode.DAYS_BEFORE_DUE,
                        closing_days_before_due__isnull=False,
                    )
                    | Q(
                        closing_mode=ClosingMode.FIXED_DAY,
                        closing_day__isnull=False,
                    )
                ),
                name='ck_credit_card_closing_mode_coherence',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'is_archived'],
                name='idx_credit_cards_profile',
            ),
        ]

    def __str__(self) -> str:
        return self.name


class CardInvoice(models.Model):
    credit_card = models.ForeignKey(
        CreditCard,
        on_delete=models.PROTECT,
        related_name='invoices',
    )
    reference_year = models.PositiveSmallIntegerField()
    reference_month = models.PositiveSmallIntegerField()
    closing_date = models.DateField()
    due_date = models.DateField()
    status = models.CharField(
        max_length=20,
        choices=InvoiceStatus.choices,
        default=InvoiceStatus.OPEN,
    )
    carryover_credit_cents = models.BigIntegerField(default=0)
    manually_reopened = models.BooleanField(default=False)
    closed_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'card_invoices'
        ordering = ['-reference_year', '-reference_month', '-id']
        verbose_name = 'Fatura de cartão'
        verbose_name_plural = 'Faturas de cartão'
        constraints = [
            models.UniqueConstraint(
                fields=['credit_card', 'reference_year', 'reference_month'],
                name='uq_card_invoice_period',
            ),
            models.CheckConstraint(
                condition=Q(
                    reference_year__gte=2000,
                    reference_year__lte=2100,
                ),
                name='ck_card_invoice_year_range',
            ),
            models.CheckConstraint(
                condition=Q(
                    reference_month__gte=1,
                    reference_month__lte=12,
                ),
                name='ck_card_invoice_month_range',
            ),
            models.CheckConstraint(
                condition=Q(carryover_credit_cents__gte=0),
                name='ck_card_invoice_carryover_gte_0',
            ),
        ]
        indexes = [
            models.Index(
                fields=['credit_card', 'status', 'due_date'],
                name='idx_card_invoices_lookup',
            ),
            models.Index(
                fields=['reference_year', 'reference_month', 'due_date'],
                name='idx_card_invoices_period',
            ),
        ]

    def __str__(self) -> str:
        return (
            f'{self.credit_card.name} '
            f'({self.reference_month:02d}/{self.reference_year})'
        )


class InvoicePayment(models.Model):
    invoice = models.ForeignKey(
        CardInvoice,
        on_delete=models.PROTECT,
        related_name='payments',
    )
    account = models.ForeignKey(
        'accounts.Account',
        on_delete=models.PROTECT,
        related_name='invoice_payments',
    )
    transaction = models.OneToOneField(
        'transactions.Transaction',
        on_delete=models.PROTECT,
        related_name='invoice_payment_record',
    )
    amount_cents = models.BigIntegerField()
    payment_date = models.DateField()
    notes = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'invoice_payments'
        ordering = ['payment_date', 'id']
        verbose_name = 'Pagamento de fatura'
        verbose_name_plural = 'Pagamentos de fatura'
        constraints = [
            models.CheckConstraint(
                condition=Q(amount_cents__gt=0),
                name='ck_invoice_payment_amount_pos',
            ),
        ]
        indexes = [
            models.Index(
                fields=['invoice', 'payment_date'],
                name='idx_invoice_payments_invoice',
            ),
        ]

    def __str__(self) -> str:
        return (
            f'Pagamento #{self.pk} - Fatura #{self.invoice_id} '
            f'({self.amount_cents}c)'
        )
