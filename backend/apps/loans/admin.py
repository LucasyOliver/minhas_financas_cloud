from django.contrib import admin

from apps.loans.models import Loan, LoanPayment


@admin.register(Loan)
class LoanAdmin(admin.ModelAdmin):
    list_select_related = ('profile', 'account', 'category', 'recurrence_rule')
    list_display = (
        'id',
        'counterparty_name',
        'direction',
        'profile',
        'account',
        'category',
        'status',
        'cet_mode',
        'principal_cents',
        'total_expected_cents',
        'start_installment',
        'installments_count',
        'start_date',
        'due_date',
        'paid_at',
        'created_at',
    )
    list_filter = ('profile', 'direction', 'status', 'cet_mode')
    search_fields = ('counterparty_name', 'description', 'notes')
    ordering = ('status', 'due_date', '-created_at')


@admin.register(LoanPayment)
class LoanPaymentAdmin(admin.ModelAdmin):
    list_select_related = ('loan', 'loan__profile', 'transaction')
    list_display = (
        'id',
        'loan',
        'amount_cents',
        'payment_date',
        'transaction',
        'created_at',
    )
    list_filter = ('loan__profile', 'payment_date')
    search_fields = (
        'loan__counterparty_name',
        'notes',
        'transaction__description',
    )
    ordering = ('-payment_date', '-created_at')
