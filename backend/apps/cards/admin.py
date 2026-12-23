from django.contrib import admin

from apps.cards.models import CardInvoice, CreditCard, InvoicePayment


@admin.register(CreditCard)
class CreditCardAdmin(admin.ModelAdmin):
    list_select_related = ('profile', 'default_payment_account')
    list_display = (
        'id',
        'name',
        'profile',
        'brand',
        'institution',
        'credit_limit_cents',
        'default_payment_account',
        'closing_mode',
        'due_day',
        'is_default',
        'is_archived',
        'created_at',
    )
    list_filter = (
        'profile',
        'brand',
        'closing_mode',
        'is_default',
        'is_archived',
    )
    search_fields = ('name', 'institution')
    ordering = ('-is_default', 'name')


@admin.register(CardInvoice)
class CardInvoiceAdmin(admin.ModelAdmin):
    list_select_related = ('credit_card', 'credit_card__profile')
    list_display = (
        'id',
        'credit_card',
        'reference_year',
        'reference_month',
        'closing_date',
        'due_date',
        'status',
        'carryover_credit_cents',
        'manually_reopened',
        'closed_at',
        'paid_at',
    )
    list_filter = (
        'status',
        'reference_year',
        'reference_month',
        'manually_reopened',
        'credit_card',
    )
    search_fields = ('credit_card__name',)
    ordering = ('-reference_year', '-reference_month', '-id')


@admin.register(InvoicePayment)
class InvoicePaymentAdmin(admin.ModelAdmin):
    list_select_related = (
        'invoice',
        'invoice__credit_card',
        'account',
        'transaction',
    )
    list_display = (
        'id',
        'invoice',
        'account',
        'transaction',
        'amount_cents',
        'payment_date',
        'created_at',
    )
    list_filter = ('payment_date', 'account')
    search_fields = ('invoice__credit_card__name', 'account__name', 'notes')
    ordering = ('-payment_date', '-id')
