from __future__ import annotations

from datetime import date, timedelta

import pytest
from apps.accounts.models import Account
from apps.backups import importer
from apps.categories.models import Category, CategoryType
from apps.loans.admin import LoanAdmin, LoanPaymentAdmin
from apps.loans.models import (
    Loan,
    LoanCetMode,
    LoanDirection,
    LoanPayment,
    LoanStatus,
)
from apps.loans.services import add_months_clamped, calculate_loan_schedule
from apps.transactions.models import (
    RecurrenceRule,
    RecurrenceType,
    Transaction,
    TransactionType,
)
from django.db import connection
from django.db.models.deletion import ProtectedError
from django.test.utils import CaptureQueriesContext
from django.utils import timezone


def _create_account(
    json_request,
    headers: dict[str, str],
    name: str,
    *,
    account_type: str = 'checking',
    initial_balance_cents: int = 0,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': name,
            'type': account_type,
            'initial_balance_cents': initial_balance_cents,
            'include_in_balance': True,
        },
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_category(
    json_request,
    headers: dict[str, str],
    name: str,
    *,
    cat_type: str = 'expense',
) -> dict:
    res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': name,
            'type': cat_type,
            'icon': 'tag',
            'color': '#2563EB',
        },
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_loan(
    json_request,
    headers: dict[str, str],
    payload: dict,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/loans',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


@pytest.mark.django_db
def test_loans_crud_summary_overdue_filters_and_profile_isolation(
    api_client,
    anon_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
) -> None:
    # Endpoint requer autenticação
    assert anon_client.get('/api/v1/loans').status_code == 401

    headers = profile_headers(default_profile)
    other_headers = profile_headers(company_profile)
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    next_month = today + timedelta(days=30)

    # Validações 400 na criação
    for bad_payload, expected_code in (
        (
            {
                'direction': 'lent',
                'counterparty_name': '   ',
                'principal_cents': 10000,
                'start_date': today.isoformat(),
            },
            'INVALID_COUNTERPARTY_NAME',
        ),
        (
            {
                'direction': 'lent',
                'counterparty_name': 'A' * 121,
                'principal_cents': 10000,
                'start_date': today.isoformat(),
            },
            'INVALID_COUNTERPARTY_NAME',
        ),
        (
            {
                'direction': 'lent',
                'counterparty_name': 'João',
                'description': 'X' * 201,
                'principal_cents': 10000,
                'start_date': today.isoformat(),
            },
            'INVALID_LOAN_DESCRIPTION',
        ),
        (
            {
                'direction': 'lent',
                'counterparty_name': 'João',
                'principal_cents': 0,
                'start_date': today.isoformat(),
            },
            'INVALID_PRINCIPAL_AMOUNT',
        ),
        (
            {
                'direction': 'borrowed',
                'counterparty_name': 'Maria',
                'principal_cents': 50000,
                'interest_rate_bps': -10,
                'start_date': today.isoformat(),
            },
            'INVALID_INTEREST_RATE',
        ),
        (
            {
                'direction': 'borrowed',
                'counterparty_name': 'Maria',
                'principal_cents': 50000,
                'total_expected_cents': 45000,
                'start_date': today.isoformat(),
            },
            'TOTAL_BELOW_PRINCIPAL',
        ),
        (
            {
                'direction': 'lent',
                'counterparty_name': 'Carlos',
                'principal_cents': 50000,
                'start_date': today.isoformat(),
                'installments_count': 0,
            },
            'INVALID_INSTALLMENTS_COUNT',
        ),
    ):
        bad_res = json_request(
            'post',
            '/api/v1/loans',
            payload=bad_payload,
            headers=headers,
        )
        assert bad_res.status_code == 400
        assert bad_res.json()['code'] == expected_code

    # 1) Emprestei vencido (overdue) sem total_expected_cents -> usa principal
    lent_overdue = _create_loan(
        json_request,
        headers,
        {
            'direction': 'lent',
            'counterparty_name': 'João Silva',
            'description': 'Ajuda reforma',
            'principal_cents': 100000,
            'start_date': (today - timedelta(days=20)).isoformat(),
            'due_date': yesterday.isoformat(),
            'notes': 'Combinado via PIX',
        },
    )
    assert lent_overdue['total_expected_cents'] == 100000
    assert lent_overdue['paid_cents'] == 0
    assert lent_overdue['remaining_cents'] == 100000
    assert lent_overdue['progress_percent'] == 0.0
    assert lent_overdue['payments_count'] == 0
    assert lent_overdue['is_overdue'] is True
    assert lent_overdue['status'] == 'open'
    assert lent_overdue['paid_at'] is None

    # 2) Emprestei no prazo com juros (150 bps = 1,50%)
    lent_future = _create_loan(
        json_request,
        headers,
        {
            'direction': 'lent',
            'counterparty_name': 'Ana Costa',
            'description': 'Notebook',
            'principal_cents': 200000,
            'interest_rate_bps': 150,
            'total_expected_cents': 210000,
            'start_date': today.isoformat(),
            'due_date': next_month.isoformat(),
            'installments_count': 3,
        },
    )
    assert lent_future['interest_rate_bps'] == 150
    assert lent_future['total_expected_cents'] == 210000
    assert lent_future['is_overdue'] is False

    # 3) Tomei emprestado sem due_date
    borrowed_open = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Banco Cooperativo',
            'description': 'Capital pessoal',
            'principal_cents': 150000,
            'total_expected_cents': 160000,
            'start_date': today.isoformat(),
            'installments_count': 4,
            'notes': 'Parcela mensal',
        },
    )
    assert borrowed_open['due_date'] is None
    assert borrowed_open['is_overdue'] is False

    # 4) Empréstimo em outro perfil (isolamento)
    company_loan = _create_loan(
        json_request,
        other_headers,
        {
            'direction': 'lent',
            'counterparty_name': 'Fornecedor XYZ',
            'principal_cents': 500000,
            'start_date': today.isoformat(),
        },
    )

    # Listagem default: direction=all, status=open
    list_res = api_client.get('/api/v1/loans', headers=headers)
    assert list_res.status_code == 200
    list_data = list_res.json()
    assert [item['id'] for item in list_data['items']] == [
        lent_overdue['id'],
        lent_future['id'],
        borrowed_open['id'],
    ]
    assert list_data['summary'] == {
        'open_lent_count': 2,
        'open_borrowed_count': 1,
        'paid_count': 0,
        'cancelled_count': 0,
        'total_receivable_cents': 310000,
        'total_payable_cents': 160000,
        'net_balance_cents': 150000,
    }

    # Filtros por direction e search
    lent_only = api_client.get(
        '/api/v1/loans?direction=lent',
        headers=headers,
    ).json()
    assert [i['id'] for i in lent_only['items']] == [
        lent_overdue['id'],
        lent_future['id'],
    ]

    borrowed_only = api_client.get(
        '/api/v1/loans?direction=borrowed',
        headers=headers,
    ).json()
    assert [i['id'] for i in borrowed_only['items']] == [borrowed_open['id']]

    search_pix = api_client.get(
        '/api/v1/loans?search=pix',
        headers=headers,
    ).json()
    assert [i['id'] for i in search_pix['items']] == [lent_overdue['id']]

    search_desc = api_client.get(
        '/api/v1/loans?search=Notebook',
        headers=headers,
    ).json()
    assert [i['id'] for i in search_desc['items']] == [lent_future['id']]

    # Isolamento entre perfis
    assert (
        api_client.get(
            f'/api/v1/loans/{company_loan["id"]}',
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/loans/{company_loan["id"]}',
            payload={'notes': 'Hack'},
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        api_client.delete(
            f'/api/v1/loans/{company_loan["id"]}',
            headers=headers,
        ).status_code
        == 404
    )

    # PATCH: clear_due_date, clear_interest_rate e validações
    patch_bad = json_request(
        'patch',
        f'/api/v1/loans/{lent_future["id"]}',
        payload={'total_expected_cents': 150000},
        headers=headers,
    )
    assert patch_bad.status_code == 400
    assert patch_bad.json()['code'] == 'TOTAL_BELOW_PRINCIPAL'

    patch_ok = json_request(
        'patch',
        f'/api/v1/loans/{lent_future["id"]}',
        payload={
            'description': 'Notebook atualizado',
            'clear_due_date': True,
            'clear_interest_rate': True,
            'total_expected_cents': 205000,
        },
        headers=headers,
    )
    assert patch_ok.status_code == 200
    patched = patch_ok.json()
    assert patched['description'] == 'Notebook atualizado'
    assert patched['due_date'] is None
    assert patched['interest_rate_bps'] is None
    assert patched['total_expected_cents'] == 205000

    # Transição de status manual: overdue -> paid (is_overdue vira False!)
    paid_res = json_request(
        'post',
        f'/api/v1/loans/{lent_overdue["id"]}/status',
        payload={'status': 'paid'},
        headers=headers,
    )
    assert paid_res.status_code == 200
    paid_data = paid_res.json()
    assert paid_data['status'] == 'paid'
    assert paid_data['paid_at'] is not None
    assert paid_data['is_overdue'] is False

    # Cancelar borrowed_open
    cancel_res = json_request(
        'post',
        f'/api/v1/loans/{borrowed_open["id"]}/status',
        payload={'status': 'cancelled'},
        headers=headers,
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()['status'] == 'cancelled'
    assert cancel_res.json()['paid_at'] is None

    # Resumo atualizado após paid e cancelled
    after_status = api_client.get(
        '/api/v1/loans?status=all',
        headers=headers,
    ).json()
    assert after_status['summary'] == {
        'open_lent_count': 1,
        'open_borrowed_count': 0,
        'paid_count': 1,
        'cancelled_count': 1,
        'total_receivable_cents': 205000,
        'total_payable_cents': 0,
        'net_balance_cents': 205000,
    }
    # Ordenação: open -> paid -> cancelled
    assert [i['status'] for i in after_status['items']] == [
        'open',
        'paid',
        'cancelled',
    ]

    # Reabrir empréstimo pago limpa paid_at
    reopen_res = json_request(
        'post',
        f'/api/v1/loans/{lent_overdue["id"]}/status',
        payload={'status': 'open'},
        headers=headers,
    )
    assert reopen_res.status_code == 200
    assert reopen_res.json()['status'] == 'open'
    assert reopen_res.json()['paid_at'] is None
    assert reopen_res.json()['is_overdue'] is True


@pytest.mark.django_db
def test_loan_payments_auto_settle_reopen_transactions_and_protect(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    other_headers = profile_headers(company_profile)

    acc_main = _create_account(
        json_request,
        headers,
        'Conta Principal',
        initial_balance_cents=100000,
    )
    acc_other = _create_account(
        json_request,
        other_headers,
        'Conta Empresa',
        initial_balance_cents=50000,
    )
    cat_income = _create_category(
        json_request,
        headers,
        'Reembolso Empréstimo',
        cat_type='income',
    )
    cat_expense = _create_category(
        json_request,
        headers,
        'Quitação Dívida',
        cat_type='expense',
    )

    # Empréstimo LENT (R$ 1.000,00 esperado)
    lent_loan = _create_loan(
        json_request,
        headers,
        {
            'direction': 'lent',
            'counterparty_name': 'Pedro Lima',
            'principal_cents': 100000,
            'total_expected_cents': 100000,
            'start_date': '2026-06-01',
            'due_date': '2026-12-01',
        },
    )

    # Empréstimo BORROWED (R$ 600,00 esperado)
    borrowed_loan = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Marcos Alves',
            'principal_cents': 50000,
            'total_expected_cents': 60000,
            'start_date': '2026-06-01',
        },
    )

    # Validações de pagamento
    assert (
        json_request(
            'post',
            f'/api/v1/loans/{lent_loan["id"]}/payments',
            payload={'amount_cents': 0, 'payment_date': '2026-06-10'},
            headers=headers,
        ).json()['code']
        == 'INVALID_AMOUNT'
    )
    assert (
        json_request(
            'post',
            f'/api/v1/loans/{lent_loan["id"]}/payments',
            payload={'amount_cents': 100001, 'payment_date': '2026-06-10'},
            headers=headers,
        ).json()['code']
        == 'PAYMENT_EXCEEDS_REMAINING'
    )
    assert (
        json_request(
            'post',
            f'/api/v1/loans/{lent_loan["id"]}/payments',
            payload={
                'amount_cents': 20000,
                'payment_date': '2026-06-10',
                'create_transaction': True,
            },
            headers=headers,
        ).json()['code']
        == 'ACCOUNT_REQUIRED'
    )
    assert (
        json_request(
            'post',
            f'/api/v1/loans/{lent_loan["id"]}/payments',
            payload={
                'amount_cents': 20000,
                'payment_date': '2026-06-10',
                'create_transaction': True,
                'account_id': acc_other['id'],
            },
            headers=headers,
        ).status_code
        == 404
    )
    # Categoria incompatível (expense em lent que gera income)
    bad_cat_res = json_request(
        'post',
        f'/api/v1/loans/{lent_loan["id"]}/payments',
        payload={
            'amount_cents': 20000,
            'payment_date': '2026-06-10',
            'create_transaction': True,
            'account_id': acc_main['id'],
            'category_id': cat_expense['id'],
        },
        headers=headers,
    )
    assert bad_cat_res.status_code == 400
    assert bad_cat_res.json()['code'] == 'CATEGORY_TYPE_MISMATCH'

    # 1) Pagamento parcial standalone no empréstimo LENT (400,00)
    pay1_res = json_request(
        'post',
        f'/api/v1/loans/{lent_loan["id"]}/payments',
        payload={
            'amount_cents': 40000,
            'payment_date': '2026-06-10',
            'notes': 'Primeira parcela',
        },
        headers=headers,
    )
    assert pay1_res.status_code == 201
    pay1_data = pay1_res.json()
    assert pay1_data['loan']['paid_cents'] == 40000
    assert pay1_data['loan']['remaining_cents'] == 60000
    assert pay1_data['loan']['progress_percent'] == 40.0
    assert pay1_data['loan']['payments_count'] == 1
    assert pay1_data['loan']['status'] == 'open'
    assert pay1_data['payment']['transaction_id'] is None

    # Bloqueio TOTAL_BELOW_PAID no PATCH
    below_paid_res = json_request(
        'patch',
        f'/api/v1/loans/{lent_loan["id"]}',
        payload={'total_expected_cents': 30000},
        headers=headers,
    )
    assert below_paid_res.status_code == 400
    assert below_paid_res.json()['code'] == 'TOTAL_BELOW_PAID'

    # 2) Pagamento final com create_transaction=True em LENT -> INCOME (600,00)
    pay2_res = json_request(
        'post',
        f'/api/v1/loans/{lent_loan["id"]}/payments',
        payload={
            'amount_cents': 60000,
            'payment_date': '2026-06-20',
            'notes': 'Quitação final',
            'create_transaction': True,
            'account_id': acc_main['id'],
            'category_id': cat_income['id'],
        },
        headers=headers,
    )
    assert pay2_res.status_code == 201
    pay2_data = pay2_res.json()
    assert pay2_data['loan']['status'] == 'paid'
    assert pay2_data['loan']['paid_at'] is not None
    assert pay2_data['loan']['paid_cents'] == 100000
    assert pay2_data['loan']['remaining_cents'] == 0
    assert pay2_data['loan']['progress_percent'] == 100.0
    assert pay2_data['loan']['payments_count'] == 2

    tx_income_id = pay2_data['payment']['transaction_id']
    assert tx_income_id is not None
    assert (
        pay2_data['payment']['transaction_description']
        == 'Recebimento empréstimo: Pedro Lima'
    )
    tx_income = Transaction.objects.get(pk=tx_income_id)
    assert tx_income.type == TransactionType.INCOME
    assert tx_income.is_effective is True
    assert tx_income.amount_cents == 60000
    assert tx_income.account_id == acc_main['id']
    assert tx_income.category_id == cat_income['id']

    # Novo pagamento em empréstimo já quitado excede remaining (0)
    over_res = json_request(
        'post',
        f'/api/v1/loans/{lent_loan["id"]}/payments',
        payload={'amount_cents': 100, 'payment_date': '2026-06-21'},
        headers=headers,
    )
    assert over_res.status_code == 400
    assert over_res.json()['code'] == 'PAYMENT_EXCEEDS_REMAINING'

    # Detalhe traz pagamentos ordenados com transaction_description
    detail = api_client.get(
        f'/api/v1/loans/{lent_loan["id"]}',
        headers=headers,
    ).json()
    assert len(detail['payments']) == 2
    assert detail['payments'][0]['id'] == pay2_data['payment']['id']
    assert detail['payments'][0]['transaction_id'] == tx_income_id
    assert (
        detail['payments'][0]['transaction_description']
        == 'Recebimento empréstimo: Pedro Lima'
    )

    # Remover o pagamento final reabre o empréstimo e preserva a Transaction!
    del_pay_res = api_client.delete(
        f'/api/v1/loans/{lent_loan["id"]}/payments/{pay2_data["payment"]["id"]}',
        headers=headers,
    )
    assert del_pay_res.status_code == 200
    reopened = del_pay_res.json()
    assert reopened['status'] == 'open'
    assert reopened['paid_at'] is None
    assert reopened['paid_cents'] == 40000
    assert reopened['remaining_cents'] == 60000
    assert Transaction.objects.filter(pk=tx_income_id).exists()

    # 3) Pagamento com create_transaction=True em BORROWED -> EXPENSE
    bad_borrowed_cat = json_request(
        'post',
        f'/api/v1/loans/{borrowed_loan["id"]}/payments',
        payload={
            'amount_cents': 20000,
            'payment_date': '2026-06-15',
            'create_transaction': True,
            'account_id': acc_main['id'],
            'category_id': cat_income['id'],
        },
        headers=headers,
    )
    assert bad_borrowed_cat.status_code == 400
    assert bad_borrowed_cat.json()['code'] == 'CATEGORY_TYPE_MISMATCH'

    pay_b_res = json_request(
        'post',
        f'/api/v1/loans/{borrowed_loan["id"]}/payments',
        payload={
            'amount_cents': 25000,
            'payment_date': '2026-06-15',
            'create_transaction': True,
            'account_id': acc_main['id'],
            'category_id': cat_expense['id'],
            'notes': 'Parcela 1',
        },
        headers=headers,
    )
    assert pay_b_res.status_code == 201
    pay_b_data = pay_b_res.json()
    tx_expense_id = pay_b_data['payment']['transaction_id']
    assert tx_expense_id is not None
    tx_expense = Transaction.objects.get(pk=tx_expense_id)
    assert tx_expense.type == TransactionType.EXPENSE
    assert tx_expense.description == 'Pagamento empréstimo: Marcos Alves'
    assert tx_expense.is_effective is True
    assert tx_expense.category_id == cat_expense['id']

    # Apagar a Transaction vinculada não destrói LoanPayment (SET_NULL)
    tx_expense.delete()
    payment_obj = LoanPayment.objects.get(pk=pay_b_data['payment']['id'])
    assert payment_obj.transaction_id is None

    # Bloqueio em empréstimo cancelado
    json_request(
        'post',
        f'/api/v1/loans/{borrowed_loan["id"]}/status',
        payload={'status': 'cancelled'},
        headers=headers,
    )
    cancelled_pay_res = json_request(
        'post',
        f'/api/v1/loans/{borrowed_loan["id"]}/payments',
        payload={'amount_cents': 10000, 'payment_date': '2026-06-18'},
        headers=headers,
    )
    assert cancelled_pay_res.status_code == 400
    assert cancelled_pay_res.json()['code'] == 'LOAN_CANCELLED'

    # PROTECT: não pode deletar Loan via ORM direto com payments existentes
    lent_obj = Loan.objects.get(pk=lent_loan['id'])
    with pytest.raises(ProtectedError):
        lent_obj.delete()

    # PROTECT: não pode deletar Profile via ORM com Loan existente
    with pytest.raises(ProtectedError):
        default_profile.delete()

    # Recriar pagamento vinculado a transação antes de deletar empréstimo
    pay3 = json_request(
        'post',
        f'/api/v1/loans/{lent_loan["id"]}/payments',
        payload={
            'amount_cents': 10000,
            'payment_date': '2026-06-22',
            'create_transaction': True,
            'account_id': acc_main['id'],
        },
        headers=headers,
    ).json()
    preserved_tx_id = pay3['payment']['transaction_id']

    # DELETE via API remove payments antes do loan e preserva Transaction
    del_loan_res = api_client.delete(
        f'/api/v1/loans/{lent_loan["id"]}',
        headers=headers,
    )
    assert del_loan_res.status_code == 204
    assert not Loan.objects.filter(pk=lent_loan['id']).exists()
    assert not LoanPayment.objects.filter(loan_id=lent_loan['id']).exists()
    assert Transaction.objects.filter(pk=preserved_tx_id).exists()
    assert Account.objects.filter(pk=acc_main['id']).exists()


@pytest.mark.django_db
def test_loans_zero_n_plus_one_and_admin_metadata(
    api_client,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)

    for idx in range(8):
        loan = Loan.objects.create(
            profile=default_profile,
            direction=(
                LoanDirection.LENT if idx % 2 == 0 else LoanDirection.BORROWED
            ),
            counterparty_name=f'Pessoa {idx}',
            principal_cents=100000,
            total_expected_cents=110000,
            start_date=date(2026, 6, 1),
            due_date=date(2026, 12, 1),
            status=LoanStatus.OPEN,
        )
        for p_idx in range(3):
            LoanPayment.objects.create(
                loan=loan,
                amount_cents=10000,
                payment_date=date(2026, 6, 10 + p_idx),
            )

    with CaptureQueriesContext(connection) as ctx:
        res = api_client.get('/api/v1/loans?status=all', headers=headers)
    assert res.status_code == 200
    assert len(res.json()['items']) == 8
    # Auth/session + profile check + 1 annotated query (bem abaixo de N+1)
    assert len(ctx) <= 5

    sample_loan = Loan.objects.first()
    assert sample_loan is not None
    assert 'Pessoa' in str(sample_loan)
    sample_payment = LoanPayment.objects.first()
    assert sample_payment is not None
    assert '10000c' in str(sample_payment)

    assert 'profile' in LoanAdmin.list_select_related
    assert 'loan' in LoanPaymentAdmin.list_select_related
    assert 'transaction' in LoanPaymentAdmin.list_select_related


@pytest.mark.django_db
def test_loans_patch_auto_settle_reopen_and_query_param_profile(
    api_client,
    json_request,
    default_profile,
    company_profile,
) -> None:
    # Uso via query param ?profile_id=
    created = json_request(
        'post',
        f'/api/v1/loans?profile_id={company_profile.id}',
        payload={
            'direction': 'borrowed',
            'counterparty_name': 'Fornecedor Alpha',
            'principal_cents': 100000,
            'total_expected_cents': 120000,
            'start_date': '2026-06-01',
        },
    )
    assert created.status_code == 201
    loan_id = created.json()['id']

    # Pagamento de 100.000 (parcial)
    pay = json_request(
        'post',
        f'/api/v1/loans/{loan_id}/payments?profile_id={company_profile.id}',
        payload={'amount_cents': 100000, 'payment_date': '2026-06-10'},
    )
    assert pay.status_code == 201
    assert pay.json()['loan']['status'] == 'open'

    # Reduzir total_expected_cents para igualar paid_cents -> auto-quita!
    patch_settle = json_request(
        'patch',
        f'/api/v1/loans/{loan_id}?profile_id={company_profile.id}',
        payload={'total_expected_cents': 100000},
    )
    assert patch_settle.status_code == 200
    assert patch_settle.json()['status'] == 'paid'
    assert patch_settle.json()['paid_at'] is not None

    # Aumentar total_expected_cents acima de paid_cents -> reabre!
    patch_reopen = json_request(
        'patch',
        f'/api/v1/loans/{loan_id}?profile_id={company_profile.id}',
        payload={'total_expected_cents': 110000},
    )
    assert patch_reopen.status_code == 200
    assert patch_reopen.json()['status'] == 'open'
    assert patch_reopen.json()['paid_at'] is None

    # 404 para pagamento inexistente e empréstimo no perfil errado
    assert (
        api_client.delete(
            f'/api/v1/loans/{loan_id}/payments/999999'
            f'?profile_id={company_profile.id}'
        ).status_code
        == 404
    )
    assert (
        api_client.get(
            f'/api/v1/loans/{loan_id}?profile_id={default_profile.id}'
        ).status_code
        == 404
    )


def test_calculate_loan_schedule_cet_monthly_vs_annual_and_override() -> None:
    # 1) 2,00% a.m. em 12x de R$ 1.000,00 pela Tabela Price
    monthly = calculate_loan_schedule(
        principal_cents=100000,
        installments_count=12,
        cet_mode=LoanCetMode.MONTHLY,
        cet_rate_bps=200,
    )
    assert monthly.cet_monthly_bps == 200
    assert monthly.cet_annual_bps == 2682
    assert monthly.installment_cents == 9456
    assert monthly.total_expected_cents == 113472
    assert monthly.total_interest_cents == 13472
    assert len(monthly.installment_amounts) == 12
    assert sum(monthly.installment_amounts) == 113472
    assert all(val == 9456 for val in monthly.installment_amounts)

    # 2) 26,82% a.a. equivalente -> mesmo PMT e taxa mensal = 200 bps
    annual = calculate_loan_schedule(
        principal_cents=100000,
        installments_count=12,
        cet_mode=LoanCetMode.ANNUAL,
        cet_rate_bps=2682,
    )
    assert annual.cet_monthly_bps == 200
    assert annual.cet_annual_bps == 2682
    assert annual.installment_cents == 9456
    assert annual.total_expected_cents == 113472
    assert annual.total_interest_cents == 13472
    assert sum(annual.installment_amounts) == 113472

    # 3) 1,99% a.m. -> 26,68% a.a.
    rate_199 = calculate_loan_schedule(
        100000,
        10,
        'monthly',
        199,
    )
    assert rate_199.cet_monthly_bps == 199
    assert rate_199.cet_annual_bps == 2668

    # 4) Taxa 0 ou None -> distribui principal exato com resto nos primeiros
    zero_rate = calculate_loan_schedule(
        principal_cents=100000,
        installments_count=3,
        cet_mode='monthly',
        cet_rate_bps=0,
    )
    assert zero_rate.cet_monthly_bps == 0
    assert zero_rate.cet_annual_bps == 0
    assert zero_rate.total_expected_cents == 100000
    assert zero_rate.total_interest_cents == 0
    assert zero_rate.installment_amounts == (33334, 33333, 33333)
    assert sum(zero_rate.installment_amounts) == 100000

    none_rate = calculate_loan_schedule(
        principal_cents=100000,
        installments_count=6,
        cet_mode='annual',
        cet_rate_bps=None,
    )
    assert none_rate.cet_monthly_bps is None
    assert none_rate.cet_annual_bps is None
    assert none_rate.total_expected_cents == 100000
    assert none_rate.installment_amounts == (
        16667,
        16667,
        16667,
        16667,
        16666,
        16666,
    )
    assert sum(none_rate.installment_amounts) == 100000

    # 5) Override manual de contrato bancário (IOF/TAC)
    override = calculate_loan_schedule(
        principal_cents=100000,
        installments_count=7,
        cet_mode='annual',
        cet_rate_bps=2682,
        total_expected_cents_override=120000,
    )
    assert override.cet_monthly_bps == 200
    assert override.cet_annual_bps == 2682
    assert override.total_expected_cents == 120000
    assert override.total_interest_cents == 20000
    assert sum(override.installment_amounts) == 120000
    assert override.installment_amounts == (
        17143,
        17143,
        17143,
        17143,
        17143,
        17143,
        17142,
    )

    # 6) Clamp de datas em fim de mês (31/jan -> 28/fev -> 31/mar -> 30/abr)
    assert add_months_clamped(date(2026, 1, 31), 0) == date(2026, 1, 31)
    assert add_months_clamped(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert add_months_clamped(date(2026, 1, 31), 2) == date(2026, 3, 31)
    assert add_months_clamped(date(2026, 1, 31), 3) == date(2026, 4, 30)


@pytest.mark.django_db
def test_borrowed_loan_installments_category_dashboard_projection_and_reports(
    api_client,
    json_request,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Corrente Principal',
        initial_balance_cents=500000,
    )

    # Validação de start_installment fora da faixa
    bad_start = json_request(
        'post',
        '/api/v1/loans',
        payload={
            'direction': 'borrowed',
            'counterparty_name': 'Banco Inter',
            'principal_cents': 100000,
            'installments_count': 6,
            'start_installment': 7,
            'start_date': '2026-06-01',
            'account_id': acc['id'],
        },
        headers=headers,
    )
    assert bad_start.status_code == 400
    assert bad_start.json()['code'] == 'INVALID_START_INSTALLMENT'

    # Empréstimo BORROWED 12x a partir da parcela 4 com CET 2,00% a.m.
    created = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Banco Inter',
            'description': 'Empréstimo pessoal',
            'principal_cents': 100000,
            'cet_mode': 'monthly',
            'interest_rate_bps': 200,
            'start_date': '2026-06-01',
            'due_date': '2026-06-10',
            'installments_count': 12,
            'start_installment': 4,
            'account_id': acc['id'],
            'notes': 'Contrato #1234',
        },
    )

    assert created['cet_mode'] == 'monthly'
    assert created['cet_monthly_bps'] == 200
    assert created['cet_annual_bps'] == 2682
    assert created['installment_cents'] == 9456
    assert created['total_expected_cents'] == 113472
    assert created['total_interest_cents'] == 13472
    assert created['installments_count'] == 12
    assert created['start_installment'] == 4
    assert created['generated_installments_count'] == 9
    assert created['paid_installments_count'] == 3
    assert created['paid_cents'] == 28368
    assert created['remaining_cents'] == 85104
    assert created['progress_percent'] == 25.0
    assert created['has_materialized_installments'] is True
    assert created['account_id'] == acc['id']
    assert created['account_name'] == 'Conta Corrente Principal'
    assert created['category_name'] == 'Empréstimos'
    assert created['category_icon'] == '🤝'
    assert created['category_color'] == '#0E7490'
    assert created['final_due_date'] == '2027-02-10'

    # Categoria especial criada automaticamente como raiz expense
    special_cat = Category.objects.get(pk=created['category_id'])
    assert special_cat.parent_id is None
    assert special_cat.type == CategoryType.EXPENSE
    assert special_cat.name == 'Empréstimos'
    assert special_cat.icon == '🤝'
    assert special_cat.color == '#0E7490'

    # Exatamente 9 transações materializadas (4/12..12/12)
    loan_obj = Loan.objects.get(pk=created['id'])
    assert loan_obj.recurrence_rule_id is not None
    txs = list(
        Transaction.objects.filter(
            recurrence_rule_id=loan_obj.recurrence_rule_id
        ).order_by('installment_number')
    )
    assert len(txs) == 9
    assert [tx.installment_number for tx in txs] == list(range(4, 13))
    assert all(tx.installment_total == 12 for tx in txs)
    assert all(tx.type == TransactionType.EXPENSE for tx in txs)
    assert all(tx.recurrence_type == RecurrenceType.INSTALLMENT for tx in txs)
    assert all(tx.is_effective is False for tx in txs)
    assert all(tx.date_effective is None for tx in txs)
    assert all(tx.amount_cents == 9456 for tx in txs)
    assert all(
        tx.description == 'Banco Inter — Empréstimo pessoal' for tx in txs
    )
    assert txs[0].date_due == date(2026, 6, 10)
    assert txs[-1].date_due == date(2027, 2, 10)

    # 1) Impacto em GET /api/v1/transactions
    tx_list = api_client.get(
        '/api/v1/transactions?year=2026&month=6',
        headers=headers,
    )
    assert tx_list.status_code == 200
    tx_items = tx_list.json()['items']
    assert len(tx_items) == 1
    assert tx_items[0]['id'] == txs[0].id
    assert tx_items[0]['category_name'] == 'Empréstimos'
    assert tx_items[0]['recurrence_type'] == 'installment'
    assert tx_items[0]['installment_number'] == 4
    assert tx_items[0]['installment_total'] == 12

    # 2) Impacto em GET /api/v1/dashboard (projected_cents, Waffle, Treemap)
    dash = api_client.get(
        '/api/v1/dashboard?year=2026&month=6&include_pending=true',
        headers=headers,
    )
    assert dash.status_code == 200
    dash_data = dash.json()
    assert dash_data['balance_timeline']['projected_cents'] == 500000 - 9456
    assert dash_data['expenses_by_recurrence']['installment_cents'] == 9456
    cat_names = {
        c['name']: c['total_cents'] for c in dash_data['category_ranking']
    }
    assert cat_names['Empréstimos'] == 9456

    # 3) Impacto em GET /api/v1/dashboard/balance-breakdown
    breakdown = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=6',
        headers=headers,
    )
    assert breakdown.status_code == 200
    bd = breakdown.json()
    assert bd['pending_expense_cents'] == 9456
    assert bd['projected_balance_cents'] == 500000 - 9456

    # 4) Impacto em GET /api/v1/analytics/projection (Projeção 12 meses!)
    proj = api_client.get(
        '/api/v1/analytics/projection?year=2026&month=6&months=12'
        '&include_budgets=false',
        headers=headers,
    )
    assert proj.status_code == 200
    points = proj.json()['points']
    assert len(points) == 12
    for idx in range(9):
        assert points[idx]['materialized_expense_cents'] == 9456
    for idx in range(9, 12):
        assert points[idx]['materialized_expense_cents'] == 0
    assert proj.json()['ending_balance_cents'] == 500000 - 85104

    # 5) Impacto em POST /api/v1/reports/query (categoria Empréstimos)
    rep = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-06-01',
            'date_end': '2027-03-01',
            'group_by': 'category',
            'category_ids': [special_cat.id],
        },
        headers=headers,
    )
    assert rep.status_code == 200
    rep_data = rep.json()
    assert rep_data['total_cents'] == 85104
    assert rep_data['groups'][0]['label'] == 'Empréstimos'
    assert rep_data['groups'][0]['transaction_count'] == 9

    # 6) Reutilização da categoria 'Empréstimos' (inclusive se arquivada)
    special_cat.is_archived = True
    special_cat.save(update_fields=['is_archived'])
    second_loan = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Financeira B',
            'principal_cents': 50000,
            'start_date': '2026-07-01',
            'installments_count': 1,
            'account_id': acc['id'],
        },
    )
    assert second_loan['category_id'] == special_cat.id
    assert second_loan['generated_installments_count'] == 1
    special_cat.refresh_from_db()
    assert special_cat.is_archived is False
    assert (
        Category.objects.filter(
            profile=default_profile,
            parent__isnull=True,
            type=CategoryType.EXPENSE,
            name='Empréstimos',
        ).count()
        == 1
    )


@pytest.mark.django_db
def test_lent_loan_income_installments_and_bidirectional_sync(
    api_client,
    json_request,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Nubank',
        initial_balance_cents=100000,
    )

    # Empréstimo LENT 3x com CET Anual 26,82% (equivale a 2,00% a.m.)
    created = _create_loan(
        json_request,
        headers,
        {
            'direction': 'lent',
            'counterparty_name': 'Carlos Mendes',
            'principal_cents': 300000,
            'cet_mode': 'annual',
            'interest_rate_bps': 2682,
            'start_date': '2026-06-01',
            'due_date': '2026-06-15',
            'installments_count': 3,
            'start_installment': 1,
            'account_id': acc['id'],
        },
    )
    assert created['cet_mode'] == 'annual'
    assert created['cet_annual_bps'] == 2682
    assert created['cet_monthly_bps'] == 200
    assert created['category_name'] == 'Empréstimos'
    assert created['category_icon'] == '🤝'
    income_cat = Category.objects.get(pk=created['category_id'])
    assert income_cat.type == CategoryType.INCOME

    detail_res = api_client.get(
        f'/api/v1/loans/{created["id"]}',
        headers=headers,
    )
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert len(detail['installments']) == 3
    tx1_id = detail['installments'][0]['transaction_id']
    tx2_id = detail['installments'][1]['transaction_id']
    tx3_id = detail['installments'][2]['transaction_id']
    inst_amount = detail['installments'][0]['amount_cents']
    assert detail['installments'][0]['description'] == (
        'Empréstimo · Carlos Mendes'
    )
    assert Transaction.objects.get(pk=tx1_id).type == TransactionType.INCOME

    # Projeção reflete receita parcelada nos 3 meses
    proj = api_client.get(
        '/api/v1/analytics/projection?year=2026&month=6&months=4'
        '&include_budgets=false',
        headers=headers,
    ).json()
    assert [p['materialized_income_cents'] for p in proj['points']] == [
        inst_amount,
        inst_amount,
        inst_amount,
        0,
    ]

    # 1) Efetivar parcela 1/3 via /api/v1/transactions/{id}/toggle-effective
    t1 = api_client.post(
        f'/api/v1/transactions/{tx1_id}/toggle-effective',
        data='null',
        content_type='application/json',
        headers=headers,
    )
    assert t1.status_code == 200
    assert t1.json()['is_effective'] is True

    after_t1 = api_client.get(
        f'/api/v1/loans/{created["id"]}',
        headers=headers,
    ).json()
    assert after_t1['paid_cents'] == inst_amount
    assert after_t1['remaining_cents'] == inst_amount * 2
    assert after_t1['paid_installments_count'] == 1
    assert after_t1['payments_count'] == 1
    assert after_t1['status'] == 'open'
    assert after_t1['installments'][0]['is_effective'] is True

    # 2) Efetivar parcela 2/3 via /api/v1/loans/{id}/installments/{tx}/toggle
    t2 = json_request(
        'post',
        f'/api/v1/loans/{created["id"]}/installments/{tx2_id}/toggle-effective',
        payload={'payment_date': '2026-07-12'},
        headers=headers,
    )
    assert t2.status_code == 200
    t2_data = t2.json()
    assert t2_data['paid_cents'] == inst_amount * 2
    assert t2_data['remaining_cents'] == inst_amount
    assert t2_data['paid_installments_count'] == 2
    assert t2_data['status'] == 'open'
    tx2_obj = Transaction.objects.get(pk=tx2_id)
    assert tx2_obj.is_effective is True
    assert tx2_obj.date_effective == date(2026, 7, 12)

    # 3) Tentar pagar com valor errado em POST /payments -> bloqueio claro
    bad_pay = json_request(
        'post',
        f'/api/v1/loans/{created["id"]}/payments',
        payload={'amount_cents': 1000, 'payment_date': '2026-08-15'},
        headers=headers,
    )
    assert bad_pay.status_code == 400
    assert bad_pay.json()['code'] == 'INSTALLMENT_AMOUNT_MISMATCH'

    # 4) Efetivar última parcela 3/3 via /loans/.../toggle-effective -> paid!
    t3 = api_client.post(
        f'/api/v1/loans/{created["id"]}/installments/{tx3_id}/toggle-effective',
        data='',
        content_type='application/json',
        headers=headers,
    )
    assert t3.status_code == 200
    t3_data = t3.json()
    assert t3_data['status'] == 'paid'
    assert t3_data['paid_at'] is not None
    assert t3_data['remaining_cents'] == 0
    assert t3_data['paid_cents'] == inst_amount * 3
    assert t3_data['paid_installments_count'] == 3
    assert t3_data['progress_percent'] == 100.0
    # Verifica persistência no banco (ZERO dupla contagem)
    assert Loan.objects.get(pk=created['id']).status == LoanStatus.PAID
    assert (
        Transaction.objects.filter(
            recurrence_rule_id=Loan.objects.get(
                pk=created['id']
            ).recurrence_rule_id
        ).count()
        == 3
    )

    # 5) Estornar parcela 3/3 via /transactions/{id}/toggle-effective -> open!
    revert_t3 = api_client.post(
        f'/api/v1/transactions/{tx3_id}/toggle-effective',
        data='null',
        content_type='application/json',
        headers=headers,
    )
    assert revert_t3.status_code == 200
    assert revert_t3.json()['is_effective'] is False
    reopened = api_client.get(
        f'/api/v1/loans/{created["id"]}',
        headers=headers,
    ).json()
    assert reopened['status'] == 'open'
    assert reopened['paid_at'] is None
    assert reopened['remaining_cents'] == inst_amount
    assert Loan.objects.get(pk=created['id']).status == LoanStatus.OPEN

    # 6) Efetivar parcela 3/3 via POST /payments (valor exato) sem duplicar tx
    exact_pay = json_request(
        'post',
        f'/api/v1/loans/{created["id"]}/payments',
        payload={
            'amount_cents': inst_amount,
            'payment_date': '2026-08-15',
            'transaction_id': tx3_id,
        },
        headers=headers,
    )
    assert exact_pay.status_code == 201
    ep_data = exact_pay.json()
    assert ep_data['loan']['status'] == 'paid'
    assert ep_data['loan']['paid_cents'] == inst_amount * 3
    assert ep_data['loan']['remaining_cents'] == 0
    assert ep_data['payment']['transaction_id'] == tx3_id
    assert (
        Transaction.objects.filter(
            recurrence_rule_id=Loan.objects.get(
                pk=created['id']
            ).recurrence_rule_id
        ).count()
        == 3
    )

    # Remover o LoanPayment estorna a parcela vinculada e reabre o empréstimo
    del_ep = api_client.delete(
        f'/api/v1/loans/{created["id"]}/payments/{ep_data["payment"]["id"]}',
        headers=headers,
    )
    assert del_ep.status_code == 200
    assert del_ep.json()['status'] == 'open'
    assert Transaction.objects.get(pk=tx3_id).is_effective is False

    # 7) batch-effective em /api/v1/transactions também auto-quita o empréstimo
    batch_res = json_request(
        'post',
        '/api/v1/transactions/batch-effective',
        payload={'transaction_ids': [tx3_id], 'is_effective': True},
        headers=headers,
    )
    assert batch_res.status_code == 200
    assert Loan.objects.get(pk=created['id']).status == LoanStatus.PAID

    # 8) Erros em toggle-effective (parcela inexistente)
    missing_inst = json_request(
        'post',
        f'/api/v1/loans/{created["id"]}/installments/999999/toggle-effective',
        payload={},
        headers=headers,
    )
    assert missing_inst.status_code == 404
    assert missing_inst.json()['code'] == 'INSTALLMENT_NOT_FOUND'


@pytest.mark.django_db
def test_integrated_loan_patch_cancel_delete_overdue_protect_and_n_plus_one(
    api_client,
    json_request,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    acc1 = _create_account(
        json_request,
        headers,
        'Conta 1',
        initial_balance_cents=200000,
    )
    acc2 = _create_account(
        json_request,
        headers,
        'Conta 2',
        initial_balance_cents=100000,
    )
    custom_cat = _create_category(
        json_request,
        headers,
        'Financiamento Carro',
        cat_type='expense',
    )
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)

    # Criar empréstimo integrado com parcela 1 vencida ontem -> is_overdue True
    loan = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Banco Alpha',
            'description': 'Financiamento',
            'principal_cents': 120000,
            'start_date': yesterday.isoformat(),
            'due_date': yesterday.isoformat(),
            'installments_count': 4,
            'start_installment': 1,
            'account_id': acc1['id'],
        },
    )
    assert loan['is_overdue'] is True

    # PATCH estrutural sem nenhuma parcela efetivada -> recria agenda!
    rebuilt = json_request(
        'patch',
        f'/api/v1/loans/{loan["id"]}',
        payload={
            'account_id': acc2['id'],
            'principal_cents': 150000,
            'cet_mode': 'monthly',
            'interest_rate_bps': 200,
            'installments_count': 6,
            'start_installment': 2,
            'due_date': (today + timedelta(days=10)).isoformat(),
        },
        headers=headers,
    )
    assert rebuilt.status_code == 200
    rebuilt_data = rebuilt.json()
    assert rebuilt_data['account_id'] == acc2['id']
    assert rebuilt_data['installments_count'] == 6
    assert rebuilt_data['start_installment'] == 2
    assert rebuilt_data['generated_installments_count'] == 5
    assert rebuilt_data['is_overdue'] is False

    loan_obj = Loan.objects.get(pk=loan['id'])
    rule_id = loan_obj.recurrence_rule_id
    assert rule_id is not None
    txs = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id).order_by(
            'installment_number'
        )
    )
    assert len(txs) == 5
    assert [t.installment_number for t in txs] == [2, 3, 4, 5, 6]
    assert all(t.account_id == acc2['id'] for t in txs)

    # Efetivar parcela 2/6
    eff_res = json_request(
        'post',
        f'/api/v1/loans/{loan["id"]}/installments/{txs[0].id}/toggle-effective',
        payload={},
        headers=headers,
    )
    assert eff_res.status_code == 200
    assert eff_res.json()['installments'][0]['is_effective'] is True

    # PATCH estrutural agora bloqueia com LOAN_HAS_EFFECTIVE_INSTALLMENTS
    blocked = json_request(
        'patch',
        f'/api/v1/loans/{loan["id"]}',
        payload={'principal_cents': 200000},
        headers=headers,
    )
    assert blocked.status_code == 400
    assert blocked.json()['code'] == 'LOAN_HAS_EFFECTIVE_INSTALLMENTS'

    # PATCH de metadados sincroniza apenas parcelas PENDENTES
    meta_patch = json_request(
        'patch',
        f'/api/v1/loans/{loan["id"]}',
        payload={
            'counterparty_name': 'Banco Beta',
            'description': 'Renegociado',
            'category_id': custom_cat['id'],
            'notes': 'Atualizado',
        },
        headers=headers,
    )
    assert meta_patch.status_code == 200
    assert meta_patch.json()['category_id'] == custom_cat['id']

    txs_after_meta = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id).order_by(
            'installment_number'
        )
    )
    # Parcela 2 (já efetivada) preserva histórico
    assert txs_after_meta[0].description == 'Banco Alpha — Financiamento'
    # Parcelas 3..6 (pendentes) atualizadas
    for pending_tx in txs_after_meta[1:]:
        assert pending_tx.description == 'Banco Beta — Renegociado'
        assert pending_tx.category_id == custom_cat['id']
        assert pending_tx.notes == 'Atualizado'

    # PROTECT em Account e Category vinculados ao empréstimo
    with pytest.raises(ProtectedError):
        Account.objects.get(pk=acc2['id']).delete()
    with pytest.raises(ProtectedError):
        Category.objects.get(pk=custom_cat['id']).delete()

    # Cancelamento remove APENAS parcelas pendentes e preserva a efetivada!
    cancelled = json_request(
        'post',
        f'/api/v1/loans/{loan["id"]}/status',
        payload={'status': 'cancelled'},
        headers=headers,
    )
    assert cancelled.status_code == 200
    assert cancelled.json()['status'] == 'cancelled'
    assert cancelled.json()['remaining_cents'] == 0
    remaining_txs = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id)
    )
    assert len(remaining_txs) == 1
    assert remaining_txs[0].id == txs[0].id
    assert remaining_txs[0].is_effective is True
    assert RecurrenceRule.objects.get(pk=rule_id).is_active is False

    # Bloqueio em toggle-effective de empréstimo cancelado
    cancelled_toggle = json_request(
        'post',
        f'/api/v1/loans/{loan["id"]}/installments/{txs[0].id}/toggle-effective',
        payload={},
        headers=headers,
    )
    assert cancelled_toggle.status_code == 400
    assert cancelled_toggle.json()['code'] == 'LOAN_CANCELLED'

    # Desvincular account_id via PATCH sem efetivadas limpa parcelas e regra
    detach_loan = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Desvincular Banco',
            'principal_cents': 30000,
            'start_date': today.isoformat(),
            'installments_count': 3,
            'account_id': acc1['id'],
        },
    )
    detach_rule_id = Loan.objects.get(pk=detach_loan['id']).recurrence_rule_id
    assert detach_rule_id is not None
    detached = json_request(
        'patch',
        f'/api/v1/loans/{detach_loan["id"]}',
        payload={'account_id': None},
        headers=headers,
    )
    assert detached.status_code == 200
    assert detached.json()['has_materialized_installments'] is False
    assert detached.json()['account_id'] is None
    assert not RecurrenceRule.objects.filter(pk=detach_rule_id).exists()
    assert not Transaction.objects.filter(
        recurrence_rule_id=detach_rule_id
    ).exists()

    # Toggle-effective em empréstimo sem parcelas materializadas -> 400
    legacy_toggle = json_request(
        'post',
        f'/api/v1/loans/{detach_loan["id"]}/installments/1/toggle-effective',
        payload={},
        headers=headers,
    )
    assert legacy_toggle.status_code == 400
    assert legacy_toggle.json()['code'] == 'LOAN_WITHOUT_INSTALLMENTS'

    # Marcar empréstimo integrado como 'paid' efetiva parcelas pendentes
    quick_settle = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Quitação Direta',
            'principal_cents': 20000,
            'start_date': today.isoformat(),
            'installments_count': 2,
            'account_id': acc1['id'],
        },
    )
    quick_rule_id = Loan.objects.get(pk=quick_settle['id']).recurrence_rule_id
    settled = json_request(
        'post',
        f'/api/v1/loans/{quick_settle["id"]}/status',
        payload={'status': 'paid'},
        headers=headers,
    )
    assert settled.status_code == 200
    assert settled.json()['status'] == 'paid'
    assert settled.json()['remaining_cents'] == 0
    assert (
        Transaction.objects.filter(
            recurrence_rule_id=quick_rule_id,
            is_effective=False,
        ).count()
        == 0
    )

    # DELETE de empréstimo integrado limpa parcelas e RecurrenceRule sem órfãos
    loan_to_delete = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Loja Z',
            'principal_cents': 60000,
            'start_date': today.isoformat(),
            'installments_count': 3,
            'account_id': acc1['id'],
        },
    )
    del_rule_id = Loan.objects.get(pk=loan_to_delete['id']).recurrence_rule_id
    assert del_rule_id is not None
    assert (
        Transaction.objects.filter(recurrence_rule_id=del_rule_id).count() == 3
    )

    del_res = api_client.delete(
        f'/api/v1/loans/{loan_to_delete["id"]}',
        headers=headers,
    )
    assert del_res.status_code == 204
    assert not Loan.objects.filter(pk=loan_to_delete['id']).exists()
    assert not RecurrenceRule.objects.filter(pk=del_rule_id).exists()
    assert not Transaction.objects.filter(
        recurrence_rule_id=del_rule_id
    ).exists()

    # ZERO N+1 com vários empréstimos integrados
    for idx in range(5):
        _create_loan(
            json_request,
            headers,
            {
                'direction': 'borrowed',
                'counterparty_name': f'Banco {idx}',
                'principal_cents': 40000,
                'start_date': today.isoformat(),
                'installments_count': 4,
                'account_id': acc1['id'],
            },
        )
    with CaptureQueriesContext(connection) as ctx:
        res_all = api_client.get('/api/v1/loans?status=all', headers=headers)
    assert res_all.status_code == 200
    assert len(res_all.json()['items']) >= 6
    # Auth/session + profile + 1 query Loans + 1 query Transactions (ZERO N+1)
    assert len(ctx) <= 6


@pytest.mark.django_db
def test_loans_v2_portable_backup_roundtrip_and_legacy_defaults(
    json_request,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Backup',
        initial_balance_cents=100000,
    )
    created = _create_loan(
        json_request,
        headers,
        {
            'direction': 'borrowed',
            'counterparty_name': 'Banco Backup',
            'principal_cents': 100000,
            'cet_mode': 'annual',
            'interest_rate_bps': 2682,
            'start_date': '2026-06-01',
            'due_date': '2026-06-10',
            'installments_count': 6,
            'start_installment': 2,
            'account_id': acc['id'],
        },
    )
    loan_before = Loan.objects.get(pk=created['id'])
    assert loan_before.recurrence_rule_id is not None

    # 1) Roundtrip completo preservando campos v2 e FKs
    payload = importer.export_portable_json_payload()
    importer.load_portable_payload_into_db(payload)

    reloaded = Loan.objects.get(pk=loan_before.id)
    assert reloaded.cet_mode == LoanCetMode.ANNUAL
    assert reloaded.start_installment == 2
    assert reloaded.account_id == acc['id']
    assert reloaded.category_id == loan_before.category_id
    assert reloaded.recurrence_rule_id == loan_before.recurrence_rule_id
    assert (
        Transaction.objects.filter(
            recurrence_rule_id=reloaded.recurrence_rule_id
        ).count()
        == 5
    )

    # 2) Backup legado sem colunas v2 na tabela loans usa defaults seguros
    legacy_payload = {
        'format': payload['format'],
        'schema_version': payload['schema_version'],
        'exported_at': payload['exported_at'],
        'tables': {
            **payload['tables'],
            'loans': [
                {
                    k: v
                    for k, v in row.items()
                    if k
                    not in {
                        'cet_mode',
                        'start_installment',
                        'account_id',
                        'category_id',
                        'recurrence_rule_id',
                    }
                }
                for row in payload['tables']['loans']
            ],
        },
    }
    importer.load_portable_payload_into_db(legacy_payload)
    legacy_loan = Loan.objects.get(pk=loan_before.id)
    assert legacy_loan.cet_mode == LoanCetMode.MONTHLY
    assert legacy_loan.start_installment == 1
    assert legacy_loan.account_id is None
    assert legacy_loan.category_id is None
    assert legacy_loan.recurrence_rule_id is None
