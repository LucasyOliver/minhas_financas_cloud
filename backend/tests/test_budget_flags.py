from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from apps.backups import importer
from apps.budgets import services as budget_services
from apps.budgets.models import Budget, BudgetLimitHistory


def _create_account(
    json_request,
    headers: dict[str, str],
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
            'account_type': account_type,
            'initial_balance_cents': initial_balance_cents,
            'include_in_balance': include_in_balance,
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
    icon: str = 'tag',
    color: str = '#64748B',
) -> dict:
    res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': name,
            'type': cat_type,
            'icon': icon,
            'color': color,
        },
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_card(
    json_request,
    headers: dict[str, str],
    payload: dict,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/cards',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_tx(
    json_request,
    headers: dict[str, str],
    payload: dict,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/transactions',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_budget(
    json_request,
    headers: dict[str, str],
    payload: dict,
    *,
    query: str = '',
    expected_status: int = 201,
) -> dict:
    res = json_request(
        'post',
        f'/api/v1/budgets{query}',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == expected_status, res.json()
    return res.json()


# ---------------------------------------------------------------------------
# 1. include_ignored_transactions (False vs True)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_include_ignored_transactions_toggle_on_effective_and_pending(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Ignoradas',
        initial_balance_cents=500000,
    )
    cat = _create_category(json_request, headers, 'Alimentação Ignoradas')

    # Despesa normal efetivada (30000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Almoço normal',
            'amount_cents': 30000,
            'date_transaction': '2026-03-05',
            'date_due': '2026-03-05',
            'date_effective': '2026-03-05',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
            'ignore_in_totals': False,
        },
    )
    # Despesa ignorada efetivada (20000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Reembolsável efetivada',
            'amount_cents': 20000,
            'date_transaction': '2026-03-10',
            'date_due': '2026-03-10',
            'date_effective': '2026-03-10',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
            'ignore_in_totals': True,
        },
    )
    # Despesa ignorada pendente (10000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Reembolsável prevista',
            'amount_cents': 10000,
            'date_transaction': '2026-03-20',
            'date_due': '2026-03-20',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat['id'],
            'ignore_in_totals': True,
        },
    )

    b_default = _create_budget(
        json_request,
        headers,
        {
            'name': 'Sem Ignoradas',
            'scope': 'category',
            'category_id': cat['id'],
            'start_month': '2026-03',
            'limit_cents': 100000,
        },
    )
    b_with_ignored = _create_budget(
        json_request,
        headers,
        {
            'name': 'Com Ignoradas',
            'scope': 'category',
            'category_id': cat['id'],
            'start_month': '2026-03',
            'limit_cents': 100000,
            'include_ignored_transactions': True,
        },
    )

    res = api_client.get(
        '/api/v1/budgets?year=2026&month=3',
        headers=headers,
    )
    assert res.status_code == 200
    by_id = {item['id']: item for item in res.json()['items']}

    assert by_id[b_default['id']]['include_ignored_transactions'] is False
    assert by_id[b_default['id']]['spent_effective_cents'] == 30000
    assert by_id[b_default['id']]['spent_total_cents'] == 30000

    assert by_id[b_with_ignored['id']]['include_ignored_transactions'] is True
    assert by_id[b_with_ignored['id']]['spent_effective_cents'] == 50000
    assert by_id[b_with_ignored['id']]['spent_total_cents'] == 60000
    assert by_id[b_with_ignored['id']]['current_balance_cents'] == 50000
    assert by_id[b_with_ignored['id']]['projected_balance_cents'] == 40000

    # Alternar via PATCH para True e depois de volta para False
    patch_on = json_request(
        'patch',
        f'/api/v1/budgets/{b_default["id"]}?year=2026&month=3',
        payload={'include_ignored_transactions': True},
        headers=headers,
    )
    assert patch_on.status_code == 200
    assert patch_on.json()['spent_effective_cents'] == 50000
    assert patch_on.json()['spent_total_cents'] == 60000

    patch_off = json_request(
        'patch',
        f'/api/v1/budgets/{b_default["id"]}?year=2026&month=3',
        payload={'include_ignored_transactions': False},
        headers=headers,
    )
    assert patch_off.status_code == 200
    assert patch_off.json()['spent_effective_cents'] == 30000
    assert patch_off.json()['spent_total_cents'] == 30000


# ---------------------------------------------------------------------------
# 2. is_percentage_of_income, bps, arredondamento, base 0 e validações
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_percentage_of_income_calculation_zero_base_and_validations(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc_main = _create_account(
        json_request,
        headers,
        'Conta Principal Pct',
        initial_balance_cents=200000,
    )
    acc_save = _create_account(
        json_request,
        headers,
        'Poupança Pct',
        account_type='savings',
        initial_balance_cents=0,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Pct',
            'credit_limit_cents': 300000,
            'default_payment_account_id': acc_main['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_salary = _create_category(
        json_request,
        headers,
        'Salário Pct',
        cat_type='income',
    )
    cat_food = _create_category(json_request, headers, 'Alimentação Pct')

    # Receita efetivada em 2026-04: 400000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Abril',
            'amount_cents': 400000,
            'date_transaction': '2026-04-02',
            'date_due': '2026-04-05',
            'date_effective': '2026-04-05',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_salary['id'],
        },
    )
    # Receita pendente em 2026-04: 100000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Freela Abril',
            'amount_cents': 100000,
            'date_transaction': '2026-04-12',
            'date_due': '2026-04-20',
            'is_effective': False,
            'account_id': acc_main['id'],
            'category_id': cat_salary['id'],
        },
    )
    # Receita ignorada em 2026-04 (NÃO entra na base de receitas!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Estorno ignorado',
            'amount_cents': 200000,
            'date_transaction': '2026-04-08',
            'date_due': '2026-04-08',
            'date_effective': '2026-04-08',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_salary['id'],
            'ignore_in_totals': True,
        },
    )
    # Transferência em 2026-04 (NÃO entra na base de receitas!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aporte Poupança',
            'amount_cents': 90000,
            'date_transaction': '2026-04-10',
            'date_due': '2026-04-10',
            'date_effective': '2026-04-10',
            'is_effective': True,
            'account_id': acc_main['id'],
            'destination_account_id': acc_save['id'],
        },
    )
    # Compra no cartão + pagamento de fatura (NÃO entra na base de receitas!)
    card_tx = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado Cartão',
            'amount_cents': 25000,
            'date_transaction': '2026-04-04',
            'credit_card_id': card['id'],
            'category_id': cat_food['id'],
        },
    )
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{card_tx["invoice_id"]}/payments',
        payload={
            'account_id': acc_main['id'],
            'amount_cents': 25000,
            'payment_date': '2026-04-18',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200, pay_res.json()

    # Despesa em 2026-05 (mês sem nenhuma receita -> income_base_cents == 0)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Restaurante Maio',
            'amount_cents': 15000,
            'date_transaction': '2026-05-05',
            'date_due': '2026-05-05',
            'date_effective': '2026-05-05',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_food['id'],
        },
    )
    # Receita em 2026-06 para testar arredondamento half-up:
    # (33335 * 1000 + 5000) // 10000 == 3334
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Receita Quebrada',
            'amount_cents': 33335,
            'date_transaction': '2026-06-05',
            'date_due': '2026-06-05',
            'date_effective': '2026-06-05',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_salary['id'],
        },
    )

    # Criar orçamento percentual omitindo limit_cents (2500 bps = 25,00%)
    created = _create_budget(
        json_request,
        headers,
        {
            'name': 'Alimentação 25% Renda',
            'scope': 'category',
            'category_id': cat_food['id'],
            'start_month': '2026-04',
            'is_percentage_of_income': True,
            'percentage_of_income_bps': 2500,
        },
    )
    assert created['is_percentage_of_income'] is True
    assert created['percentage_of_income_bps'] == 2500
    assert created['income_base_cents'] == 500000
    assert created['limit_cents'] == 125000
    assert created['spent_total_cents'] == 25000
    assert created['utilization_percent'] == 20.0
    assert created['alert_status'] == 'ok'
    assert created['alert_triggered'] is False

    # Placeholder 0 salvo em BudgetLimitHistory
    hist = BudgetLimitHistory.objects.get(budget_id=created['id'])
    assert hist.limit_cents == 0

    # Com include_pending=false, base cai de 500000 para 400000 -> limit 100000
    res_eff_only = api_client.get(
        '/api/v1/budgets?year=2026&month=4&include_pending=false',
        headers=headers,
    )
    assert res_eff_only.status_code == 200
    eff_item = res_eff_only.json()['items'][0]
    assert eff_item['income_base_cents'] == 400000
    assert eff_item['limit_cents'] == 100000

    # Caso income_base_cents == 0 (Maio/2026) -> sem divisão por zero nem NaN
    res_zero = api_client.get(
        '/api/v1/budgets?year=2026&month=5',
        headers=headers,
    )
    assert res_zero.status_code == 200
    zero_item = res_zero.json()['items'][0]
    assert zero_item['income_base_cents'] == 0
    assert zero_item['limit_cents'] == 0
    assert zero_item['spent_total_cents'] == 15000
    assert zero_item['utilization_percent'] == 0.0
    assert zero_item['alert_status'] == 'ok'
    assert zero_item['alert_triggered'] is False

    # Arredondamento half-up em 2026-06 (10,00% de 33335 = 3334)
    b_round = _create_budget(
        json_request,
        headers,
        {
            'name': 'Arredondamento 10%',
            'scope': 'general',
            'start_month': '2026-06',
            'is_percentage_of_income': True,
            'percentage_of_income_bps': 1000,
        },
    )
    assert b_round['income_base_cents'] == 33335
    assert b_round['limit_cents'] == 3334

    # date_reference='transaction' vs 'effective' e período custom com
    # is_percentage_of_income=True
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Bônus Cruzando Meses',
            'amount_cents': 100000,
            'date_transaction': '2026-11-28',
            'date_due': '2026-12-05',
            'date_effective': '2026-12-02',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_salary['id'],
        },
    )
    b_tx_ref = _create_budget(
        json_request,
        headers,
        {
            'name': 'Pct Ref Transaction',
            'scope': 'general',
            'start_month': '2026-11',
            'date_reference': 'transaction',
            'is_percentage_of_income': True,
            'percentage_of_income_bps': 2000,
        },
    )
    assert b_tx_ref['income_base_cents'] == 100000
    assert b_tx_ref['limit_cents'] == 20000

    b_eff_ref = _create_budget(
        json_request,
        headers,
        {
            'name': 'Pct Ref Effective',
            'scope': 'general',
            'start_month': '2026-12',
            'date_reference': 'effective',
            'is_percentage_of_income': True,
            'percentage_of_income_bps': 5000,
        },
    )
    assert b_eff_ref['income_base_cents'] == 100000
    assert b_eff_ref['limit_cents'] == 50000

    b_custom_pct = _create_budget(
        json_request,
        headers,
        {
            'name': 'Pct Custom Period',
            'scope': 'general',
            'period_type': 'custom',
            'custom_start_date': '2026-11-25',
            'custom_end_date': '2026-12-10',
            'date_reference': 'due',
            'is_percentage_of_income': True,
            'percentage_of_income_bps': 3000,
        },
    )
    assert b_custom_pct['income_base_cents'] == 100000
    assert b_custom_pct['limit_cents'] == 30000

    # Validações de erro (400) no POST
    for bad_payload, expected_code in (
        (
            {
                'name': 'Pct sem bps',
                'scope': 'general',
                'is_percentage_of_income': True,
            },
            'INVALID_PERCENTAGE_OF_INCOME',
        ),
        (
            {
                'name': 'Pct bps 0',
                'scope': 'general',
                'is_percentage_of_income': True,
                'percentage_of_income_bps': 0,
            },
            'INVALID_PERCENTAGE_OF_INCOME',
        ),
        (
            {
                'name': 'Pct bps acima de 10000',
                'scope': 'general',
                'is_percentage_of_income': True,
                'percentage_of_income_bps': 10001,
            },
            'INVALID_PERCENTAGE_OF_INCOME',
        ),
        (
            {
                'name': 'Fixo sem limit_cents',
                'scope': 'general',
                'is_percentage_of_income': False,
            },
            'INVALID_LIMIT',
        ),
        (
            {
                'name': 'Fixo com bps inválido',
                'scope': 'general',
                'limit_cents': 50000,
                'is_percentage_of_income': False,
                'percentage_of_income_bps': 20000,
            },
            'INVALID_PERCENTAGE_OF_INCOME',
        ),
    ):
        err = _create_budget(
            json_request,
            headers,
            bad_payload,
            expected_status=400,
        )
        assert err['code'] == expected_code

    # Validações no PATCH: limpar/invalidar bps enquanto percentual ativo
    for bad_patch in (
        {'percentage_of_income_bps': 0},
        {'percentage_of_income_bps': 10001},
        {'percentage_of_income_bps': None},
    ):
        res_bad = json_request(
            'patch',
            f'/api/v1/budgets/{created["id"]}',
            payload=bad_patch,
            headers=headers,
        )
        assert res_bad.status_code == 400
        assert res_bad.json()['code'] == 'INVALID_PERCENTAGE_OF_INCOME'

    # Desativar modo percentual e definir limite fixo via PATCH
    patch_fixed = json_request(
        'patch',
        f'/api/v1/budgets/{created["id"]}?year=2026&month=4',
        payload={
            'is_percentage_of_income': False,
            'percentage_of_income_bps': None,
            'limit_cents': 180000,
            'effective_from_month': '2026-04',
        },
        headers=headers,
    )
    assert patch_fixed.status_code == 200
    fixed_out = patch_fixed.json()
    assert fixed_out['is_percentage_of_income'] is False
    assert fixed_out['percentage_of_income_bps'] is None
    assert fixed_out['income_base_cents'] is None
    assert fixed_out['limit_cents'] == 180000

    # Reativar modo percentual sem informar bps falha com 400
    res_reactivate_no_bps = json_request(
        'patch',
        f'/api/v1/budgets/{created["id"]}',
        payload={'is_percentage_of_income': True},
        headers=headers,
    )
    assert res_reactivate_no_bps.status_code == 400
    assert (
        res_reactivate_no_bps.json()['code'] == 'INVALID_PERCENTAGE_OF_INCOME'
    )


# ---------------------------------------------------------------------------
# 3. alert_enabled silenciando warning e alert_triggered
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_alert_enabled_silences_warning_and_alert_triggered(
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Alerta',
        initial_balance_cents=300000,
    )
    cat = _create_category(json_request, headers, 'Lazer Alerta')

    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Show',
            'amount_cents': 85000,
            'date_transaction': '2026-08-10',
            'date_due': '2026-08-10',
            'date_effective': '2026-08-10',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
        },
    )

    budget = _create_budget(
        json_request,
        headers,
        {
            'name': 'Teto Lazer',
            'scope': 'category',
            'category_id': cat['id'],
            'start_month': '2026-08',
            'limit_cents': 100000,
            'alert_threshold_percent': 80,
            'alert_enabled': True,
        },
    )
    assert budget['utilization_percent'] == 85.0
    assert budget['alert_threshold_percent'] == 80
    assert budget['alert_enabled'] is True
    assert budget['alert_status'] == 'warning'
    assert budget['alert_triggered'] is True

    # Desligar alert_enabled silencia warning e alert_triggered sem perder 80%
    silenced = json_request(
        'patch',
        f'/api/v1/budgets/{budget["id"]}?year=2026&month=8',
        payload={'alert_enabled': False},
        headers=headers,
    )
    assert silenced.status_code == 200
    s_data = silenced.json()
    assert s_data['alert_enabled'] is False
    assert s_data['alert_threshold_percent'] == 80
    assert s_data['utilization_percent'] == 85.0
    assert s_data['alert_status'] == 'ok'
    assert s_data['alert_triggered'] is False

    # Estourar o limite (> 100%): status segue 'exceeded', mas alert_triggered
    # permanece False enquanto alert_enabled=False
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Cinema extra',
            'amount_cents': 25000,
            'date_transaction': '2026-08-15',
            'date_due': '2026-08-15',
            'date_effective': '2026-08-15',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
        },
    )
    exceeded_silenced = json_request(
        'patch',
        f'/api/v1/budgets/{budget["id"]}?year=2026&month=8',
        payload={'name': 'Teto Lazer Estourado'},
        headers=headers,
    ).json()
    assert exceeded_silenced['utilization_percent'] == 110.0
    assert exceeded_silenced['alert_status'] == 'exceeded'
    assert exceeded_silenced['alert_triggered'] is False

    # Reativar alert_enabled -> alert_triggered volta a True
    exceeded_alerting = json_request(
        'patch',
        f'/api/v1/budgets/{budget["id"]}?year=2026&month=8',
        payload={'alert_enabled': True},
        headers=headers,
    ).json()
    assert exceeded_alerting['alert_status'] == 'exceeded'
    assert exceeded_alerting['alert_triggered'] is True


# ---------------------------------------------------------------------------
# 4. show_on_dashboard filtrando GET /api/v1/dashboard
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_show_on_dashboard_filters_dashboard_but_keeps_budgets_list(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    cat_a = _create_category(json_request, headers, 'Categoria Visível')
    cat_b = _create_category(json_request, headers, 'Categoria Oculta')

    b_visible = _create_budget(
        json_request,
        headers,
        {
            'name': 'Orçamento Visível Dash',
            'scope': 'category',
            'category_id': cat_a['id'],
            'start_month': '2026-09',
            'limit_cents': 100000,
            'show_on_dashboard': True,
        },
    )
    b_hidden = _create_budget(
        json_request,
        headers,
        {
            'name': 'Orçamento Oculto Dash',
            'scope': 'category',
            'category_id': cat_b['id'],
            'start_month': '2026-09',
            'limit_cents': 80000,
            'show_on_dashboard': False,
        },
    )

    # Ambos aparecem em GET /api/v1/budgets
    budgets_res = api_client.get(
        '/api/v1/budgets?year=2026&month=9',
        headers=headers,
    )
    assert budgets_res.status_code == 200
    budget_ids = {item['id'] for item in budgets_res.json()['items']}
    assert budget_ids == {b_visible['id'], b_hidden['id']}

    # Apenas b_visible aparece em GET /api/v1/dashboard
    dash_res = api_client.get(
        '/api/v1/dashboard?year=2026&month=9',
        headers=headers,
    )
    assert dash_res.status_code == 200
    dash_budget_ids = {item['id'] for item in dash_res.json()['budgets']}
    assert dash_budget_ids == {b_visible['id']}

    # PATCH show_on_dashboard=True faz b_hidden voltar para o dashboard
    patch_res = json_request(
        'patch',
        f'/api/v1/budgets/{b_hidden["id"]}?year=2026&month=9',
        payload={'show_on_dashboard': True},
        headers=headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()['show_on_dashboard'] is True

    dash_after = api_client.get(
        '/api/v1/dashboard?year=2026&month=9',
        headers=headers,
    )
    assert {item['id'] for item in dash_after.json()['budgets']} == {
        b_visible['id'],
        b_hidden['id'],
    }


# ---------------------------------------------------------------------------
# 5. ignore_in_breakdown em balance-breakdown e balance_timeline
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_ignore_in_breakdown_excludes_forecast_from_breakdown_and_timeline(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    _create_account(
        json_request,
        headers,
        'Conta Breakdown Flags',
        initial_balance_cents=500000,
        include_in_balance=True,
    )
    cat_exp_1 = _create_category(json_request, headers, 'Despesa Forecast 1')
    cat_exp_2 = _create_category(json_request, headers, 'Despesa Forecast 2')
    cat_inc = _create_category(
        json_request,
        headers,
        'Receita Forecast',
        cat_type='income',
    )

    # Habilitar orçamentos de receita e despesa na previsão do perfil
    pref_res = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={
            'balance_config': {
                'include_expense_budgets_in_forecast': True,
                'include_income_budgets_in_forecast': True,
            }
        },
        headers=headers,
    )
    assert pref_res.status_code == 200, pref_res.json()

    # Orçamento de despesa considerado no detalhamento (também oculto do card
    # do dashboard para provar independência entre show_on_dashboard e
    # ignore_in_breakdown)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Despesa Entra Breakdown',
            'scope': 'category',
            'category_id': cat_exp_1['id'],
            'start_month': '2026-10',
            'limit_cents': 100000,
            'include_in_forecast': True,
            'show_on_dashboard': False,
            'ignore_in_breakdown': False,
        },
    )
    # Orçamento de despesa com include_in_forecast=True mas ignorado no
    # detalhamento
    b_exp_ignored = _create_budget(
        json_request,
        headers,
        {
            'name': 'Despesa Ignorada Breakdown',
            'scope': 'category',
            'category_id': cat_exp_2['id'],
            'start_month': '2026-10',
            'limit_cents': 80000,
            'include_in_forecast': True,
            'ignore_in_breakdown': True,
        },
    )
    # Orçamento de receita com include_in_forecast=True mas ignorado no
    # detalhamento
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Receita Ignorada Breakdown',
            'budget_type': 'income',
            'scope': 'category',
            'category_id': cat_inc['id'],
            'start_month': '2026-10',
            'limit_cents': 60000,
            'include_in_forecast': True,
            'ignore_in_breakdown': True,
        },
    )

    bd_res = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=10',
        headers=headers,
    )
    assert bd_res.status_code == 200
    bd = bd_res.json()
    assert bd['forecast_budgets_expense_cents'] == 100000
    assert bd['forecast_budgets_income_cents'] == 0
    assert bd['forecast_budgets_impact_cents'] == -100000
    assert bd['projected_balance_cents'] == 400000

    dash_res = api_client.get(
        '/api/v1/dashboard?year=2026&month=10',
        headers=headers,
    )
    assert dash_res.status_code == 200
    assert dash_res.json()['balance_timeline']['projected_cents'] == 400000

    # Helper legado também respeita ignore_in_breakdown
    assert (
        budget_services.get_budget_forecast_remaining_cents(
            profile_id=default_profile.id,
            year=2026,
            month=10,
        )
        == 100000
    )

    # Desmarcar ignore_in_breakdown em b_exp_ignored -> passa a deduzir 180000
    patch_res = json_request(
        'patch',
        f'/api/v1/budgets/{b_exp_ignored["id"]}?year=2026&month=10',
        payload={'ignore_in_breakdown': False},
        headers=headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()['ignore_in_breakdown'] is False

    bd_after = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=10',
        headers=headers,
    ).json()
    assert bd_after['forecast_budgets_expense_cents'] == 180000
    assert bd_after['projected_balance_cents'] == 320000

    dash_after = api_client.get(
        '/api/v1/dashboard?year=2026&month=10',
        headers=headers,
    ).json()
    assert dash_after['balance_timeline']['projected_cents'] == 320000


# ---------------------------------------------------------------------------
# 6. color e icon (incluindo emoji) + effective_color / effective_icon
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_color_and_icon_persistence_emoji_and_effective_fallbacks(
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    cat_food = _create_category(
        json_request,
        headers,
        'Comida Cor',
        icon='utensils',
        color='#F97316',
    )

    # Orçamento com cor e emoji próprios sobrescrevendo categoria
    b_custom_visual = _create_budget(
        json_request,
        headers,
        {
            'name': 'Hambúrguer Mensal',
            'scope': 'category',
            'category_id': cat_food['id'],
            'start_month': '2026-03',
            'limit_cents': 50000,
            'color': '#EC4899',
            'icon': '🍔',
        },
    )
    assert b_custom_visual['color'] == '#EC4899'
    assert b_custom_visual['icon'] == '🍔'
    assert b_custom_visual['effective_color'] == '#EC4899'
    assert b_custom_visual['effective_icon'] == '🍔'
    assert b_custom_visual['category_color'] == '#F97316'
    assert b_custom_visual['category_icon'] == 'utensils'

    # Limpar cor/ícone via PATCH restaura fallback da categoria
    cleared = json_request(
        'patch',
        f'/api/v1/budgets/{b_custom_visual["id"]}?year=2026&month=3',
        payload={'color': '', 'icon': ''},
        headers=headers,
    )
    assert cleared.status_code == 200
    c_data = cleared.json()
    assert c_data['color'] == ''
    assert c_data['icon'] == ''
    assert c_data['effective_color'] == '#F97316'
    assert c_data['effective_icon'] == 'utensils'

    # Orçamentos gerais (sem categoria) usam fallback padrão por tipo
    b_gen_exp = _create_budget(
        json_request,
        headers,
        {
            'name': 'Geral Despesa',
            'budget_type': 'expense',
            'scope': 'general',
            'start_month': '2026-03',
            'limit_cents': 100000,
        },
    )
    assert b_gen_exp['effective_color'] == '#2563EB'
    assert b_gen_exp['effective_icon'] == 'piggy-bank'

    b_gen_inc = _create_budget(
        json_request,
        headers,
        {
            'name': 'Geral Receita',
            'budget_type': 'income',
            'scope': 'general',
            'start_month': '2026-03',
            'limit_cents': 200000,
        },
    )
    assert b_gen_inc['effective_color'] == '#10B981'
    assert b_gen_inc['effective_icon'] == 'piggy-bank'

    # Validação de tamanho máximo para cor (>20) e ícone (>40)
    err_color = _create_budget(
        json_request,
        headers,
        {
            'name': 'Cor Longa',
            'scope': 'general',
            'limit_cents': 1000,
            'color': '#' + 'A' * 20,
        },
        expected_status=400,
    )
    assert err_color['code'] == 'INVALID_BUDGET_COLOR'

    err_icon = _create_budget(
        json_request,
        headers,
        {
            'name': 'Ícone Longo',
            'scope': 'general',
            'limit_cents': 1000,
            'icon': 'x' * 41,
        },
        expected_status=400,
    )
    assert err_icon['code'] == 'INVALID_BUDGET_ICON'


# ---------------------------------------------------------------------------
# 7. POST /api/v1/budgets/{id}/restore e include_archived
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_restore_budget_unarchives_and_enforces_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    p_headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    b_monthly = _create_budget(
        json_request,
        p_headers,
        {
            'name': 'Mensal Arquivável',
            'scope': 'general',
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 120000,
        },
    )
    b_custom = _create_budget(
        json_request,
        p_headers,
        {
            'name': 'Custom Arquivável',
            'scope': 'general',
            'period_type': 'custom',
            'custom_start_date': '2026-03-01',
            'custom_end_date': '2026-03-31',
            'limit_cents': 50000,
        },
    )

    # Arquivar ambos
    arch_m = json_request(
        'post',
        f'/api/v1/budgets/{b_monthly["id"]}/archive',
        payload={'archived_from_month': '2026-03'},
        headers=p_headers,
    )
    assert arch_m.status_code == 200
    assert arch_m.json()['is_archived'] is True
    assert arch_m.json()['archived_from_month'] == '2026-03'

    arch_c = json_request(
        'post',
        f'/api/v1/budgets/{b_custom["id"]}/archive',
        payload={},
        headers=p_headers,
    )
    assert arch_c.status_code == 200
    assert arch_c.json()['is_archived'] is True

    # GET normal em 2026-03 não retorna nenhum dos arquivados
    list_active = api_client.get(
        '/api/v1/budgets?year=2026&month=3',
        headers=p_headers,
    )
    assert list_active.status_code == 200
    assert list_active.json()['items'] == []

    # GET com include_archived=true expõe ambos para restauração
    list_all = api_client.get(
        '/api/v1/budgets?year=2026&month=3&include_archived=true',
        headers=p_headers,
    )
    assert list_all.status_code == 200
    assert {item['id'] for item in list_all.json()['items']} == {
        b_monthly['id'],
        b_custom['id'],
    }

    # Outro perfil não pode desarquivar (404)
    cross_restore = api_client.post(
        f'/api/v1/budgets/{b_monthly["id"]}/restore',
        headers=c_headers,
    )
    assert cross_restore.status_code == 404
    assert cross_restore.json()['code'] == 'BUDGET_NOT_FOUND'

    # ID inexistente -> 404
    missing_restore = api_client.post(
        '/api/v1/budgets/999999/restore',
        headers=p_headers,
    )
    assert missing_restore.status_code == 404

    # Desarquivar mensal passando year/month opcionais
    restored_m = api_client.post(
        f'/api/v1/budgets/{b_monthly["id"]}/restore?year=2026&month=3',
        headers=p_headers,
    )
    assert restored_m.status_code == 200
    rm_data = restored_m.json()
    assert rm_data['id'] == b_monthly['id']
    assert rm_data['is_archived'] is False
    assert rm_data['archived_from_month'] is None
    assert rm_data['limit_cents'] == 120000

    # Desarquivar custom sem year/month (usa mês corrente)
    restored_c = api_client.post(
        f'/api/v1/budgets/{b_custom["id"]}/restore',
        headers=p_headers,
    )
    assert restored_c.status_code == 200
    assert restored_c.json()['is_archived'] is False
    assert restored_c.json()['archived_from_month'] is None

    # Ambos reaparecem no GET normal de 2026-03
    list_after = api_client.get(
        '/api/v1/budgets?year=2026&month=3',
        headers=p_headers,
    )
    assert list_after.status_code == 200
    assert {item['id'] for item in list_after.json()['items']} == {
        b_monthly['id'],
        b_custom['id'],
    }


# ---------------------------------------------------------------------------
# 8. Compatibilidade do importer.py com backup legado sem as 8 colunas novas
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_legacy_backup_without_budget_stage5_columns_sqlite_and_json(
    tmp_path: Path,
):
    legacy_db = tmp_path / 'legacy_budgets_v1.sqlite3'
    with closing(sqlite3.connect(str(legacy_db))) as conn:
        conn.executescript(
            """
            CREATE TABLE profiles (
                id INTEGER PRIMARY KEY,
                name VARCHAR(80) NOT NULL,
                icon VARCHAR(40) NOT NULL,
                color VARCHAR(20) NOT NULL,
                is_default BOOLEAN NOT NULL,
                is_archived BOOLEAN NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            );
            CREATE TABLE categories (
                id INTEGER PRIMARY KEY,
                profile_id INTEGER NOT NULL,
                parent_id INTEGER,
                name VARCHAR(80) NOT NULL,
                type VARCHAR(10) NOT NULL,
                icon VARCHAR(40) NOT NULL,
                color VARCHAR(20) NOT NULL,
                is_archived BOOLEAN NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            );
            CREATE TABLE budgets (
                id INTEGER PRIMARY KEY,
                profile_id INTEGER NOT NULL,
                name VARCHAR(100) NOT NULL,
                budget_type VARCHAR(10) NOT NULL,
                scope VARCHAR(20) NOT NULL,
                category_id INTEGER,
                period_type VARCHAR(10) NOT NULL,
                start_month VARCHAR(7),
                custom_start_date DATE,
                custom_end_date DATE,
                date_reference VARCHAR(15) NOT NULL,
                alert_threshold_percent SMALLINT NOT NULL,
                include_in_forecast BOOLEAN NOT NULL,
                is_archived BOOLEAN NOT NULL,
                archived_from_month VARCHAR(7),
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            );
            CREATE TABLE budget_limit_history (
                id INTEGER PRIMARY KEY,
                budget_id INTEGER NOT NULL,
                effective_from_month VARCHAR(7) NOT NULL,
                limit_cents BIGINT NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            );
            INSERT INTO profiles VALUES (
                1, 'Legado Orçamentos', 'user', '#2563EB', 1, 0,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            INSERT INTO categories VALUES (
                1, 1, NULL, 'Alimentação', 'expense', 'utensils', '#F97316', 0,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            INSERT INTO budgets VALUES (
                1, 1, 'Orçamento Legado', 'expense', 'category', 1,
                'monthly', '2026-01', NULL, NULL, 'due', 80, 1, 0, NULL,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            INSERT INTO budget_limit_history VALUES (
                1, 1, '2026-01', 150000,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            """
        )
        conn.commit()

    # 1) SQLite legado sem as 8 novas colunas -> defaults seguros
    extracted = importer.extract_sqlite_to_portable_payload(legacy_db)
    b_row = extracted['tables']['budgets'][0]
    assert b_row['color'] == ''
    assert b_row['icon'] == ''
    assert b_row['alert_enabled'] is True
    assert b_row['show_on_dashboard'] is True
    assert b_row['is_percentage_of_income'] is False
    assert b_row['percentage_of_income_bps'] is None
    assert b_row['include_ignored_transactions'] is False
    assert b_row['ignore_in_breakdown'] is False

    importer.load_portable_payload_into_db(extracted)
    restored = Budget.objects.get(pk=1)
    assert restored.name == 'Orçamento Legado'
    assert restored.color == ''
    assert restored.icon == ''
    assert restored.alert_enabled is True
    assert restored.show_on_dashboard is True
    assert restored.is_percentage_of_income is False
    assert restored.percentage_of_income_bps is None
    assert restored.include_ignored_transactions is False
    assert restored.ignore_in_breakdown is False

    # 2) Portable JSON legado sem as 8 chaves -> fallback seguro na carga
    legacy_json = {
        'format': importer.PORTABLE_FORMAT,
        'schema_version': importer.PORTABLE_SCHEMA_VERSION,
        'tables': {
            'profiles': extracted['tables']['profiles'],
            'categories': extracted['tables']['categories'],
            'budgets': [
                {
                    k: v
                    for k, v in b_row.items()
                    if k
                    not in {
                        'color',
                        'icon',
                        'alert_enabled',
                        'show_on_dashboard',
                        'is_percentage_of_income',
                        'percentage_of_income_bps',
                        'include_ignored_transactions',
                        'ignore_in_breakdown',
                    }
                }
            ],
            'budget_limit_history': extracted['tables'][
                'budget_limit_history'
            ],
        },
    }
    importer.load_portable_payload_into_db(legacy_json)
    reloaded_json = Budget.objects.get(pk=1)
    assert reloaded_json.color == ''
    assert reloaded_json.icon == ''
    assert reloaded_json.alert_enabled is True
    assert reloaded_json.show_on_dashboard is True
    assert reloaded_json.is_percentage_of_income is False
    assert reloaded_json.percentage_of_income_bps is None
    assert reloaded_json.include_ignored_transactions is False
    assert reloaded_json.ignore_in_breakdown is False

    # 3) Roundtrip completo preservando valores customizados dos 8 campos
    reloaded_json.color = '#EC4899'
    reloaded_json.icon = '🍔'
    reloaded_json.alert_enabled = False
    reloaded_json.show_on_dashboard = False
    reloaded_json.is_percentage_of_income = True
    reloaded_json.percentage_of_income_bps = 2500
    reloaded_json.include_ignored_transactions = True
    reloaded_json.ignore_in_breakdown = True
    reloaded_json.save()

    exported = importer.export_portable_json_payload()
    Budget.objects.filter(pk=1).update(
        color='',
        icon='',
        alert_enabled=True,
        show_on_dashboard=True,
        is_percentage_of_income=False,
        percentage_of_income_bps=None,
        include_ignored_transactions=False,
        ignore_in_breakdown=False,
    )
    importer.load_portable_payload_into_db(exported)
    roundtripped = Budget.objects.get(pk=1)
    assert roundtripped.color == '#EC4899'
    assert roundtripped.icon == '🍔'
    assert roundtripped.alert_enabled is False
    assert roundtripped.show_on_dashboard is False
    assert roundtripped.is_percentage_of_income is True
    assert roundtripped.percentage_of_income_bps == 2500
    assert roundtripped.include_ignored_transactions is True
    assert roundtripped.ignore_in_breakdown is True
