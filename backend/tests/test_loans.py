from __future__ import annotations

from datetime import date, timedelta

import pytest
from apps.accounts.models import Account
from apps.loans.admin import LoanAdmin, LoanPaymentAdmin
from apps.loans.models import Loan, LoanDirection, LoanPayment, LoanStatus
from apps.transactions.models import Transaction, TransactionType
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
