from datetime import date

import pytest
from apps.cards.models import (
    CardInvoice,
    ClosingMode,
    CreditCard,
    InvoicePayment,
    InvoiceStatus,
)
from apps.cards.services import (
    _validate_closing_config,
    compute_invoice_dates,
    resolve_invoice_period_for_purchase,
)
from apps.transactions.models import Transaction, TransactionType
from core.exceptions import DomainError
from django.db import connection
from django.test.utils import CaptureQueriesContext

# ---------------------------------------------------------------------------
# Helpers locais para compor cenários de teste (padrão AAA)
# ---------------------------------------------------------------------------


def _create_account(
    json_request,
    headers: dict[str, str],
    name: str,
    *,
    initial_balance_cents: int = 0,
    include_in_balance: bool = True,
    is_default: bool = False,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': name,
            'account_type': 'checking',
            'initial_balance_cents': initial_balance_cents,
            'include_in_balance': include_in_balance,
            'is_default': is_default,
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
        payload={'name': name, 'type': cat_type},
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_card(
    json_request,
    headers: dict[str, str],
    payload: dict,
    expected_status: int = 201,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/cards',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == expected_status, res.json()
    return res.json()


def _create_tx(
    json_request,
    headers: dict[str, str],
    payload: dict,
    expected_status: int = 201,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/transactions',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == expected_status, res.json()
    return res.json()


# ---------------------------------------------------------------------------
# 1. CRUD de Cartões, Modos de Fechamento, Arquivamento e Isolamento de Perfis
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_cards_crud_closing_modes_default_archive_and_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    p_headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    acc_nubank = _create_account(
        json_request,
        p_headers,
        'NuConta',
        initial_balance_cents=500000,
    )
    acc_mp = _create_account(
        json_request,
        p_headers,
        'Mercado Pago',
        initial_balance_cents=200000,
    )
    acc_company = _create_account(
        json_request,
        c_headers,
        'Conta PJ',
        initial_balance_cents=1000000,
    )

    # Act: listagem vazia no perfil empresa
    empty_res = api_client.get('/api/v1/cards?year=2026&month=1', **{})
    assert empty_res.status_code == 200
    assert empty_res.json()['items'] == []
    assert empty_res.json()['totals'] == {
        'total_available_limit_cents': 0,
        'total_month_expenses_cents': 0,
        'total_invoices_cents': 0,
    }

    # Act: criar Nubank (days_before_due) e Mercado Pago (fixed_day)
    nubank = _create_card(
        json_request,
        p_headers,
        {
            'name': 'Nubank',
            'brand': 'mastercard',
            'institution': 'Nubank',
            'color': '#7C3AED',
            'credit_limit_cents': 1500000,
            'default_payment_account_id': acc_nubank['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 7,
            'due_day': 17,
            'is_default': True,
        },
    )
    mp = _create_card(
        json_request,
        p_headers,
        {
            'name': 'Mercado Pago',
            'brand': 'visa',
            'institution': 'Mercado Pago',
            'color': '#0EA5E9',
            'credit_limit_cents': 210000,
            'default_payment_account_id': acc_mp['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 25,
            'due_day': 20,
            'is_default': True,
        },
    )

    # Assert: exclusividade de is_default + datas de fechamento/vencimento
    list_res = api_client.get(
        '/api/v1/cards?year=2026&month=1',
        headers=p_headers,
    )
    assert list_res.status_code == 200
    cards_data = list_res.json()
    by_id = {c['id']: c for c in cards_data['items']}

    assert by_id[mp['id']]['is_default'] is True
    assert by_id[nubank['id']]['is_default'] is False

    # Nubank Jan/2026: venc 17/01, 7 dias antes = fech 10/01
    assert by_id[nubank['id']]['invoice']['id'] is None
    assert by_id[nubank['id']]['invoice']['closing_date'] == '2026-01-10'
    assert by_id[nubank['id']]['invoice']['due_date'] == '2026-01-17'
    assert by_id[nubank['id']]['invoice']['status'] == 'open'
    assert by_id[nubank['id']]['available_limit_cents'] == 1500000

    # Mercado Pago Jan/2026: closing_day=25 >= due_day=20 -> fecha 25/12/2025
    assert by_id[mp['id']]['invoice']['id'] is None
    assert by_id[mp['id']]['invoice']['closing_date'] == '2025-12-25'
    assert by_id[mp['id']]['invoice']['due_date'] == '2026-01-20'
    assert by_id[mp['id']]['available_limit_cents'] == 210000

    # Totais consolidados
    assert cards_data['totals']['total_available_limit_cents'] == 1710000
    assert cards_data['totals']['total_month_expenses_cents'] == 0
    assert cards_data['totals']['total_invoices_cents'] == 0

    # Act: PATCH atualizando dados, conta padrão, modo de fechamento e default
    patch_res = json_request(
        'patch',
        f'/api/v1/cards/{nubank["id"]}',
        payload={
            'name': 'Nubank Ultravioleta',
            'brand': 'mastercard',
            'institution': 'Nu Pagamentos',
            'icon': 'sparkles',
            'color': '#5B21B6',
            'credit_limit_cents': 2000000,
            'default_payment_account_id': acc_mp['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 17,
            'is_default': True,
        },
        headers=p_headers,
    )
    assert patch_res.status_code == 200, patch_res.json()
    patched = patch_res.json()
    assert patched['name'] == 'Nubank Ultravioleta'
    assert patched['credit_limit_cents'] == 2000000
    assert patched['default_payment_account_id'] == acc_mp['id']
    assert patched['closing_mode'] == 'fixed_day'
    assert patched['closing_day'] == 10
    assert patched['closing_days_before_due'] is None
    assert patched['is_default'] is True
    assert CreditCard.objects.get(pk=mp['id']).is_default is False

    # Desmarcar is_default explicitamente
    unset_default_res = json_request(
        'patch',
        f'/api/v1/cards/{nubank["id"]}',
        payload={'is_default': False},
        headers=p_headers,
    )
    assert unset_default_res.status_code == 200
    assert unset_default_res.json()['is_default'] is False

    # Voltar para is_default=True e testar arquivamento
    json_request(
        'patch',
        f'/api/v1/cards/{nubank["id"]}',
        payload={'is_default': True},
        headers=p_headers,
    )
    arch_res = json_request(
        'post',
        f'/api/v1/cards/{nubank["id"]}/archive',
        headers=p_headers,
    )
    assert arch_res.status_code == 200
    assert arch_res.json()['is_archived'] is True
    assert arch_res.json()['is_default'] is False

    # Não pode marcar cartão arquivado como padrão
    arch_default_res = json_request(
        'patch',
        f'/api/v1/cards/{nubank["id"]}',
        payload={'is_default': True},
        headers=p_headers,
    )
    assert arch_default_res.status_code == 400
    assert arch_default_res.json()['code'] == 'ARCHIVED_CARD_DEFAULT'

    # Oculto por padrão, visível com include_archived=true
    active_list = api_client.get(
        '/api/v1/cards?year=2026&month=1',
        headers=p_headers,
    ).json()
    assert [c['id'] for c in active_list['items']] == [mp['id']]

    all_list = api_client.get(
        '/api/v1/cards?year=2026&month=1&include_archived=true',
        headers=p_headers,
    ).json()
    assert {c['id'] for c in all_list['items']} == {nubank['id'], mp['id']}

    # Desarquivar
    unarch_res = json_request(
        'post',
        f'/api/v1/cards/{nubank["id"]}/archive',
        headers=p_headers,
    )
    assert unarch_res.status_code == 200
    assert unarch_res.json()['is_archived'] is False

    # Isolamento estrito entre perfis via X-Profile-Id
    pj_card = _create_card(
        json_request,
        c_headers,
        {
            'name': 'Mercado Pago',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc_company['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 5,
            'due_day': 15,
        },
    )
    assert pj_card['name'] == 'Mercado Pago'

    # Conta de outro perfil não pode ser vinculada
    cross_acc_res = _create_card(
        json_request,
        p_headers,
        {
            'name': 'Cartão Cruzado',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc_company['id'],
            'due_day': 10,
        },
        expected_status=404,
    )
    assert cross_acc_res['code'] == 'ACCOUNT_NOT_FOUND'

    # Perfil Pessoal não acessa/edita/arquiva cartão do perfil Empresa
    assert (
        json_request(
            'patch',
            f'/api/v1/cards/{pj_card["id"]}',
            payload={'name': 'Hack'},
            headers=p_headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'post',
            f'/api/v1/cards/{pj_card["id"]}/archive',
            headers=p_headers,
        ).status_code
        == 404
    )
    assert (
        api_client.get(
            f'/api/v1/cards/{pj_card["id"]}/invoices/2026/1',
            headers=p_headers,
        ).status_code
        == 404
    )


@pytest.mark.django_db
def test_cards_validations_duplicate_name_closing_mode_and_short_months(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Validação')
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Inter Black',
            'credit_limit_cents': 300000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 31,
            'due_day': 31,
        },
    )

    # Act & Assert: nome duplicado case-insensitive -> 409
    dup_res = _create_card(
        json_request,
        headers,
        {
            'name': 'inter black',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'due_day': 10,
        },
        expected_status=409,
    )
    assert dup_res['code'] == 'DUPLICATE_CARD_NAME'

    # Nome vazio / longo demais -> 400
    empty_name = _create_card(
        json_request,
        headers,
        {
            'name': '   ',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'due_day': 10,
        },
        expected_status=400,
    )
    assert empty_name['code'] == 'INVALID_CARD_NAME'

    long_name = _create_card(
        json_request,
        headers,
        {
            'name': 'X' * 101,
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'due_day': 10,
        },
        expected_status=400,
    )
    assert long_name['code'] == 'INVALID_CARD_NAME'

    # Limite negativo e instituição > 40 chars -> 400
    neg_limit = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Negativo',
            'credit_limit_cents': -1,
            'default_payment_account_id': acc['id'],
            'due_day': 10,
        },
        expected_status=400,
    )
    assert neg_limit['code'] == 'INVALID_CREDIT_LIMIT'

    long_inst = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Inst',
            'institution': 'I' * 41,
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'due_day': 10,
        },
        expected_status=400,
    )
    assert long_inst['code'] == 'INVALID_INSTITUTION'

    # closing_mode inválido: HTTP Pydantic -> 422; service -> 400
    bad_mode_http = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Modo Ruim',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'invalid_mode',
            'due_day': 10,
        },
        expected_status=422,
    )
    assert 'detail' in bad_mode_http

    with pytest.raises(DomainError) as exc_mode:
        _validate_closing_config('invalid_mode', 7, None, 10)
    assert exc_mode.value.status_code == 400
    assert exc_mode.value.code == 'INVALID_CLOSING_MODE'

    # Coerência de closing_mode via HTTP -> 400
    bad_fixed = _create_card(
        json_request,
        headers,
        {
            'name': 'Fixed Sem Dia',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': None,
            'due_day': 15,
        },
        expected_status=400,
    )
    assert bad_fixed['code'] == 'INVALID_CLOSING_DAY'

    bad_days = _create_card(
        json_request,
        headers,
        {
            'name': 'Days Inválido',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 29,
            'due_day': 15,
        },
        expected_status=400,
    )
    assert bad_days['code'] == 'INVALID_CLOSING_DAYS'

    bad_due = _create_card(
        json_request,
        headers,
        {
            'name': 'Due Inválido',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'due_day': 32,
        },
        expected_status=400,
    )
    assert bad_due['code'] == 'INVALID_DUE_DAY'

    # PATCH validações (ícone/cor vazios, limite negativo, instituição longa)
    assert (
        json_request(
            'patch',
            f'/api/v1/cards/{card["id"]}',
            payload={'icon': '  '},
            headers=headers,
        ).json()['code']
        == 'INVALID_CARD_ICON'
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/cards/{card["id"]}',
            payload={'color': '  '},
            headers=headers,
        ).json()['code']
        == 'INVALID_CARD_COLOR'
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/cards/{card["id"]}',
            payload={'credit_limit_cents': -50},
            headers=headers,
        ).json()['code']
        == 'INVALID_CREDIT_LIMIT'
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/cards/{card["id"]}',
            payload={'institution': 'B' * 41},
            headers=headers,
        ).json()['code']
        == 'INVALID_INSTITUTION'
    )

    # Período inválido -> 400
    bad_period = api_client.get(
        '/api/v1/cards?year=1999&month=13',
        headers=headers,
    )
    assert bad_period.status_code == 400
    assert bad_period.json()['code'] == 'INVALID_PERIOD'

    # Ajuste de meses curtos (Fev/2026 com due_day=31 e closing_day=31)
    card_obj = CreditCard.objects.get(pk=card['id'])
    closing_feb, due_feb = compute_invoice_dates(card_obj, 2026, 2)
    assert closing_feb == date(2026, 1, 31)
    assert due_feb == date(2026, 2, 28)
    assert str(card_obj) == 'Inter Black'


# ---------------------------------------------------------------------------
# 2. Regra de Corte no Dia Exato do Fechamento (Ambos os Modos + Virada de Ano)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_invoice_cutoff_exact_closing_day_both_modes_and_year_rollover(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Corte',
        initial_balance_cents=500000,
    )
    cat = _create_category(json_request, headers, 'Compras Gerais')

    # Modo 1: days_before_due (venc. 17, 7 dias antes -> fech. 2026-01-10)
    card_days = _create_card(
        json_request,
        headers,
        {
            'name': 'Nubank Corte',
            'credit_limit_cents': 1500000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 7,
            'due_day': 17,
        },
    )

    # Modo 2: fixed_day virada de ano (closing_day=25, due_day=20)
    card_fixed = _create_card(
        json_request,
        headers,
        {
            'name': 'Mercado Pago Corte',
            'credit_limit_cents': 210000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 25,
            'due_day': 20,
        },
    )

    # Act: compras 1 dia antes vs no dia exato do fechamento (days_before_due)
    tx_before_days = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra 1 dia antes Nubank',
            'amount_cents': 10000,
            'date_transaction': '2026-01-09',
            'credit_card_id': card_days['id'],
            'category_id': cat['id'],
        },
    )
    tx_exact_days = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra dia exato fechamento Nubank',
            'amount_cents': 20000,
            'date_transaction': '2026-01-10',
            'credit_card_id': card_days['id'],
            'category_id': cat['id'],
        },
    )

    # Act: compras 1 dia antes vs no dia exato (fixed_day + virada de ano)
    tx_before_fixed = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra 24/12 Mercado Pago',
            'amount_cents': 30000,
            'date_transaction': '2025-12-24',
            'credit_card_id': card_fixed['id'],
            'category_id': cat['id'],
        },
    )
    tx_exact_fixed = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra 25/12 Mercado Pago',
            'amount_cents': 40000,
            'date_transaction': '2025-12-25',
            'credit_card_id': card_fixed['id'],
            'category_id': cat['id'],
        },
    )

    # Assert: days_before_due
    assert tx_before_days['date_due'] == '2026-01-17'
    assert tx_exact_days['date_due'] == '2026-02-17'
    assert tx_before_days['invoice_id'] != tx_exact_days['invoice_id']

    inv_days_jan = api_client.get(
        f'/api/v1/cards/{card_days["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    inv_days_feb = api_client.get(
        f'/api/v1/cards/{card_days["id"]}/invoices/2026/2',
        headers=headers,
    ).json()
    assert inv_days_jan['summary']['closing_date'] == '2026-01-10'
    assert inv_days_jan['summary']['due_date'] == '2026-01-17'
    assert inv_days_jan['summary']['gross_cents'] == 10000
    assert [t['id'] for t in inv_days_jan['transactions']] == [
        tx_before_days['id']
    ]
    assert inv_days_feb['summary']['closing_date'] == '2026-02-10'
    assert inv_days_feb['summary']['due_date'] == '2026-02-17'
    assert inv_days_feb['summary']['gross_cents'] == 20000
    assert [t['id'] for t in inv_days_feb['transactions']] == [
        tx_exact_days['id']
    ]

    # Assert: fixed_day com virada de ano
    assert tx_before_fixed['date_due'] == '2026-01-20'
    assert tx_exact_fixed['date_due'] == '2026-02-20'
    assert tx_before_fixed['invoice_id'] != tx_exact_fixed['invoice_id']

    inv_fixed_jan = api_client.get(
        f'/api/v1/cards/{card_fixed["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    inv_fixed_feb = api_client.get(
        f'/api/v1/cards/{card_fixed["id"]}/invoices/2026/2',
        headers=headers,
    ).json()
    assert inv_fixed_jan['summary']['closing_date'] == '2025-12-25'
    assert inv_fixed_jan['summary']['due_date'] == '2026-01-20'
    assert inv_fixed_jan['summary']['gross_cents'] == 30000
    assert [t['id'] for t in inv_fixed_jan['transactions']] == [
        tx_before_fixed['id']
    ]
    assert inv_fixed_feb['summary']['closing_date'] == '2026-01-25'
    assert inv_fixed_feb['summary']['due_date'] == '2026-02-20'
    assert inv_fixed_feb['summary']['gross_cents'] == 40000
    assert [t['id'] for t in inv_fixed_feb['transactions']] == [
        tx_exact_fixed['id']
    ]

    # Verificação direta do helper de resolução de período
    card_fixed_obj = CreditCard.objects.get(pk=card_fixed['id'])
    assert resolve_invoice_period_for_purchase(
        card_fixed_obj, date(2025, 12, 24)
    ) == (2026, 1)
    assert resolve_invoice_period_for_purchase(
        card_fixed_obj, date(2025, 12, 25)
    ) == (2026, 2)


# ---------------------------------------------------------------------------
# 3. Parcelamento 4x + Limite Em Aberto/Negativo + Despesa Fixa + Estorno
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_card_installments_negative_limit_fixed_materialization_and_refund(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta MP',
        initial_balance_cents=500000,
    )
    cat_exp = _create_category(
        json_request, headers, 'Eletrônicos', cat_type='expense'
    )
    cat_inc = _create_category(
        json_request, headers, 'Estornos', cat_type='income'
    )

    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Limite 2100',
            'credit_limit_cents': 210000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 7,
            'due_day': 17,
        },
    )

    # Act: compra parcelada 4x de 55000 (total 220000 > limite 210000)
    first_inst = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Notebook 4x',
            'amount_cents': 55000,
            'date_transaction': '2026-01-05',
            'credit_card_id': card['id'],
            'category_id': cat_exp['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'frequency': 'monthly',
                'interval_count': 1,
                'total_installments': 4,
                'start_installment': 1,
                'amount_mode': 'per_installment',
            },
        },
    )

    # Assert: 4 parcelas alocadas em Jan, Fev, Mar, Abr 2026
    assert first_inst['installment_number'] == 1
    assert first_inst['installment_total'] == 4
    assert first_inst['date_due'] == '2026-01-17'

    for month in (1, 2, 3, 4):
        inv_detail = api_client.get(
            f'/api/v1/cards/{card["id"]}/invoices/2026/{month}',
            headers=headers,
        ).json()
        assert inv_detail['summary']['gross_cents'] == 55000
        assert inv_detail['summary']['net_due_cents'] == 55000
        assert len(inv_detail['transactions']) == 1
        assert inv_detail['transactions'][0]['installment_number'] == month

    # Verificar métricas em GET /api/v1/cards?year=2026&month=1
    overview_res = api_client.get(
        '/api/v1/cards?year=2026&month=1',
        headers=headers,
    )
    assert overview_res.status_code == 200
    overview = overview_res.json()
    card_item = overview['items'][0]
    assert card_item['open_amount_cents'] == 220000
    assert card_item['available_limit_cents'] == -10000
    assert card_item['current_invoice_open_cents'] == 55000
    assert card_item['other_invoices_open_cents'] == 165000
    assert overview['totals']['total_available_limit_cents'] == -10000
    assert overview['totals']['total_month_expenses_cents'] == 55000
    assert overview['totals']['total_invoices_cents'] == 55000

    # Act: estorno (type='income') no cartão reduzindo net_due_cents de Jan
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Estorno parcial loja',
            'amount_cents': 15000,
            'date_transaction': '2026-01-06',
            'credit_card_id': card['id'],
            'category_id': cat_inc['id'],
        },
    )

    jan_after_refund = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    assert jan_after_refund['summary']['gross_cents'] == 55000
    assert jan_after_refund['summary']['refunds_cents'] == 15000
    assert jan_after_refund['summary']['net_due_cents'] == 40000
    assert jan_after_refund['summary']['remaining_cents'] == 40000

    overview_after_refund = api_client.get(
        '/api/v1/cards?year=2026&month=1',
        headers=headers,
    ).json()['items'][0]
    assert overview_after_refund['open_amount_cents'] == 205000
    assert overview_after_refund['available_limit_cents'] == 5000
    assert overview_after_refund['current_invoice_open_cents'] == 40000
    assert overview_after_refund['other_invoices_open_cents'] == 165000

    # Act: despesa fixa no cartão materializada ao navegar para mês futuro
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Streaming Mensal',
            'amount_cents': 4500,
            'date_transaction': '2026-01-04',
            'credit_card_id': card['id'],
            'category_id': cat_exp['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )

    # Navegar para Mar/2026 via endpoint de faturas deve materializar Fev e Mar
    mar_detail = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/3',
        headers=headers,
    ).json()
    assert mar_detail['summary']['gross_cents'] == 59500
    assert mar_detail['summary']['net_due_cents'] == 59500
    mar_descs = {t['description'] for t in mar_detail['transactions']}
    assert mar_descs == {'Notebook 4x', 'Streaming Mensal'}

    feb_detail = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/2',
        headers=headers,
    ).json()
    assert feb_detail['summary']['gross_cents'] == 59500
    assert {t['description'] for t in feb_detail['transactions']} == {
        'Notebook 4x',
        'Streaming Mensal',
    }


# ---------------------------------------------------------------------------
# 4. Pagamentos Parciais (Múltiplas Contas) + Excedente + Reabrir Fatura
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_partial_payments_multi_account_carryover_credit_and_reopen(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc_a = _create_account(
        json_request,
        headers,
        'Conta A',
        initial_balance_cents=200000,
    )
    acc_b = _create_account(
        json_request,
        headers,
        'Conta B',
        initial_balance_cents=300000,
    )
    cat = _create_category(json_request, headers, 'Mercado')

    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Nubank Pagamentos',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc_a['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 7,
            'due_day': 17,
        },
    )

    # Fatura Jan/2026: R$ 1.000,00 (100000) | Fev/2026: R$ 500,00 (50000)
    tx_jan = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra Jan',
            'amount_cents': 100000,
            'date_transaction': '2026-01-05',
            'credit_card_id': card['id'],
            'category_id': cat['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra Fev',
            'amount_cents': 50000,
            'date_transaction': '2026-01-15',
            'credit_card_id': card['id'],
            'category_id': cat['id'],
        },
    )
    jan_invoice_id = tx_jan['invoice_id']

    # Validação: valor <= 0 retorna 400
    bad_pay = json_request(
        'post',
        f'/api/v1/cards/invoices/{jan_invoice_id}/payments',
        payload={
            'account_id': acc_a['id'],
            'amount_cents': 0,
            'payment_date': '2026-01-10',
        },
        headers=headers,
    )
    assert bad_pay.status_code == 400
    assert bad_pay.json()['code'] == 'INVALID_PAYMENT_AMOUNT'

    # Act 1: Pagamento parcial 1 de 40000 pela Conta A
    pay1_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{jan_invoice_id}/payments',
        payload={
            'account_id': acc_a['id'],
            'amount_cents': 40000,
            'payment_date': '2026-01-10',
            'notes': 'Parcela 1 via Conta A',
        },
        headers=headers,
    )
    assert pay1_res.status_code == 200, pay1_res.json()
    pay1 = pay1_res.json()

    # Assert 1: status partially_paid e saldo Conta A reduzido em 40000
    assert pay1['summary']['status'] == InvoiceStatus.PARTIALLY_PAID
    assert pay1['summary']['paid_cents'] == 40000
    assert pay1['summary']['remaining_cents'] == 60000
    assert pay1['transactions'][0]['is_effective'] is False

    acc_a_after_p1 = api_client.get(
        f'/api/v1/accounts/{acc_a["id"]}?year=2026&month=1',
        headers=headers,
    ).json()
    assert acc_a_after_p1['current_balance_cents'] == 160000

    # Act 2: Pagamento parcial 2 (excedente!) de 80000 pela Conta B
    pay2_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{jan_invoice_id}/payments',
        payload={
            'account_id': acc_b['id'],
            'amount_cents': 80000,
            'payment_date': '2026-01-12',
            'notes': 'Quitação + excedente via Conta B',
        },
        headers=headers,
    )
    assert pay2_res.status_code == 200, pay2_res.json()
    pay2 = pay2_res.json()

    # Assert 2: Jan vira paid, itens efetivados, Conta B reduzida em 80000,
    # Fev recebe carryover_credit_cents == 20000
    assert pay2['summary']['status'] == InvoiceStatus.PAID
    assert pay2['summary']['paid_cents'] == 120000
    assert pay2['summary']['remaining_cents'] == 0
    assert pay2['transactions'][0]['is_effective'] is True
    assert pay2['transactions'][0]['date_effective'] == '2026-01-12'
    assert len(pay2['payments']) == 2
    assert {p['account_name'] for p in pay2['payments']} == {
        'Conta A',
        'Conta B',
    }

    # Verificar __str__ de CardInvoice e InvoicePayment
    jan_inv_obj = CardInvoice.objects.get(pk=jan_invoice_id)
    assert '01/2026' in str(jan_inv_obj)
    first_payment_obj = InvoicePayment.objects.filter(
        invoice_id=jan_invoice_id
    ).first()
    assert first_payment_obj is not None
    assert str(jan_invoice_id) in str(first_payment_obj)

    acc_b_after_p2 = api_client.get(
        f'/api/v1/accounts/{acc_b["id"]}?year=2026&month=1',
        headers=headers,
    ).json()
    assert acc_b_after_p2['current_balance_cents'] == 220000

    feb_after_p2 = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/2',
        headers=headers,
    ).json()
    assert feb_after_p2['summary']['carryover_credit_cents'] == 20000
    assert feb_after_p2['summary']['net_due_cents'] == 30000
    assert feb_after_p2['summary']['remaining_cents'] == 30000

    # Act 3: Reabrir Fatura Jan/2026
    reopen_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{jan_invoice_id}/reopen',
        headers=headers,
    )
    assert reopen_res.status_code == 200, reopen_res.json()
    reopened = reopen_res.json()

    # Assert 3: estorno atômico completo
    assert reopened['summary']['status'] == InvoiceStatus.OPEN
    assert reopened['summary']['paid_cents'] == 0
    assert reopened['summary']['remaining_cents'] == 100000
    assert reopened['payments'] == []
    assert reopened['transactions'][0]['is_effective'] is False
    assert reopened['transactions'][0]['date_effective'] is None

    assert (
        InvoicePayment.objects.filter(invoice_id=jan_invoice_id).count() == 0
    )
    assert (
        Transaction.objects.filter(
            invoice_id=jan_invoice_id,
            type=TransactionType.INVOICE_PAYMENT,
        ).count()
        == 0
    )

    acc_a_restored = api_client.get(
        f'/api/v1/accounts/{acc_a["id"]}?year=2026&month=1',
        headers=headers,
    ).json()
    acc_b_restored = api_client.get(
        f'/api/v1/accounts/{acc_b["id"]}?year=2026&month=1',
        headers=headers,
    ).json()
    assert acc_a_restored['current_balance_cents'] == 200000
    assert acc_b_restored['current_balance_cents'] == 300000

    feb_after_reopen = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/2',
        headers=headers,
    ).json()
    assert feb_after_reopen['summary']['carryover_credit_cents'] == 0
    assert feb_after_reopen['summary']['net_due_cents'] == 50000
    assert feb_after_reopen['summary']['remaining_cents'] == 50000

    # Extra: excedente cobrindo 100% da fatura seguinte (auto-quitação por
    # carryover_credit_cents) + reversão ao reabrir
    big_pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{jan_invoice_id}/payments',
        payload={
            'account_id': acc_b['id'],
            'amount_cents': 150000,
            'payment_date': '2026-01-15',
        },
        headers=headers,
    )
    assert big_pay_res.status_code == 200
    feb_covered = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/2',
        headers=headers,
    ).json()
    assert feb_covered['summary']['carryover_credit_cents'] == 50000
    assert feb_covered['summary']['net_due_cents'] == 0
    assert feb_covered['summary']['status'] == InvoiceStatus.PAID
    assert feb_covered['transactions'][0]['is_effective'] is True

    json_request(
        'post',
        f'/api/v1/cards/invoices/{jan_invoice_id}/reopen',
        headers=headers,
    )
    feb_reverted = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/2',
        headers=headers,
    ).json()
    assert feb_reverted['summary']['carryover_credit_cents'] == 0
    assert feb_reverted['summary']['net_due_cents'] == 50000
    assert feb_reverted['transactions'][0]['is_effective'] is False


# ---------------------------------------------------------------------------
# 5. Integridade Contábil: Zero Dupla Contagem & Zero Dupla Dedução + Locks
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_accounting_integrity_zero_double_deduction_double_count_and_locks(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    itau = _create_account(
        json_request,
        headers,
        'Itaú',
        initial_balance_cents=500000,
    )
    cat = _create_category(json_request, headers, 'Supermercado Teste')

    card_itau = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Itaú',
            'credit_limit_cents': 1000000,
            'default_payment_account_id': itau['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 7,
            'due_day': 10,
        },
    )

    purchase = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Supermercado Itaú',
            'amount_cents': 100000,
            'date_transaction': '2026-01-02',
            'credit_card_id': card_itau['id'],
            'category_id': cat['id'],
        },
    )
    assert purchase['date_due'] == '2026-01-10'
    invoice_id = purchase['invoice_id']

    # Assert 1: Antes do pagamento -> atual 500000, previsto 400000
    accs_before = api_client.get(
        '/api/v1/accounts?year=2026&month=1',
        headers=headers,
    ).json()
    itau_before = next(
        a for a in accs_before['items'] if a['id'] == itau['id']
    )
    assert itau_before['current_balance_cents'] == 500000
    assert itau_before['projected_balance_cents'] == 400000
    assert itau_before['expense_cents'] == 0

    # Act 2: Pagamento parcial de 40000 pelo Itaú
    pay1 = json_request(
        'post',
        f'/api/v1/cards/invoices/{invoice_id}/payments',
        payload={
            'account_id': itau['id'],
            'amount_cents': 40000,
            'payment_date': '2026-01-08',
        },
        headers=headers,
    ).json()
    payment1_tx_id = pay1['payments'][0]['transaction_id']

    # Assert 2: Após parcial -> atual 460000, previsto 400000 (ZERO dupla
    # dedução!) e expense_cents == 0
    accs_partial = api_client.get(
        '/api/v1/accounts?year=2026&month=1',
        headers=headers,
    ).json()
    itau_partial = next(
        a for a in accs_partial['items'] if a['id'] == itau['id']
    )
    assert itau_partial['current_balance_cents'] == 460000
    assert itau_partial['projected_balance_cents'] == 400000
    assert itau_partial['expense_cents'] == 0
    assert accs_partial['totals']['expense_effective_cents'] == 0

    # Act 3: Quitação dos 60000 restantes pelo Itaú
    pay2_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{invoice_id}/payments',
        payload={
            'account_id': itau['id'],
            'amount_cents': 60000,
            'payment_date': '2026-01-10',
        },
        headers=headers,
    )
    assert pay2_res.status_code == 200
    assert pay2_res.json()['summary']['status'] == InvoiceStatus.PAID

    # Assert 3: Após quitação -> atual 400000, previsto 400000, expense_cents 0
    accs_paid = api_client.get(
        '/api/v1/accounts?year=2026&month=1',
        headers=headers,
    ).json()
    itau_paid = next(a for a in accs_paid['items'] if a['id'] == itau['id'])
    assert itau_paid['current_balance_cents'] == 400000
    assert itau_paid['projected_balance_cents'] == 400000
    assert itau_paid['expense_cents'] == 0
    assert accs_paid['totals']['expense_effective_cents'] == 0

    # Assert 4: No extrato /api/v1/transactions, invoice_payment NÃO entra em
    # expense_effective_cents (somente a compra original de 100000!)
    tx_list = api_client.get(
        '/api/v1/transactions?year=2026&month=1',
        headers=headers,
    ).json()
    assert tx_list['summary']['expense_effective_cents'] == 100000
    assert tx_list['summary']['expense_pending_cents'] == 0

    # Assert 5: Bloqueios de integridade contábil
    # 5a) Editar ou excluir invoice_payment -> 400 INVOICE_PAYMENT_LOCKED
    patch_inv_pay = json_request(
        'patch',
        f'/api/v1/transactions/{payment1_tx_id}',
        payload={'amount_cents': 1000},
        headers=headers,
    )
    assert patch_inv_pay.status_code == 400
    assert patch_inv_pay.json()['code'] == 'INVOICE_PAYMENT_LOCKED'

    del_inv_pay = api_client.delete(
        f'/api/v1/transactions/{payment1_tx_id}',
        headers=headers,
    )
    assert del_inv_pay.status_code == 400
    assert del_inv_pay.json()['code'] == 'INVOICE_PAYMENT_LOCKED'

    # 5b) Editar ou excluir item de fatura paid -> 400 INVOICE_ALREADY_PAID
    patch_paid_item = json_request(
        'patch',
        f'/api/v1/transactions/{purchase["id"]}',
        payload={'amount_cents': 99999},
        headers=headers,
    )
    assert patch_paid_item.status_code == 400
    assert patch_paid_item.json()['code'] == 'INVOICE_ALREADY_PAID'

    del_paid_item = api_client.delete(
        f'/api/v1/transactions/{purchase["id"]}',
        headers=headers,
    )
    assert del_paid_item.status_code == 400
    assert del_paid_item.json()['code'] == 'INVOICE_ALREADY_PAID'

    # 5c) toggle-effective em item de cartão ou invoice_payment ->
    # 400 CARD_EFFECTIVE_MANAGED_BY_INVOICE
    toggle_card_tx = json_request(
        'post',
        f'/api/v1/transactions/{purchase["id"]}/toggle-effective',
        payload={'is_effective': False},
        headers=headers,
    )
    assert toggle_card_tx.status_code == 400
    assert toggle_card_tx.json()['code'] == 'CARD_EFFECTIVE_MANAGED_BY_INVOICE'

    toggle_pay_tx = json_request(
        'post',
        f'/api/v1/transactions/{payment1_tx_id}/toggle-effective',
        payload={'is_effective': False},
        headers=headers,
    )
    assert toggle_pay_tx.status_code == 400
    assert toggle_pay_tx.json()['code'] == 'CARD_EFFECTIVE_MANAGED_BY_INVOICE'

    # 5d) Após reabrir a fatura, o item de cartão volta a poder ser editado
    reopen_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{invoice_id}/reopen',
        headers=headers,
    )
    assert reopen_res.status_code == 200
    edit_after_reopen = json_request(
        'patch',
        f'/api/v1/transactions/{purchase["id"]}',
        payload={'amount_cents': 120000},
        headers=headers,
    )
    assert edit_after_reopen.status_code == 200
    assert edit_after_reopen.json()['amount_cents'] == 120000

    # toggle-effective continua bloqueado mesmo em fatura aberta
    toggle_open_card = json_request(
        'post',
        f'/api/v1/transactions/{purchase["id"]}/toggle-effective',
        payload={'is_effective': True},
        headers=headers,
    )
    assert toggle_open_card.status_code == 400
    assert (
        toggle_open_card.json()['code'] == 'CARD_EFFECTIVE_MANAGED_BY_INVOICE'
    )


# ---------------------------------------------------------------------------
# 6. Fechamento Manual + Filtros de Cartão no Extrato + Zero N+1
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_manual_close_invoice_transaction_card_filters_and_no_n_plus_one(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange: usar competência futura (2028/01) para garantir status inicial
    # 'open' independentemente da data corrente do sistema
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Filtros',
        initial_balance_cents=800000,
    )
    cat = _create_category(json_request, headers, 'Serviços')

    card1 = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Alpha',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'days_before_due',
            'closing_days_before_due': 7,
            'due_day': 20,
        },
    )
    card2 = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Beta',
            'credit_limit_cents': 400000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )

    # Fatura virtual (sem lançamentos ainda)
    virtual_detail = api_client.get(
        f'/api/v1/cards/{card1["id"]}/invoices/2028/1',
        headers=headers,
    )
    assert virtual_detail.status_code == 200
    assert virtual_detail.json()['summary']['id'] is None
    assert virtual_detail.json()['summary']['status'] == InvoiceStatus.OPEN
    assert virtual_detail.json()['transactions'] == []
    assert virtual_detail.json()['payments'] == []

    # Lançamentos: 1 no Cartão Alpha, 1 no Cartão Beta, 1 no débito em conta
    tx_c1 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Hospedagem Alpha',
            'amount_cents': 35000,
            'date_transaction': '2028-01-05',
            'credit_card_id': card1['id'],
            'category_id': cat['id'],
        },
    )
    tx_c2 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Domínio Beta',
            'amount_cents': 15000,
            'date_transaction': '2028-01-06',
            'credit_card_id': card2['id'],
            'category_id': cat['id'],
        },
    )
    tx_debit = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Conta de Luz Débito',
            'amount_cents': 25000,
            'date_transaction': '2028-01-10',
            'date_due': '2028-01-20',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
        },
    )
    inv1_id = tx_c1['invoice_id']
    inv2_id = tx_c2['invoice_id']

    # Act 1: Fechamento manual de fatura aberta
    before_close = api_client.get(
        f'/api/v1/cards/{card1["id"]}/invoices/2028/1',
        headers=headers,
    ).json()
    assert before_close['summary']['status'] == InvoiceStatus.OPEN

    close_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv1_id}/close',
        headers=headers,
    )
    assert close_res.status_code == 200, close_res.json()
    assert close_res.json()['summary']['status'] == InvoiceStatus.CLOSED

    # Quitar fatura e tentar fechar novamente -> 400 INVOICE_ALREADY_PAID
    json_request(
        'post',
        f'/api/v1/cards/invoices/{inv1_id}/payments',
        payload={
            'account_id': acc['id'],
            'amount_cents': 35000,
            'payment_date': '2028-01-18',
        },
        headers=headers,
    )
    close_paid_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv1_id}/close',
        headers=headers,
    )
    assert close_paid_res.status_code == 400
    assert close_paid_res.json()['code'] == 'INVOICE_ALREADY_PAID'

    # Fatura inexistente em close / reopen / payments -> 404
    assert (
        json_request(
            'post',
            '/api/v1/cards/invoices/999999/close',
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'post',
            '/api/v1/cards/invoices/999999/reopen',
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'post',
            '/api/v1/cards/invoices/999999/payments',
            payload={
                'account_id': acc['id'],
                'amount_cents': 1000,
                'payment_date': '2028-01-18',
            },
            headers=headers,
        ).status_code
        == 404
    )

    # Act 2: Filtros de cartão em GET /api/v1/transactions
    by_card1 = api_client.get(
        f'/api/v1/transactions?year=2028&month=1&credit_card_id={card1["id"]}',
        headers=headers,
    ).json()
    assert [t['id'] for t in by_card1['items']] == [tx_c1['id']]
    assert by_card1['items'][0]['credit_card_name'] == 'Cartão Alpha'

    by_inv2 = api_client.get(
        f'/api/v1/transactions?year=2028&month=1&invoice_id={inv2_id}',
        headers=headers,
    ).json()
    assert [t['id'] for t in by_inv2['items']] == [tx_c2['id']]

    by_inv1_card1 = api_client.get(
        f'/api/v1/transactions?year=2028&month=1'
        f'&invoice_id={inv1_id}&credit_card_id={card1["id"]}',
        headers=headers,
    ).json()
    assert [t['id'] for t in by_inv1_card1['items']] == [tx_c1['id']]

    debit_only = api_client.get(
        '/api/v1/transactions?year=2028&month=1&debit_only=true',
        headers=headers,
    ).json()
    debit_ids = {t['id'] for t in debit_only['items']}
    assert tx_debit['id'] in debit_ids
    assert tx_c1['id'] not in debit_ids
    assert tx_c2['id'] not in debit_ids
    assert all(t['credit_card_id'] is None for t in debit_only['items'])

    # Busca textual pelo nome do cartão (Alpha aparece na compra e no
    # invoice_payment; Beta aparece apenas na compra em aberto)
    search_alpha = api_client.get(
        '/api/v1/transactions?year=2028&month=1&search=Alpha',
        headers=headers,
    ).json()
    assert len(search_alpha['items']) == 2
    assert {t['type'] for t in search_alpha['items']} == {
        TransactionType.EXPENSE,
        TransactionType.INVOICE_PAYMENT,
    }
    search_beta = api_client.get(
        '/api/v1/transactions?year=2028&month=1&search=Beta',
        headers=headers,
    ).json()
    assert [t['id'] for t in search_beta['items']] == [tx_c2['id']]

    # Assert 3: Auto-fechamento ao consultar fatura vencida aberta via
    # get_invoice_detail e list_cards + ausência de queries N+1
    past_inv = CardInvoice.objects.create(
        credit_card_id=card2['id'],
        reference_year=2025,
        reference_month=6,
        closing_date=date(2025, 6, 10),
        due_date=date(2025, 6, 20),
        status=InvoiceStatus.OPEN,
    )
    Transaction.objects.create(
        profile=default_profile,
        type=TransactionType.EXPENSE,
        description='Item passado',
        amount_cents=5000,
        date_transaction=date(2025, 6, 2),
        date_due=date(2025, 6, 20),
        is_effective=False,
        credit_card_id=card2['id'],
        invoice=past_inv,
        category_id=cat['id'],
    )

    past_detail = api_client.get(
        f'/api/v1/cards/{card2["id"]}/invoices/2025/6',
        headers=headers,
    ).json()
    assert past_detail['summary']['status'] == InvoiceStatus.CLOSED

    # Auto-fechamento também no list_cards
    past_inv.status = InvoiceStatus.OPEN
    past_inv.closed_at = None
    past_inv.save(update_fields=['status', 'closed_at'])

    with CaptureQueriesContext(connection) as ctx:
        cards_res = api_client.get(
            '/api/v1/cards?year=2025&month=6',
            headers=headers,
        )
    assert cards_res.status_code == 200
    card2_overview = next(
        c for c in cards_res.json()['items'] if c['id'] == card2['id']
    )
    assert card2_overview['invoice']['status'] == InvoiceStatus.CLOSED
    # Consultas agregadas em lote (sem N+1 por cartão ou por fatura)
    assert len(ctx) <= 15
    assert card2_overview['closing_mode'] == ClosingMode.FIXED_DAY


@pytest.mark.django_db
def test_list_transactions_credit_card_credit_only_and_debit_only_filters(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Principal',
        initial_balance_cents=1000000,
    )
    cat_exp = _create_category(
        json_request,
        headers,
        'Compras Cartão',
        cat_type='expense',
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Salário Mensal',
        cat_type='income',
    )

    # Cartão 1: fecha dia 20, vence dia 10 do mês seguinte
    # (compra em 2028-02-18 -> fatura de 2028-03 com vencimento 2028-03-10)
    card1 = _create_card(
        json_request,
        headers,
        {
            'name': 'Nubank Ultravioleta',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 20,
            'due_day': 10,
        },
    )
    # Cartão 2: fecha dia 15, vence dia 25 do mesmo mês
    card2 = _create_card(
        json_request,
        headers,
        {
            'name': 'Inter Black',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 15,
            'due_day': 25,
        },
    )

    # Compra no Cartão 1 feita em fevereiro mas com vencimento em 2028-03-10
    tx_card1 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Restaurante Nubank',
            'amount_cents': 40000,
            'date_transaction': '2028-02-18',
            'credit_card_id': card1['id'],
            'category_id': cat_exp['id'],
        },
    )
    assert tx_card1['date_due'] == '2028-03-10'

    # Quitar fatura do Cartão 1 para marcar tx_card1 como efetivada e gerar
    # um invoice_payment na conta bancária (que NÃO deve entrar em credit_only)
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{tx_card1["invoice_id"]}/payments',
        payload={
            'account_id': acc['id'],
            'amount_cents': 40000,
            'payment_date': '2028-03-10',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200

    # Compra pendente no Cartão 2 em março (vence em 2028-03-25)
    tx_card2 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Assinatura Inter',
            'amount_cents': 15000,
            'date_transaction': '2028-03-05',
            'credit_card_id': card2['id'],
            'category_id': cat_exp['id'],
        },
    )
    assert tx_card2['date_due'] == '2028-03-25'

    # Lançamentos em conta bancária (1 receita efetivada + 1 despesa pendente)
    tx_income = _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Março',
            'amount_cents': 300000,
            'date_transaction': '2028-03-01',
            'date_due': '2028-03-01',
            'date_effective': '2028-03-01',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    tx_debit = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel Conta',
            'amount_cents': 120000,
            'date_transaction': '2028-03-08',
            'date_due': '2028-03-15',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )

    # Act & Assert 1: Filtro por cartão específico (credit_card_id=card1)
    # em date_reference=due encontra a compra de fev que vence em março
    res_card1 = api_client.get(
        '/api/v1/transactions?year=2028&month=3&date_reference=due'
        f'&credit_card_id={card1["id"]}',
        headers=headers,
    )
    assert res_card1.status_code == 200
    data_card1 = res_card1.json()
    assert data_card1['total'] == 1
    assert [t['id'] for t in data_card1['items']] == [tx_card1['id']]
    assert data_card1['summary'] == {
        'income_effective_cents': 0,
        'income_pending_cents': 0,
        'expense_effective_cents': 40000,
        'expense_pending_cents': 0,
        'net_effective_cents': -40000,
        'net_projected_cents': -40000,
    }

    # Act & Assert 2: Filtro credit_only=true retorna apenas compras de
    # todos os cartões (exclui conta e invoice_payment) e soma no summary
    res_credit_only = api_client.get(
        '/api/v1/transactions?year=2028&month=3&date_reference=due'
        '&credit_only=true',
        headers=headers,
    )
    assert res_credit_only.status_code == 200
    data_credit = res_credit_only.json()
    assert data_credit['total'] == 2
    assert {t['id'] for t in data_credit['items']} == {
        tx_card1['id'],
        tx_card2['id'],
    }
    assert all(t['credit_card_id'] is not None for t in data_credit['items'])
    assert data_credit['summary'] == {
        'income_effective_cents': 0,
        'income_pending_cents': 0,
        'expense_effective_cents': 40000,
        'expense_pending_cents': 15000,
        'net_effective_cents': -40000,
        'net_projected_cents': -55000,
    }

    # Act & Assert 3: Filtro debit_only=true retorna apenas movimentações
    # de conta bancária (receita, despesa em conta e invoice_payment),
    # excluindo compras de cartão e mantendo summary sem dupla contagem
    res_debit_only = api_client.get(
        '/api/v1/transactions?year=2028&month=3&date_reference=due'
        '&debit_only=true',
        headers=headers,
    )
    assert res_debit_only.status_code == 200
    data_debit = res_debit_only.json()
    debit_ids = {t['id'] for t in data_debit['items']}
    assert tx_income['id'] in debit_ids
    assert tx_debit['id'] in debit_ids
    assert tx_card1['id'] not in debit_ids
    assert tx_card2['id'] not in debit_ids
    assert all(t['credit_card_id'] is None for t in data_debit['items'])
    assert data_debit['summary'] == {
        'income_effective_cents': 300000,
        'income_pending_cents': 0,
        'expense_effective_cents': 0,
        'expense_pending_cents': 120000,
        'net_effective_cents': 300000,
        'net_projected_cents': 180000,
    }

    # Act & Assert 4: Em date_reference=transaction em fevereiro, credit_only
    # retorna apenas a compra feita em 2028-02-18 no Cartão 1
    res_feb_credit = api_client.get(
        '/api/v1/transactions?year=2028&month=2&date_reference=transaction'
        '&credit_only=true',
        headers=headers,
    )
    assert res_feb_credit.status_code == 200
    data_feb_credit = res_feb_credit.json()
    assert data_feb_credit['total'] == 1
    assert [t['id'] for t in data_feb_credit['items']] == [tx_card1['id']]
    assert data_feb_credit['summary']['expense_effective_cents'] == 40000
