from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from apps.accounts.models import Account
from apps.backups import importer
from apps.profiles.models import Profile
from apps.transactions.models import Transaction
from django.utils import timezone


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
) -> dict:
    res = json_request(
        'post',
        '/api/v1/budgets',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _assert_breakdown_equations_close(bd: dict) -> None:
    base_opening = bd['opening_cents'] if bd['include_opening_balance'] else 0
    expected_current = (
        base_opening
        + bd['effective_income_cents']
        + bd['ignored_income_cents']
        + bd['effective_transfers_in_cents']
        - bd['effective_transfers_out_cents']
        - bd['effective_expense_cents']
        - bd['ignored_expense_cents']
        - bd['paid_invoices_cents']
    )
    assert bd['current_balance_cents'] == expected_current

    assert bd['forecast_budgets_impact_cents'] == (
        bd['forecast_budgets_income_cents']
        - bd['forecast_budgets_expense_cents']
    )

    expected_projected = (
        bd['current_balance_cents']
        + bd['pending_income_cents']
        + bd['pending_ignored_income_cents']
        + bd['pending_transfers_in_cents']
        - bd['pending_transfers_out_cents']
        - bd['pending_expense_cents']
        - bd['pending_ignored_expense_cents']
        - bd['open_invoices_cents']
        + bd['forecast_budgets_impact_cents']
    )
    assert bd['projected_balance_cents'] == expected_projected


# ---------------------------------------------------------------------------
# 1. Equação contábil exata centavo por centavo no Detalhamento do Saldo
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_balance_breakdown_accounting_equations_exact_match(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)

    acc_checking = _create_account(
        json_request,
        headers,
        'Conta Corrente BD',
        initial_balance_cents=100000,
        include_in_balance=True,
    )
    acc_wallet = _create_account(
        json_request,
        headers,
        'Carteira BD',
        account_type='wallet',
        initial_balance_cents=20000,
        include_in_balance=True,
    )
    acc_savings = _create_account(
        json_request,
        headers,
        'Reserva BD',
        account_type='savings',
        initial_balance_cents=500000,
        include_in_balance=False,
    )
    acc_archived = _create_account(
        json_request,
        headers,
        'Conta Arquivada BD',
        initial_balance_cents=999999,
        include_in_balance=True,
    )
    arch_res = api_client.post(
        f'/api/v1/accounts/{acc_archived["id"]}/archive',
        headers=headers,
    )
    assert arch_res.status_code == 200

    card_main = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Principal BD',
            'credit_limit_cents': 400000,
            'default_payment_account_id': acc_checking['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    card_reserve = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Reserva BD',
            'credit_limit_cents': 200000,
            'default_payment_account_id': acc_savings['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )

    cat_salary = _create_category(
        json_request,
        headers,
        'Salário BD',
        cat_type='income',
    )
    cat_bonus = _create_category(
        json_request,
        headers,
        'Reembolso BD',
        cat_type='income',
    )
    cat_food = _create_category(json_request, headers, 'Alimentação BD')
    cat_home = _create_category(json_request, headers, 'Moradia BD')

    # Mês anterior (2025-12): entra no opening_cents de 2026-01 (+30000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Sobra Dez',
            'amount_cents': 30000,
            'date_transaction': '2025-12-20',
            'date_due': '2025-12-20',
            'date_effective': '2025-12-20',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_salary['id'],
        },
    )
    # Saldo inicial esperado em 2026-01: 100000 + 20000 + 30000 = 150000

    # --- Consolidado 2026-01 ---
    # Receita efetivada normal: +400000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Jan',
            'amount_cents': 400000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_salary['id'],
        },
    )
    # Receita efetivada ignorada nos totais: +25000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Reembolso empresa',
            'amount_cents': 25000,
            'date_transaction': '2026-01-06',
            'date_due': '2026-01-06',
            'date_effective': '2026-01-06',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc_checking['id'],
            'category_id': cat_bonus['id'],
        },
    )
    # Despesa efetivada normal: -80000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado Jan',
            'amount_cents': 80000,
            'date_transaction': '2026-01-08',
            'date_due': '2026-01-08',
            'date_effective': '2026-01-08',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_food['id'],
        },
    )
    # Despesa efetivada ignorada nos totais: -15000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Adiantamento amigo',
            'amount_cents': 15000,
            'date_transaction': '2026-01-09',
            'date_due': '2026-01-09',
            'date_effective': '2026-01-09',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc_wallet['id'],
            'category_id': cat_food['id'],
        },
    )
    # Transferência interna efetivada (Checking -> Wallet: 30000, neutra!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Saque carteira',
            'amount_cents': 30000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'date_effective': '2026-01-10',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_wallet['id'],
        },
    )
    # Transferência efetivada para fora (Checking -> Reserva: -50000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aporte reserva',
            'amount_cents': 50000,
            'date_transaction': '2026-01-11',
            'date_due': '2026-01-11',
            'date_effective': '2026-01-11',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_savings['id'],
        },
    )
    # Transferência efetivada de fora (Reserva -> Checking: +12000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Resgate reserva',
            'amount_cents': 12000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-12',
            'date_effective': '2026-01-12',
            'is_effective': True,
            'account_id': acc_savings['id'],
            'destination_account_id': acc_checking['id'],
        },
    )

    # Cartão principal (fatura Jan/2026 = 60000 - 5000 estorno = 55000)
    # Pagamento parcial de 20000 em Jan -> paid_invoices=20000, open=35000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra cartão 1',
            'amount_cents': 45000,
            'date_transaction': '2026-01-03',
            'credit_card_id': card_main['id'],
            'category_id': cat_home['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra cartão ignorada',
            'amount_cents': 15000,
            'date_transaction': '2026-01-04',
            'credit_card_id': card_main['id'],
            'category_id': cat_home['id'],
            'ignore_in_totals': True,
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Estorno parcial cartão',
            'amount_cents': 5000,
            'date_transaction': '2026-01-05',
            'credit_card_id': card_main['id'],
            'category_id': cat_bonus['id'],
        },
    )
    inv_main = api_client.get(
        f'/api/v1/cards/{card_main["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_main["summary"]["id"]}/payments',
        payload={
            'account_id': acc_checking['id'],
            'amount_cents': 20000,
            'payment_date': '2026-01-15',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200

    # Cartão da conta Reserva (include_in_balance=False): fatura aberta 18000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra cartão reserva',
            'amount_cents': 18000,
            'date_transaction': '2026-01-04',
            'credit_card_id': card_reserve['id'],
            'category_id': cat_home['id'],
        },
    )

    # --- Previsto 2026-01 ---
    # Receita pendente normal: +50000; ignorada: +8000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Freela pendente',
            'amount_cents': 50000,
            'date_transaction': '2026-01-18',
            'date_due': '2026-01-25',
            'is_effective': False,
            'account_id': acc_checking['id'],
            'category_id': cat_salary['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Devolução pendente',
            'amount_cents': 8000,
            'date_transaction': '2026-01-19',
            'date_due': '2026-01-26',
            'is_effective': False,
            'ignore_in_totals': True,
            'account_id': acc_checking['id'],
            'category_id': cat_bonus['id'],
        },
    )
    # Despesa pendente normal: -40000; ignorada: -6000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Internet pendente',
            'amount_cents': 40000,
            'date_transaction': '2026-01-20',
            'date_due': '2026-01-27',
            'is_effective': False,
            'account_id': acc_checking['id'],
            'category_id': cat_home['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Empréstimo pendente',
            'amount_cents': 6000,
            'date_transaction': '2026-01-21',
            'date_due': '2026-01-28',
            'is_effective': False,
            'ignore_in_totals': True,
            'account_id': acc_checking['id'],
            'category_id': cat_home['id'],
        },
    )
    # Transferências pendentes: interna 10000 + para Reserva 25000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Interna pendente',
            'amount_cents': 10000,
            'date_transaction': '2026-01-22',
            'date_due': '2026-01-29',
            'is_effective': False,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_wallet['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aporte pendente reserva',
            'amount_cents': 25000,
            'date_transaction': '2026-01-22',
            'date_due': '2026-01-30',
            'is_effective': False,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_savings['id'],
        },
    )

    # Orçamentos com include_in_forecast=True:
    # Despesa Alimentação: limite 150000, gasto normal 80000 (ignorado 15000
    # NÃO conta no orçamento!) -> remaining_only = 70000
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Teto Alimentação BD',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_food['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 150000,
            'include_in_forecast': True,
        },
    )
    # Orçamento de despesa sem include_in_forecast (NÃO deve impactar!)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Teto Moradia Fora Previsão',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_home['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 300000,
            'include_in_forecast': False,
        },
    )
    # Orçamento de receita com include_in_forecast=True:
    # limite 500000, receitas normais Salário (400000 + 50000 = 450000)
    # -> remaining_only = +50000
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Meta Salário BD',
            'budget_type': 'income',
            'scope': 'category',
            'category_id': cat_salary['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 500000,
            'include_in_forecast': True,
        },
    )

    # Act
    bd_res = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=1',
        headers=headers,
    )
    dash_res = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    )

    # Assert
    assert bd_res.status_code == 200, bd_res.json()
    assert dash_res.status_code == 200, dash_res.json()
    bd = bd_res.json()
    dash = dash_res.json()

    assert bd['year'] == 2026
    assert bd['month'] == 1
    assert bd['date_reference'] == 'due'
    assert bd['include_pending'] is True
    assert bd['include_opening_balance'] is True
    assert bd['budget_forecast_mode'] == 'remaining_only'

    # Consolidado
    assert bd['opening_cents'] == 150000
    assert bd['effective_income_cents'] == 400000
    assert bd['ignored_income_cents'] == 25000
    assert bd['effective_transfers_in_cents'] == 30000 + 12000
    assert bd['effective_transfers_out_cents'] == 30000 + 50000
    assert bd['effective_expense_cents'] == 80000
    assert bd['ignored_expense_cents'] == 15000
    assert bd['paid_invoices_cents'] == 20000
    assert bd['current_balance_cents'] == 422000

    # Previsto
    assert bd['pending_income_cents'] == 50000
    assert bd['pending_ignored_income_cents'] == 8000
    assert bd['pending_transfers_in_cents'] == 10000
    assert bd['pending_transfers_out_cents'] == 10000 + 25000
    assert bd['pending_expense_cents'] == 40000
    assert bd['pending_ignored_expense_cents'] == 6000
    assert bd['open_invoices_cents'] == 35000
    assert bd['forecast_budgets_income_cents'] == 50000
    assert bd['forecast_budgets_expense_cents'] == 70000
    assert bd['forecast_budgets_impact_cents'] == -20000
    assert bd['projected_balance_cents'] == 354000

    # Contas fora do saldo geral (Reserva: 500000 + 50000 - 12000 = 538000;
    # previsto: 538000 + 25000 aporte pendente - 18000 fatura = 545000)
    assert bd['excluded_accounts_balance_cents'] == 538000
    assert bd['excluded_accounts_projected_cents'] == 545000

    # Equações fecham 100% centavo por centavo e batem com balance_timeline!
    _assert_breakdown_equations_close(bd)
    assert bd['opening_cents'] == dash['balance_timeline']['opening_cents']
    assert (
        bd['current_balance_cents']
        == dash['balance_timeline']['current_cents']
    )
    assert (
        bd['projected_balance_cents']
        == dash['balance_timeline']['projected_cents']
    )

    # include_pending=false zera previsto e iguala projected == current
    bd_no_pend = api_client.get(
        '/api/v1/dashboard/balance-breakdown'
        '?year=2026&month=1&include_pending=false',
        headers=headers,
    ).json()
    _assert_breakdown_equations_close(bd_no_pend)
    assert bd_no_pend['include_pending'] is False
    assert bd_no_pend['pending_income_cents'] == 0
    assert bd_no_pend['open_invoices_cents'] == 0
    assert bd_no_pend['forecast_budgets_impact_cents'] == 0
    assert (
        bd_no_pend['projected_balance_cents']
        == bd_no_pend['current_balance_cents']
    )
    assert (
        bd_no_pend['excluded_accounts_projected_cents']
        == bd_no_pend['excluded_accounts_balance_cents']
    )


# ---------------------------------------------------------------------------
# 2. Modos de orçamento (total_marked vs remaining_only), opening e future
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_balance_config_forecast_modes_opening_and_future_accumulation(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Config',
        initial_balance_cents=200000,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Config',
            'credit_limit_cents': 300000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Receita Config',
        cat_type='income',
    )
    cat_exp = _create_category(json_request, headers, 'Despesa Config')

    # Saldo anterior efetivado em Dez/2025: +50000 -> opening em Jan = 250000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Receita Dez',
            'amount_cents': 50000,
            'date_transaction': '2025-12-10',
            'date_due': '2025-12-10',
            'date_effective': '2025-12-10',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    # Despesa pendente atrasada de Dez/2025: -30000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Boleto atrasado Dez',
            'amount_cents': 30000,
            'date_transaction': '2025-12-20',
            'date_due': '2025-12-28',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Fatura em aberto vencida em Dez/2025: -15000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra cartão Dez',
            'amount_cents': 15000,
            'date_transaction': '2025-12-03',
            'credit_card_id': card['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Movimentos de Jan/2026: +100000 efetivado, -40000 efetivado, -10000 pend
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Jan',
            'amount_cents': 100000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Gasto Jan efetivado',
            'amount_cents': 40000,
            'date_transaction': '2026-01-08',
            'date_due': '2026-01-08',
            'date_effective': '2026-01-08',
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
            'description': 'Gasto Jan pendente',
            'amount_cents': 10000,
            'date_transaction': '2026-01-15',
            'date_due': '2026-01-25',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )

    # Orçamento despesa (limite 100000, gasto total Jan = 50000 -> rem 50000)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Budget Exp Config',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_exp['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 100000,
            'include_in_forecast': True,
        },
    )
    # Orçamento de receita (limite 180000, recebido Jan = 100000 -> rem 80000)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Budget Inc Config',
            'budget_type': 'income',
            'scope': 'category',
            'category_id': cat_inc['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 180000,
            'include_in_forecast': True,
        },
    )

    # Modo 1 (default): remaining_only + include_opening_balance=True
    bd_rem = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=1',
        headers=headers,
    ).json()
    dash_rem = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    ).json()
    _assert_breakdown_equations_close(bd_rem)
    assert bd_rem['opening_cents'] == 250000
    assert bd_rem['current_balance_cents'] == 310000
    assert bd_rem['pending_expense_cents'] == 40000  # 30000 (Dez) + 10000
    assert bd_rem['open_invoices_cents'] == 15000  # fatura Dez
    assert bd_rem['forecast_budgets_income_cents'] == 80000
    assert bd_rem['forecast_budgets_expense_cents'] == 50000
    assert bd_rem['forecast_budgets_impact_cents'] == 30000
    assert bd_rem['projected_balance_cents'] == 285000
    assert (
        dash_rem['balance_timeline']['current_cents']
        == bd_rem['current_balance_cents']
    )
    assert (
        dash_rem['balance_timeline']['projected_cents']
        == bd_rem['projected_balance_cents']
    )

    # Modo 2: budget_forecast_mode='total_marked'
    patch_total = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'balance_config': {'budget_forecast_mode': 'total_marked'}},
    )
    assert patch_total.status_code == 200

    bd_tot = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=1',
        headers=headers,
    ).json()
    dash_tot = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    ).json()
    _assert_breakdown_equations_close(bd_tot)
    assert bd_tot['budget_forecast_mode'] == 'total_marked'
    assert bd_tot['forecast_budgets_income_cents'] == 180000
    assert bd_tot['forecast_budgets_expense_cents'] == 100000
    assert bd_tot['forecast_budgets_impact_cents'] == 80000
    assert bd_tot['projected_balance_cents'] == 335000
    assert (
        dash_tot['balance_timeline']['projected_cents']
        == bd_tot['projected_balance_cents']
    )

    # Modo 3: desabilitar orçamentos de receita + include_opening_balance=False
    # + accumulate_future_balance=False
    patch_flags = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={
            'balance_config': {
                'include_opening_balance': False,
                'accumulate_future_balance': False,
                'include_income_budgets_in_forecast': False,
                'include_expense_budgets_in_forecast': True,
                'budget_forecast_mode': 'remaining_only',
            }
        },
    )
    assert patch_flags.status_code == 200

    bd_no_open = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=1',
        headers=headers,
    ).json()
    dash_no_open = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    ).json()
    _assert_breakdown_equations_close(bd_no_open)
    assert bd_no_open['include_opening_balance'] is False
    assert bd_no_open['accumulate_future_balance'] is False
    # Valor real do opening preservado, mas desconsiderado no totalizador!
    assert bd_no_open['opening_cents'] == 250000
    assert dash_no_open['balance_timeline']['opening_cents'] == 250000
    assert bd_no_open['current_balance_cents'] == 60000  # 100000 - 40000
    # Sem acumular pendências/faturas anteriores de Dez:
    assert bd_no_open['pending_expense_cents'] == 10000
    assert bd_no_open['open_invoices_cents'] == 0
    assert bd_no_open['forecast_budgets_income_cents'] == 0
    assert bd_no_open['forecast_budgets_expense_cents'] == 50000
    assert bd_no_open['projected_balance_cents'] == 0  # 60000 - 10000 - 50000
    assert (
        dash_no_open['balance_timeline']['current_cents']
        == bd_no_open['current_balance_cents']
    )
    assert (
        dash_no_open['balance_timeline']['projected_cents']
        == bd_no_open['projected_balance_cents']
    )
    assert dash_no_open['balance_config']['include_opening_balance'] is False


# ---------------------------------------------------------------------------
# 3. Preferências por Perfil (PATCH deep-merge, defaults, validação e 404)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_profile_preferences_patch_deep_merge_validation_and_persistence(
    api_client,
    json_request,
    default_profile,
    company_profile,
):
    # Defaults expostos em GET /api/v1/profiles
    list_res = api_client.get('/api/v1/profiles')
    assert list_res.status_code == 200
    pessoal = next(p for p in list_res.json() if p['id'] == default_profile.id)
    prefs = pessoal['preferences']
    assert prefs['privacy_mode_default'] is False
    assert prefs['show_percentages_in_privacy'] is True
    assert prefs['dashboard_layout'] is None
    assert prefs['balance_config'] == {
        'include_opening_balance': True,
        'accumulate_future_balance': True,
        'hero_secondary_mode': 'opening_projected',
        'include_income_budgets_in_forecast': True,
        'include_expense_budgets_in_forecast': True,
        'budget_forecast_mode': 'remaining_only',
        'sparkline_enabled': True,
        'sparkline_show_y_axis': False,
        'sparkline_period': 'last_7_days',
        'sparkline_x_axis': 'month_days',
        'sparkline_date_reference': 'due',
        'sparkline_only_variable': False,
    }

    # Primeiro PATCH parcial (nested + top-level + dashboard_layout)
    first_patch = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={
            'balance_config': {
                'hero_secondary_mode': 'income_expense',
                'sparkline_period': 'current_week',
                'sparkline_only_variable': True,
            },
            'privacy_mode_default': True,
            'dashboard_layout': {
                'order': ['hero', 'kpis', 'accounts'],
                'hidden': ['cash_flow'],
            },
        },
    )
    assert first_patch.status_code == 200, first_patch.json()
    first_data = first_patch.json()
    assert (
        first_data['balance_config']['hero_secondary_mode'] == 'income_expense'
    )
    assert first_data['balance_config']['sparkline_period'] == 'current_week'
    assert first_data['balance_config']['sparkline_only_variable'] is True
    assert first_data['balance_config']['include_opening_balance'] is True
    assert first_data['privacy_mode_default'] is True
    assert first_data['dashboard_layout'] == {
        'order': ['hero', 'kpis', 'accounts'],
        'hidden': ['cash_flow'],
    }

    # Segundo PATCH parcial deve fazer deep-merge sem apagar campos anteriores!
    second_patch = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={
            'balance_config': {
                'sparkline_show_y_axis': True,
            },
            'show_percentages_in_privacy': False,
        },
    )
    assert second_patch.status_code == 200, second_patch.json()
    second_data = second_patch.json()
    assert (
        second_data['balance_config']['hero_secondary_mode']
        == 'income_expense'
    )
    assert second_data['balance_config']['sparkline_period'] == 'current_week'
    assert second_data['balance_config']['sparkline_only_variable'] is True
    assert second_data['balance_config']['sparkline_show_y_axis'] is True
    assert second_data['privacy_mode_default'] is True
    assert second_data['show_percentages_in_privacy'] is False
    assert second_data['dashboard_layout'] == {
        'order': ['hero', 'kpis', 'accounts'],
        'hidden': ['cash_flow'],
    }

    # Limpar dashboard_layout explicitamente com null
    clear_layout = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'dashboard_layout': None},
    )
    assert clear_layout.status_code == 200
    assert clear_layout.json()['dashboard_layout'] is None
    assert clear_layout.json()['balance_config']['sparkline_show_y_axis'] is (
        True
    )

    # Persistência no banco e isolamento em relação ao company_profile
    default_profile.refresh_from_db()
    company_profile.refresh_from_db()
    assert default_profile.preferences_json['privacy_mode_default'] is True
    assert company_profile.preferences_json == {}

    # Validação de enums inválidos (422) e perfil inexistente (404)
    bad_enum = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'balance_config': {'budget_forecast_mode': 'invalido'}},
    )
    assert bad_enum.status_code == 422

    bad_period = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'balance_config': {'sparkline_period': 'next_30_days'}},
    )
    assert bad_period.status_code == 422

    missing_profile = json_request(
        'patch',
        '/api/v1/profiles/999999/preferences',
        payload={'privacy_mode_default': True},
    )
    assert missing_profile.status_code == 404
    assert missing_profile.json()['code'] == 'PROFILE_NOT_FOUND'


# ---------------------------------------------------------------------------
# 4. Sparkline do Dashboard (last_7_days, current_week, only_variable, ref)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_dashboard_balance_sparkline_periods_reference_and_only_variable(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Sparkline',
        initial_balance_cents=100000,
    )
    cat_exp = _create_category(json_request, headers, 'Despesa Spark')
    cat_inc = _create_category(
        json_request,
        headers,
        'Receita Spark',
        cat_type='income',
    )

    # Mês passado: Jan/2026 (31 dias; 2026-01-31 é Sábado!)
    # last_7_days => 2026-01-25 (Dom) .. 2026-01-31 (Sáb)
    # current_week contendo 2026-01-31 => 2026-01-26 (Seg) .. 2026-02-01 (Dom)

    # 1) Despesa fixa no dia 27/01: -30000 (excluída se only_variable=True)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel Spark',
            'amount_cents': 30000,
            'date_transaction': '2026-01-27',
            'date_due': '2026-01-27',
            'date_effective': '2026-01-27',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )
    # 2) Despesa variável com date_transaction=26/01 e date_due=29/01: -10000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Café variável',
            'amount_cents': 10000,
            'date_transaction': '2026-01-26',
            'date_due': '2026-01-29',
            'date_effective': '2026-01-29',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # 3) Receita variável no dia 01/02 (Domingo da current_week!): +25000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Bônus Domingo',
            'amount_cents': 25000,
            'date_transaction': '2026-02-01',
            'date_due': '2026-02-01',
            'date_effective': '2026-02-01',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )

    # Caso A: default (last_7_days, date_reference='due', only_variable=False)
    dash_default = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    ).json()
    spark_a = dash_default['balance_sparkline']
    assert len(spark_a) == 7
    assert [p['date'] for p in spark_a] == [
        '2026-01-25',
        '2026-01-26',
        '2026-01-27',
        '2026-01-28',
        '2026-01-29',
        '2026-01-30',
        '2026-01-31',
    ]
    assert spark_a[0]['label_month_day'] == '25/01'
    assert spark_a[0]['label_weekday'] == 'Dom'
    assert spark_a[-1]['label_month_day'] == '31/01'
    assert spark_a[-1]['label_weekday'] == 'Sáb'

    by_date_a = {p['date']: p for p in spark_a}
    assert by_date_a['2026-01-25']['balance_cents'] == 100000
    assert by_date_a['2026-01-27']['delta_cents'] == -30000
    assert by_date_a['2026-01-27']['balance_cents'] == 70000
    assert by_date_a['2026-01-29']['delta_cents'] == -10000
    assert by_date_a['2026-01-29']['balance_cents'] == 60000
    assert by_date_a['2026-01-31']['balance_cents'] == 60000

    for idx in range(1, len(spark_a)):
        assert spark_a[idx]['balance_cents'] == (
            spark_a[idx - 1]['balance_cents'] + spark_a[idx]['delta_cents']
        )

    # Caso B: only_variable=True + date_reference='transaction'
    json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={
            'balance_config': {
                'sparkline_only_variable': True,
                'sparkline_date_reference': 'transaction',
            }
        },
    )
    dash_var = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    ).json()
    spark_b = dash_var['balance_sparkline']
    assert len(spark_b) == 7
    by_date_b = {p['date']: p for p in spark_b}
    # Despesa fixa de 27/01 NÃO entra; café variável cai em 26/01!
    assert by_date_b['2026-01-26']['delta_cents'] == -10000
    assert by_date_b['2026-01-26']['balance_cents'] == 90000
    assert by_date_b['2026-01-27']['delta_cents'] == 0
    assert by_date_b['2026-01-29']['delta_cents'] == 0
    assert by_date_b['2026-01-31']['balance_cents'] == 90000

    # Caso C: sparkline_period='current_week' (Seg 26/01 -> Dom 01/02)
    json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={
            'balance_config': {
                'sparkline_period': 'current_week',
                'sparkline_only_variable': False,
                'sparkline_date_reference': 'due',
            }
        },
    )
    dash_week = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    ).json()
    spark_c = dash_week['balance_sparkline']
    assert len(spark_c) == 7
    assert [p['label_weekday'] for p in spark_c] == [
        'Seg',
        'Ter',
        'Qua',
        'Qui',
        'Sex',
        'Sáb',
        'Dom',
    ]
    assert spark_c[0]['date'] == '2026-01-26'
    assert spark_c[-1]['date'] == '2026-02-01'
    assert spark_c[-1]['delta_cents'] == 25000
    assert spark_c[-1]['balance_cents'] == 85000

    # Caso D: mês corrente termina exatamente em hoje no modo last_7_days
    today = timezone.localdate()
    json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'balance_config': {'sparkline_period': 'last_7_days'}},
    )
    dash_today = api_client.get(
        f'/api/v1/dashboard?year={today.year}&month={today.month}',
        headers=headers,
    ).json()
    assert len(dash_today['balance_sparkline']) == 7
    assert dash_today['balance_sparkline'][-1]['date'] == today.isoformat()

    # Caso E: sparkline_enabled=False retorna lista vazia
    json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'balance_config': {'sparkline_enabled': False}},
    )
    dash_off = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    ).json()
    assert dash_off['balance_sparkline'] == []


# ---------------------------------------------------------------------------
# 5. Semântica completa de ignore_in_totals (CRUD, recorrências, KPIs, etc.)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_ignore_in_totals_crud_recurrence_kpis_analytics_reports_and_budgets(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Ignore',
        initial_balance_cents=100000,
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Receita Ignore',
        cat_type='income',
    )
    cat_exp = _create_category(json_request, headers, 'Despesa Ignore')

    # Receita normal (200000) + receita ignorada (75000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Normal',
            'amount_cents': 200000,
            'date_transaction': '2026-03-05',
            'date_due': '2026-03-05',
            'date_effective': '2026-03-05',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    ignored_inc = _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Reembolso Ignorado',
            'amount_cents': 75000,
            'date_transaction': '2026-03-06',
            'date_due': '2026-03-06',
            'date_effective': '2026-03-06',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    assert ignored_inc['ignore_in_totals'] is True

    # Despesa normal (50000) + despesa fixa ignorada (20000/mês)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Despesa Normal',
            'amount_cents': 50000,
            'date_transaction': '2026-03-10',
            'date_due': '2026-03-10',
            'date_effective': '2026-03-10',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    fixed_ignored = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Repasse Fixo Ignorado',
            'amount_cents': 20000,
            'date_transaction': '2026-03-12',
            'date_due': '2026-03-12',
            'date_effective': '2026-03-12',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )
    assert fixed_ignored['ignore_in_totals'] is True

    # Orçamento de despesa em Mar/2026 deve somar apenas 50000 (não 70000!)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Orçamento Ignore',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_exp['id'],
            'period_type': 'monthly',
            'start_month': '2026-03',
            'limit_cents': 100000,
        },
    )

    # Assert Dashboard KPIs, hero_income/expense, ranking, recorrência, saldo
    dash = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=headers,
    ).json()
    # Saldo bancário real INCLUI as transações ignoradas!
    # 100000 + 200000 + 75000 - 50000 - 20000 = 305000
    assert dash['balance_timeline']['current_cents'] == 305000
    assert dash['kpis']['accounts_balance']['amount_cents'] == 305000
    # KPIs e hero EXCLUEM as transações ignoradas!
    assert dash['kpis']['total_received']['amount_cents'] == 200000
    assert dash['kpis']['total_spent']['amount_cents'] == 50000
    assert dash['hero_income_cents'] == 200000
    assert dash['hero_expense_cents'] == 50000
    assert dash['category_ranking_total_cents'] == 50000
    assert dash['expenses_by_recurrence']['total_cents'] == 50000
    assert dash['budgets'][0]['spent_total_cents'] == 50000

    # Assert Analytics & Relatório detalhado também excluem ignoradas
    analytics = api_client.get(
        '/api/v1/analytics/overview?year=2026&month=3&tab=expense',
        headers=headers,
    ).json()
    assert analytics['total_cents'] == 50000

    report_res = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'all',
            'date_start': '2026-03-01',
            'date_end': '2026-03-31',
        },
        headers=headers,
    )
    assert report_res.status_code == 200
    rep = report_res.json()
    assert rep['total_income_cents'] == 200000
    assert rep['total_expense_cents'] == 50000

    # Assert Listagem de transações exibe itens ignorados mas exclui do summary
    tx_list = api_client.get(
        '/api/v1/transactions?year=2026&month=3',
        headers=headers,
    ).json()
    assert tx_list['total'] == 4
    assert tx_list['summary']['income_effective_cents'] == 200000
    assert tx_list['summary']['expense_effective_cents'] == 50000

    # Assert Detalhamento do saldo separa em ignored_income / ignored_expense
    bd = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=3',
        headers=headers,
    ).json()
    _assert_breakdown_equations_close(bd)
    assert bd['effective_income_cents'] == 200000
    assert bd['ignored_income_cents'] == 75000
    assert bd['effective_expense_cents'] == 50000
    assert bd['ignored_expense_cents'] == 20000
    assert bd['current_balance_cents'] == 305000

    # Materialização de recorrência fixa em Abr e Mai preserva ignore_in_totals
    apr_list = api_client.get(
        '/api/v1/transactions?year=2026&month=4',
        headers=headers,
    ).json()
    apr_fixed = next(
        item
        for item in apr_list['items']
        if item['description'] == 'Repasse Fixo Ignorado'
    )
    assert apr_fixed['ignore_in_totals'] is True

    may_list = api_client.get(
        '/api/v1/transactions?year=2026&month=5',
        headers=headers,
    ).json()
    may_fixed = next(
        item
        for item in may_list['items']
        if item['description'] == 'Repasse Fixo Ignorado'
    )
    assert may_fixed['ignore_in_totals'] is True

    # PATCH scope='this_and_future' em Abr -> Abr e Mai viram False, Mar True!
    patch_future = json_request(
        'patch',
        f'/api/v1/transactions/{apr_fixed["id"]}?scope=this_and_future',
        payload={'ignore_in_totals': False},
        headers=headers,
    )
    assert patch_future.status_code == 200
    assert patch_future.json()['ignore_in_totals'] is False
    assert (
        Transaction.objects.get(pk=fixed_ignored['id']).ignore_in_totals
        is True
    )
    assert (
        Transaction.objects.get(pk=may_fixed['id']).ignore_in_totals is False
    )

    # Materialização de Jun/2026 pela nova regra herda False!
    jun_list = api_client.get(
        '/api/v1/transactions?year=2026&month=6',
        headers=headers,
    ).json()
    jun_fixed = next(
        item
        for item in jun_list['items']
        if item['description'] == 'Repasse Fixo Ignorado'
    )
    assert jun_fixed['ignore_in_totals'] is False

    # PATCH scope='only_this' em Jun -> apenas Jun vira True, Mai segue False
    patch_only = json_request(
        'patch',
        f'/api/v1/transactions/{jun_fixed["id"]}?scope=only_this',
        payload={'ignore_in_totals': True},
        headers=headers,
    )
    assert patch_only.status_code == 200
    assert patch_only.json()['ignore_in_totals'] is True
    assert (
        Transaction.objects.get(pk=may_fixed['id']).ignore_in_totals is False
    )

    # PATCH scope='all' em parcela (installment) propaga para todas as parcelas
    inst_first = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra Parcelada Ignore',
            'amount_cents': 60000,
            'date_transaction': '2026-07-05',
            'date_due': '2026-07-05',
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'total_installments': 2,
                'amount_mode': 'total_divided',
            },
            'ignore_in_totals': True,
        },
    )
    rule_id = inst_first['recurrence_rule_id']
    assert (
        Transaction.objects.filter(
            recurrence_rule_id=rule_id,
            ignore_in_totals=True,
        ).count()
        == 2
    )
    patch_all = json_request(
        'patch',
        f'/api/v1/transactions/{inst_first["id"]}?scope=all',
        payload={'ignore_in_totals': False},
        headers=headers,
    )
    assert patch_all.status_code == 200
    assert (
        Transaction.objects.filter(
            recurrence_rule_id=rule_id,
            ignore_in_totals=False,
        ).count()
        == 2
    )


# ---------------------------------------------------------------------------
# 6. Portabilidade de Backups antigos (sem ignore_in_totals / preferences_json)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_legacy_backup_without_ignore_in_totals_and_preferences_json(
    tmp_path: Path,
):
    legacy_db = tmp_path / 'legacy_v1.sqlite3'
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
            CREATE TABLE accounts (
                id INTEGER PRIMARY KEY,
                profile_id INTEGER NOT NULL,
                name VARCHAR(100) NOT NULL,
                account_type VARCHAR(20) NOT NULL,
                institution VARCHAR(40),
                icon VARCHAR(40) NOT NULL,
                color VARCHAR(20) NOT NULL,
                initial_balance_cents BIGINT NOT NULL,
                include_in_balance BOOLEAN NOT NULL,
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
                type VARCHAR(20) NOT NULL,
                icon VARCHAR(40) NOT NULL,
                color VARCHAR(20) NOT NULL,
                is_archived BOOLEAN NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            );
            CREATE TABLE transactions (
                id INTEGER PRIMARY KEY,
                profile_id INTEGER NOT NULL,
                type VARCHAR(20) NOT NULL,
                description VARCHAR(200) NOT NULL,
                amount_cents BIGINT NOT NULL,
                date_transaction DATE NOT NULL,
                date_due DATE NOT NULL,
                date_effective DATE,
                is_effective BOOLEAN NOT NULL,
                account_id INTEGER,
                destination_account_id INTEGER,
                credit_card_id INTEGER,
                invoice_id INTEGER,
                category_id INTEGER,
                recurrence_type VARCHAR(20) NOT NULL,
                recurrence_rule_id INTEGER,
                occurrence_date DATE,
                installment_number INTEGER,
                installment_total INTEGER,
                is_recurrence_override BOOLEAN NOT NULL,
                notes TEXT,
                attachment_path VARCHAR(500),
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            );
            INSERT INTO profiles VALUES (
                1, 'Legado', 'user', '#2563EB', 1, 0,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            INSERT INTO accounts VALUES (
                1, 1, 'Conta Legada', 'checking', NULL, 'landmark',
                '#2563EB', 10000, 1, 1, 0,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            INSERT INTO categories VALUES (
                1, 1, NULL, 'Outros', 'expense', 'tag', '#64748B', 0,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            INSERT INTO transactions VALUES (
                1, 1, 'expense', 'Café legado', 1500,
                '2026-01-05', '2026-01-05', '2026-01-05', 1,
                1, NULL, NULL, NULL, 1,
                'variable', NULL, NULL, NULL, NULL, 0,
                NULL, NULL,
                '2026-01-05T10:00:00+00:00', '2026-01-05T10:00:00+00:00'
            );
            """
        )
        conn.commit()

    # Extrair e carregar backup antigo SQLite -> defaults aplicados sem erro
    extracted = importer.extract_sqlite_to_portable_payload(legacy_db)
    assert extracted['tables']['profiles'][0]['preferences_json'] == {}
    assert extracted['tables']['transactions'][0]['ignore_in_totals'] is False

    importer.load_portable_payload_into_db(extracted)
    restored_profile = Profile.objects.get(pk=1)
    assert restored_profile.preferences_json == {}
    restored_tx = Transaction.objects.get(pk=1)
    assert restored_tx.ignore_in_totals is False

    # Roundtrip preservando preferences_json customizado e ignore_in_totals
    restored_profile.preferences_json = {
        'privacy_mode_default': True,
        'balance_config': {'budget_forecast_mode': 'total_marked'},
    }
    restored_profile.save(update_fields=['preferences_json'])
    restored_tx.ignore_in_totals = True
    restored_tx.save(update_fields=['ignore_in_totals'])

    exported = importer.export_portable_json_payload()
    assert exported['tables']['profiles'][0]['preferences_json'] == {
        'privacy_mode_default': True,
        'balance_config': {'budget_forecast_mode': 'total_marked'},
    }
    assert exported['tables']['transactions'][0]['ignore_in_totals'] is True

    # Reset em memória e recarga completa via load_portable_payload_into_db
    Account.objects.filter(pk=1).update(name='Alterado')
    importer.load_portable_payload_into_db(exported)
    reloaded_profile = Profile.objects.get(pk=1)
    assert reloaded_profile.preferences_json == {
        'privacy_mode_default': True,
        'balance_config': {'budget_forecast_mode': 'total_marked'},
    }
    assert Transaction.objects.get(pk=1).ignore_in_totals is True
    assert Account.objects.get(pk=1).name == 'Conta Legada'
    assert isinstance(date(2026, 1, 5), date)
