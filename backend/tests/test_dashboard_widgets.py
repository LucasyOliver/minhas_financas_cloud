import math
from datetime import date

import pytest
from apps.cards.models import CardInvoice, InvoiceStatus
from apps.reports import services as report_services
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone


def _create_account(
    json_request,
    headers,
    name: str,
    *,
    account_type: str = 'checking',
    initial_balance_cents: int = 0,
    include_in_balance: bool = True,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': name,
            'type': account_type,
            'initial_balance_cents': initial_balance_cents,
            'include_in_balance': include_in_balance,
        },
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_category(
    json_request,
    headers,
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


def _create_card(json_request, headers, payload: dict) -> dict:
    res = json_request(
        'post',
        '/api/v1/cards',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_tx(json_request, headers, payload: dict) -> dict:
    res = json_request(
        'post',
        '/api/v1/transactions',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


# ---------------------------------------------------------------------------
# 1. SavingsSummaryOut
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_savings_summary_positive_negative_zero_and_exclusions(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc_main = _create_account(
        json_request,
        headers,
        'Conta Principal Sav',
        initial_balance_cents=500000,
    )
    acc_savings = _create_account(
        json_request,
        headers,
        'Reserva Sav',
        account_type='savings',
        include_in_balance=False,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Sav',
            'credit_limit_cents': 300000,
            'default_payment_account_id': acc_main['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Salário Sav',
        cat_type='income',
    )
    cat_exp = _create_category(json_request, headers, 'Mercado Sav')

    # --- Mês 2026-01: Economia positiva + exclusões ---
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário',
            'amount_cents': 600000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_inc['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Freela pendente',
            'amount_cents': 150000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-18',
            'is_effective': False,
            'account_id': acc_main['id'],
            'category_id': cat_inc['id'],
        },
    )
    # Receita ignorada nos totais (não entra na soma nem na contagem)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Reembolso ignorado',
            'amount_cents': 99999,
            'date_transaction': '2026-01-08',
            'date_due': '2026-01-08',
            'date_effective': '2026-01-08',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc_main['id'],
            'category_id': cat_inc['id'],
        },
    )
    # Despesas válidas (1 efetivada + 1 compra no cartão + 1 pendente)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel',
            'amount_cents': 200000,
            'date_transaction': '2026-01-06',
            'date_due': '2026-01-06',
            'date_effective': '2026-01-06',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_exp['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Supermercado cartão',
            'amount_cents': 50000,
            'date_transaction': '2026-01-04',
            'credit_card_id': card['id'],
            'category_id': cat_exp['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Energia pendente',
            'amount_cents': 30000,
            'date_transaction': '2026-01-22',
            'date_due': '2026-01-25',
            'is_effective': False,
            'account_id': acc_main['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Despesa ignorada nos totais
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Ajuste ignorado',
            'amount_cents': 88888,
            'date_transaction': '2026-01-09',
            'date_due': '2026-01-09',
            'date_effective': '2026-01-09',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc_main['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Transferência (não conta como receita nem despesa)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aplicação reserva',
            'amount_cents': 100000,
            'date_transaction': '2026-01-15',
            'date_due': '2026-01-15',
            'date_effective': '2026-01-15',
            'is_effective': True,
            'account_id': acc_main['id'],
            'destination_account_id': acc_savings['id'],
        },
    )
    # Pagamento de fatura (gera invoice_payment, não pode duplicar despesa)
    inv_jan = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_jan["summary"]["id"]}/payments',
        payload={
            'account_id': acc_main['id'],
            'amount_cents': 50000,
            'payment_date': '2026-01-19',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200

    res_jan = api_client.get(
        '/api/v1/dashboard?year=2026&month=1&include_pending=true',
        headers=headers,
    )
    assert res_jan.status_code == 200
    sav_jan = res_jan.json()['savings_summary']
    assert sav_jan == {
        'income_cents': 750000,
        'expense_cents': 280000,
        'saved_cents': 470000,
        'savings_rate_percent': round((470000 / 750000) * 100, 2),
        'income_count': 2,
        'expense_count': 3,
    }

    # Com include_pending=false: exclui freela (150k) e energia (30k)
    res_jan_eff = api_client.get(
        '/api/v1/dashboard?year=2026&month=1&include_pending=false',
        headers=headers,
    )
    assert res_jan_eff.status_code == 200
    sav_jan_eff = res_jan_eff.json()['savings_summary']
    assert sav_jan_eff == {
        'income_cents': 600000,
        'expense_cents': 250000,
        'saved_cents': 350000,
        'savings_rate_percent': round((350000 / 600000) * 100, 2),
        'income_count': 1,
        'expense_count': 2,
    }

    # --- Mês 2026-02: Economia negativa (despesas > receitas) ---
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Freela Fev',
            'amount_cents': 100000,
            'date_transaction': '2026-02-05',
            'date_due': '2026-02-05',
            'date_effective': '2026-02-05',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_inc['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Manutenção carro',
            'amount_cents': 175000,
            'date_transaction': '2026-02-10',
            'date_due': '2026-02-10',
            'date_effective': '2026-02-10',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_exp['id'],
        },
    )
    res_feb = api_client.get(
        '/api/v1/dashboard?year=2026&month=2',
        headers=headers,
    )
    assert res_feb.status_code == 200
    sav_feb = res_feb.json()['savings_summary']
    assert sav_feb == {
        'income_cents': 100000,
        'expense_cents': 175000,
        'saved_cents': -75000,
        'savings_rate_percent': -75.0,
        'income_count': 1,
        'expense_count': 1,
    }

    # --- Mês 2026-03: Receita = 0 com despesa > 0 (nunca NaN/Inf) ---
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Farmácia',
            'amount_cents': 45000,
            'date_transaction': '2026-03-08',
            'date_due': '2026-03-08',
            'date_effective': '2026-03-08',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_exp['id'],
        },
    )
    res_mar = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=headers,
    )
    assert res_mar.status_code == 200
    sav_mar = res_mar.json()['savings_summary']
    assert sav_mar == {
        'income_cents': 0,
        'expense_cents': 45000,
        'saved_cents': -45000,
        'savings_rate_percent': 0.0,
        'income_count': 0,
        'expense_count': 1,
    }
    assert math.isfinite(sav_mar['savings_rate_percent'])

    # --- Mês 2026-04: Sem movimentações ---
    res_apr = api_client.get(
        '/api/v1/dashboard?year=2026&month=4',
        headers=headers,
    )
    assert res_apr.status_code == 200
    assert res_apr.json()['savings_summary'] == {
        'income_cents': 0,
        'expense_cents': 0,
        'saved_cents': 0,
        'savings_rate_percent': 0.0,
        'income_count': 0,
        'expense_count': 0,
    }


# ---------------------------------------------------------------------------
# 2. CardsTotalsOut & CardMiniSummaryOut (batendo 100% com GET /api/v1/cards)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_cards_totals_active_archived_installments_partial_and_empty(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    empty_headers = profile_headers(company_profile)

    # Caso sem cartões no perfil Empresa
    res_empty = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=empty_headers,
    )
    assert res_empty.status_code == 200
    assert res_empty.json()['cards_totals'] == {
        'active_cards_count': 0,
        'total_limit_cents': 0,
        'used_limit_cents': 0,
        'available_limit_cents': 0,
        'utilization_percent': 0.0,
        'current_month_invoices_cents': 0,
        'unpaid_invoices_cents': 0,
        'cards': [],
    }

    acc = _create_account(
        json_request,
        headers,
        'Conta Cartões',
        initial_balance_cents=1000000,
    )
    cat = _create_category(json_request, headers, 'Compras Cartão')

    # Cartão 1 (ativo, padrão, com instituição)
    card_1 = _create_card(
        json_request,
        headers,
        {
            'name': 'Nubank Ultravioleta',
            'brand': 'mastercard',
            'institution': 'nubank',
            'icon': 'credit-card',
            'color': '#7C3AED',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
            'is_default': True,
        },
    )
    # Cartão 2 (ativo, sem instituição -> institution deve ser '')
    card_2 = _create_card(
        json_request,
        headers,
        {
            'name': 'Visa Infinite',
            'brand': 'visa',
            'institution': None,
            'icon': 'credit-card',
            'color': '#1D4ED8',
            'credit_limit_cents': 300000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 15,
            'due_day': 25,
            'is_default': False,
        },
    )
    # Cartão 3 (será arquivado e deve ser ignorado!)
    card_archived = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Arquivado',
            'brand': 'elo',
            'institution': 'itau',
            'credit_limit_cents': 900000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 5,
            'due_day': 15,
        },
    )
    arch_res = json_request(
        'post',
        f'/api/v1/cards/{card_archived["id"]}/archive',
        payload={},
        headers=headers,
    )
    assert arch_res.status_code == 200
    assert arch_res.json()['is_archived'] is True

    # Compra parcelada 3x no Cartão 1 em 2026-03-04 (total 180k -> 60k Mar,
    # 60k Abr, 60k Mai)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Monitor 3x',
            'amount_cents': 180000,
            'date_transaction': '2026-03-04',
            'credit_card_id': card_1['id'],
            'category_id': cat['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'total_installments': 3,
                'amount_mode': 'total_divided',
            },
        },
    )
    # Pagamento parcial da fatura de Mar/2026 do Cartão 1: paga 25k de 60k
    inv_c1_mar = api_client.get(
        f'/api/v1/cards/{card_1["id"]}/invoices/2026/3',
        headers=headers,
    ).json()
    pay_partial = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_c1_mar["summary"]["id"]}/payments',
        payload={
            'account_id': acc['id'],
            'amount_cents': 25000,
            'payment_date': '2026-03-18',
        },
        headers=headers,
    )
    assert pay_partial.status_code == 200

    # Compra à vista no Cartão 2 em 2026-03-08 (40k) -> fatura aberta/fechada
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Restaurante Março',
            'amount_cents': 40000,
            'date_transaction': '2026-03-08',
            'credit_card_id': card_2['id'],
            'category_id': cat['id'],
        },
    )
    # Garantir status 'open' para testar especificamente open vs partial
    CardInvoice.objects.filter(
        credit_card_id=card_2['id'],
        reference_year=2026,
        reference_month=3,
    ).update(
        status=InvoiceStatus.OPEN,
        closed_at=None,
        manually_reopened=True,
    )

    # Act: comparar GET /api/v1/dashboard com GET /api/v1/cards no mesmo mês
    dash_res = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=headers,
    )
    cards_res = api_client.get(
        '/api/v1/cards?year=2026&month=3',
        headers=headers,
    )
    assert dash_res.status_code == 200
    assert cards_res.status_code == 200

    cards_totals = dash_res.json()['cards_totals']
    cards_api = cards_res.json()

    assert cards_totals['active_cards_count'] == 2
    assert len(cards_totals['cards']) == 2
    assert card_archived['id'] not in {c['id'] for c in cards_totals['cards']}

    # Limite total = 500k + 300k = 800k
    # Usado Cartão 1 = (60k - 25k) + 60k + 60k = 155k
    # Usado Cartão 2 = 40k
    # Total usado = 195k, disponível = 605k
    assert cards_totals['total_limit_cents'] == 800000
    assert cards_totals['used_limit_cents'] == 195000
    assert cards_totals['available_limit_cents'] == 605000
    assert cards_totals['utilization_percent'] == round(
        (195000 / 800000) * 100,
        2,
    )
    assert (
        cards_totals['current_month_invoices_cents']
        == cards_api['totals']['total_invoices_cents']
        == 100000
    )
    # Unpaid no mês: 35k (Cartão 1) + 40k (Cartão 2) = 75k
    assert cards_totals['unpaid_invoices_cents'] == 75000

    api_by_id = {item['id']: item for item in cards_api['items']}
    mini_by_id = {item['id']: item for item in cards_totals['cards']}

    for cid, api_card in api_by_id.items():
        mini = mini_by_id[cid]
        assert mini['credit_limit_cents'] == api_card['credit_limit_cents']
        assert mini['used_limit_cents'] == api_card['open_amount_cents']
        assert (
            mini['available_limit_cents'] == api_card['available_limit_cents']
        )
        assert (
            mini['invoice_total_cents'] == api_card['invoice']['net_due_cents']
        )
        assert (
            mini['invoice_unpaid_cents']
            == api_card['current_invoice_open_cents']
        )

    assert mini_by_id[card_1['id']]['institution'] == 'nubank'
    assert mini_by_id[card_1['id']]['invoice_status'] == 'partial'
    assert mini_by_id[card_2['id']]['institution'] == ''
    assert mini_by_id[card_2['id']]['invoice_status'] == 'open'

    # Fechar fatura do Cartão 2 e validar status 'closed'
    c2_inv_id = api_by_id[card_2['id']]['invoice']['id']
    close_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{c2_inv_id}/close',
        payload={},
        headers=headers,
    )
    assert close_res.status_code == 200
    dash_closed = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=headers,
    ).json()['cards_totals']
    mini_closed = {item['id']: item for item in dash_closed['cards']}
    assert mini_closed[card_2['id']]['invoice_status'] == 'closed'

    # Verificar status 'none' (sem fatura no mês) e 'paid' (fatura quitada)
    pay_rest = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_c1_mar["summary"]["id"]}/payments',
        payload={
            'account_id': acc['id'],
            'amount_cents': 35000,
            'payment_date': '2026-03-19',
        },
        headers=headers,
    )
    assert pay_rest.status_code == 200

    dash_after_paid = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=headers,
    ).json()['cards_totals']
    mini_after = {item['id']: item for item in dash_after_paid['cards']}
    assert mini_after[card_1['id']]['invoice_status'] == 'paid'
    assert mini_after[card_1['id']]['invoice_unpaid_cents'] == 0

    # Em 2026-04: Cartão 1 tem parcela 2/3, Cartão 2 não tem fatura ('none')
    dash_apr = api_client.get(
        '/api/v1/dashboard?year=2026&month=4',
        headers=headers,
    ).json()['cards_totals']
    mini_apr = {item['id']: item for item in dash_apr['cards']}
    assert mini_apr[card_2['id']]['invoice_status'] == 'none'
    assert mini_apr[card_2['id']]['invoice_total_cents'] == 0
    assert mini_apr[card_2['id']]['invoice_unpaid_cents'] == 0

    # Garantir que OpenAPI não teve colisão de nome CardsTotalsOut
    openapi = api_client.get('/api/v1/openapi.json').json()
    schemas = openapi['components']['schemas']
    assert 'CardsTotalsOut' in schemas
    assert 'DashboardCardsTotalsOut' in schemas
    assert (
        'total_available_limit_cents'
        in schemas['CardsTotalsOut']['properties']
    )
    assert (
        'active_cards_count'
        in schemas['DashboardCardsTotalsOut']['properties']
    )


# ---------------------------------------------------------------------------
# 3. ExpenseInsightsOut (mês atual, mês passado, ignore_in_totals, O(1) query)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_expense_insights_current_month_past_month_and_single_query(
    api_client,
    json_request,
    default_profile,
    profile_headers,
    monkeypatch,
):
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Insights',
        initial_balance_cents=800000,
    )
    acc_save = _create_account(
        json_request,
        headers,
        'Poupança Insights',
        account_type='savings',
        include_in_balance=False,
    )
    cat_exp = _create_category(json_request, headers, 'Despesas Insights')
    cat_inc = _create_category(
        json_request,
        headers,
        'Receitas Insights',
        cat_type='income',
    )

    # Fixar data atual determinística: quarta-feira 2026-06-17
    # Semana atual (seg..dom): 2026-06-15 .. 2026-06-21
    # Semana anterior (seg..dom): 2026-06-08 .. 2026-06-14
    fixed_today = date(2026, 6, 17)
    monkeypatch.setattr(timezone, 'localdate', lambda: fixed_today)

    # Mês anterior (2026-05): total = 100k
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Despesa Maio',
            'amount_cents': 100000,
            'date_transaction': '2026-05-20',
            'date_due': '2026-05-20',
            'date_effective': '2026-05-20',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # 2026-05-30 (ontem de 2026-05-31) e 2026-05-31 (último dia de maio)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Maio dia 30',
            'amount_cents': 20000,
            'date_transaction': '2026-05-30',
            'date_due': '2026-05-30',
            'date_effective': '2026-05-30',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Maio dia 31',
            'amount_cents': 30000,
            'date_transaction': '2026-05-31',
            'date_due': '2026-05-31',
            'date_effective': '2026-05-31',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Total Maio = 150k

    # Semana anterior de Junho (08/06..14/06): 50k
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado sem passada',
            'amount_cents': 50000,
            'date_transaction': '2026-06-10',
            'date_due': '2026-06-10',
            'date_effective': '2026-06-10',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Ontem (16/06 - terça, dentro da semana atual): 20k
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Almoço ontem',
            'amount_cents': 20000,
            'date_transaction': '2026-06-16',
            'date_due': '2026-06-16',
            'date_effective': '2026-06-16',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Hoje (17/06 - quarta, dentro da semana atual): 30k efetivado
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Supermercado hoje',
            'amount_cents': 30000,
            'date_transaction': '2026-06-17',
            'date_due': '2026-06-17',
            'date_effective': '2026-06-17',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Sexta da semana atual (19/06 - pendente): 25k
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Conta pendente sexta',
            'amount_cents': 25000,
            'date_transaction': '2026-06-19',
            'date_due': '2026-06-19',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Itens que DEVEM ser excluídos em hoje (17/06):
    # ignore_in_totals=True, income e transfer
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Despesa ignorada hoje',
            'amount_cents': 77777,
            'date_transaction': '2026-06-17',
            'date_due': '2026-06-17',
            'date_effective': '2026-06-17',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Receita hoje',
            'amount_cents': 90000,
            'date_transaction': '2026-06-17',
            'date_due': '2026-06-17',
            'date_effective': '2026-06-17',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Transferência hoje',
            'amount_cents': 40000,
            'date_transaction': '2026-06-17',
            'date_due': '2026-06-17',
            'date_effective': '2026-06-17',
            'is_effective': True,
            'account_id': acc['id'],
            'destination_account_id': acc_save['id'],
        },
    )

    # --- Act 1: Mês atual (2026-06) ---
    res_jun = api_client.get(
        '/api/v1/dashboard?year=2026&month=6',
        headers=headers,
    )
    assert res_jun.status_code == 200
    ins_jun = res_jun.json()['expense_insights']

    assert ins_jun['reference_date'] == '2026-06-17'
    assert ins_jun['is_current_month'] is True
    assert ins_jun['today_cents'] == 30000
    assert ins_jun['yesterday_cents'] == 20000
    assert ins_jun['today_vs_yesterday_percent'] == 50.0
    # Semana atual (15/06..21/06): 20k + 30k + 25k = 75k vs anterior 50k (+50%)
    assert ins_jun['this_week_cents'] == 75000
    assert ins_jun['previous_week_cents'] == 50000
    assert ins_jun['this_week_vs_previous_percent'] == 50.0
    # Mês atual (Jun): 50k + 20k + 30k + 25k = 125k vs Maio 150k (-16.7%)
    assert ins_jun['this_month_cents'] == 125000
    assert ins_jun['previous_month_cents'] == 150000
    assert ins_jun['this_month_vs_previous_percent'] == round(
        ((125000 - 150000) / 150000) * 100,
        1,
    )
    assert ins_jun['daily_average_cents'] == round(125000 / 17)

    # --- Act 2: Mês passado (2026-05 -> reference_date = 2026-05-31) ---
    res_may = api_client.get(
        '/api/v1/dashboard?year=2026&month=5',
        headers=headers,
    )
    assert res_may.status_code == 200
    ins_may = res_may.json()['expense_insights']

    assert ins_may['reference_date'] == '2026-05-31'
    assert ins_may['is_current_month'] is False
    assert ins_may['today_cents'] == 30000
    assert ins_may['yesterday_cents'] == 20000
    assert ins_may['today_vs_yesterday_percent'] == 50.0
    # 2026-05-31 é domingo -> semana atual: 25/05..31/05 (20k + 30k = 50k)
    # semana anterior: 18/05..24/05 (20/05 = 100k) -> -50.0%
    assert ins_may['this_week_cents'] == 50000
    assert ins_may['previous_week_cents'] == 100000
    assert ins_may['this_week_vs_previous_percent'] == -50.0
    assert ins_may['this_month_cents'] == 150000
    assert ins_may['previous_month_cents'] == 0
    assert ins_may['this_month_vs_previous_percent'] is None
    assert ins_may['daily_average_cents'] == round(150000 / 31)

    # --- Act 3: Garantir 1 única query para todas as 3 date_references ---
    for date_ref in ('due', 'transaction', 'effective'):
        with CaptureQueriesContext(connection) as ctx:
            insights = report_services._build_expense_insights(
                profile_id=default_profile.id,
                year=2026,
                month=6,
                date_reference=date_ref,
                include_pending=False,
            )
        assert len(ctx) == 1, (
            f'Esperada 1 query para {date_ref}, teve {len(ctx)}'
        )
        # Com include_pending=False, despesa de 19/06 (25k) fica de fora
        assert insights.this_week_cents == 50000
        assert insights.this_month_cents == 100000


# ---------------------------------------------------------------------------
# 4. CashFlowPointOut: Consolidado (effective_*) vs Previsto (projected_*)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_cash_flow_effective_vs_projected_and_backward_compatibility(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta CashFlow')
    cat_inc = _create_category(
        json_request,
        headers,
        'Receita CF',
        cat_type='income',
    )
    cat_exp = _create_category(json_request, headers, 'Despesa CF')

    # Em 2026-04:
    # - Receita efetivada: 400k, Receita pendente: 100k -> proj = 500k
    # - Despesa efetivada: 150k, Despesa pendente: 80k -> proj = 230k
    # - Ignorada nos totais: 99k (excluída de tudo)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário efetivado',
            'amount_cents': 400000,
            'date_transaction': '2026-04-05',
            'date_due': '2026-04-05',
            'date_effective': '2026-04-05',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Bônus pendente',
            'amount_cents': 100000,
            'date_transaction': '2026-04-20',
            'date_due': '2026-04-20',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel pago',
            'amount_cents': 150000,
            'date_transaction': '2026-04-10',
            'date_due': '2026-04-10',
            'date_effective': '2026-04-10',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Internet pendente',
            'amount_cents': 80000,
            'date_transaction': '2026-04-25',
            'date_due': '2026-04-25',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Despesa ignorada CF',
            'amount_cents': 99000,
            'date_transaction': '2026-04-15',
            'date_due': '2026-04-15',
            'date_effective': '2026-04-15',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )

    # include_pending=true -> income/expense/balance/net == projected_*
    res_incl = api_client.get(
        '/api/v1/dashboard?year=2026&month=4&include_pending=true',
        headers=headers,
    )
    assert res_incl.status_code == 200
    pt_incl = res_incl.json()['cash_flow'][-1]
    assert pt_incl == {
        'month': '2026-04',
        'label': 'Abr',
        'income_cents': 500000,
        'expense_cents': 230000,
        'balance_cents': 270000,
        'net_cents': 270000,
        'effective_income_cents': 400000,
        'effective_expense_cents': 150000,
        'effective_net_cents': 250000,
        'projected_income_cents': 500000,
        'projected_expense_cents': 230000,
        'projected_net_cents': 270000,
    }

    # include_pending=false -> income/expense/balance/net == effective_*
    # mas projected_* continua refletindo efetivados + pendentes!
    res_excl = api_client.get(
        '/api/v1/dashboard?year=2026&month=4&include_pending=false',
        headers=headers,
    )
    assert res_excl.status_code == 200
    pt_excl = res_excl.json()['cash_flow'][-1]
    assert pt_excl == {
        'month': '2026-04',
        'label': 'Abr',
        'income_cents': 400000,
        'expense_cents': 150000,
        'balance_cents': 250000,
        'net_cents': 250000,
        'effective_income_cents': 400000,
        'effective_expense_cents': 150000,
        'effective_net_cents': 250000,
        'projected_income_cents': 500000,
        'projected_expense_cents': 230000,
        'projected_net_cents': 270000,
    }

    # Verificar mesma estrutura em /api/v1/analytics/overview?tab=other
    res_other = api_client.get(
        '/api/v1/analytics/overview?year=2026&month=4&tab=other',
        headers=headers,
    )
    assert res_other.status_code == 200
    assert res_other.json()['cash_flow'][-1] == pt_incl


# ---------------------------------------------------------------------------
# 5. Persistência e Reset (null) de dashboard_layout nas Preferências
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_profile_preferences_dashboard_layout_modular_persistence_and_reset(
    api_client,
    json_request,
    default_profile,
):
    modular_layout = {
        'widgets': [
            {'id': 'overview_kpis', 'enabled': True, 'span': 'full'},
            {'id': 'savings_summary', 'enabled': True, 'span': 'half'},
            {'id': 'cards_totals', 'enabled': True, 'span': 'half'},
            {'id': 'expense_insights', 'enabled': True, 'span': 'half'},
            {'id': 'cash_flow', 'enabled': False, 'span': 'full'},
        ],
        'overview_kpis_mode': '6',
    }

    patch_res = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'dashboard_layout': modular_layout},
    )
    assert patch_res.status_code == 200, patch_res.json()
    assert patch_res.json()['dashboard_layout'] == modular_layout

    # Verificar que GET /api/v1/profiles devolve exatamente o layout salvo
    profiles_res = api_client.get('/api/v1/profiles')
    assert profiles_res.status_code == 200
    pessoal = next(
        p for p in profiles_res.json() if p['id'] == default_profile.id
    )
    assert pessoal['preferences']['dashboard_layout'] == modular_layout

    # PATCH de outra preferência não sobrescreve dashboard_layout
    other_patch = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'privacy_mode_default': True},
    )
    assert other_patch.status_code == 200
    assert other_patch.json()['dashboard_layout'] == modular_layout
    assert other_patch.json()['privacy_mode_default'] is True

    # Reset explícito com {"dashboard_layout": null}
    reset_res = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'dashboard_layout': None},
    )
    assert reset_res.status_code == 200
    assert reset_res.json()['dashboard_layout'] is None
    assert reset_res.json()['privacy_mode_default'] is True

    default_profile.refresh_from_db()
    assert default_profile.preferences_json['dashboard_layout'] is None
