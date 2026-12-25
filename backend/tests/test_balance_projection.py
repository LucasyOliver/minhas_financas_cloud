from __future__ import annotations

import pytest
from apps.cards.models import CardInvoice
from apps.transactions.models import (
    RecurrenceException,
    RecurrenceRule,
    Transaction,
)
from django.db import connection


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
    parent_id: int | None = None,
) -> dict:
    payload: dict = {'name': name, 'type': cat_type}
    if parent_id is not None:
        payload['parent_id'] = parent_id
    res = json_request(
        'post',
        '/api/v1/categories',
        payload=payload,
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


def _assert_projection_invariants(data: dict) -> None:
    points = data['points']
    assert len(points) == data['months_count']
    assert data['months_count'] >= 1

    prev_balance = data['opening_balance_cents']
    total_income = 0
    total_expense = 0

    for point in points:
        expected_income = (
            point['materialized_income_cents']
            + point['virtual_recurrence_income_cents']
            + point['budget_income_cents']
        )
        expected_expense = (
            point['materialized_expense_cents']
            + point['virtual_recurrence_expense_cents']
            + point['card_invoices_cents']
            + point['budget_expense_cents']
        )
        assert point['income_cents'] == expected_income
        assert point['expense_cents'] == expected_expense
        assert point['net_cents'] == expected_income - expected_expense
        assert point['projected_balance_cents'] == (
            prev_balance + point['net_cents']
        )
        prev_balance = point['projected_balance_cents']
        total_income += point['income_cents']
        total_expense += point['expense_cents']

    assert data['total_income_cents'] == total_income
    assert data['total_expense_cents'] == total_expense
    assert data['total_net_cents'] == total_income - total_expense
    assert (
        data['ending_balance_cents'] == (points[-1]['projected_balance_cents'])
    )
    assert data['ending_balance_cents'] == (
        data['opening_balance_cents'] + data['total_net_cents']
    )

    lowest = min(points, key=lambda p: p['projected_balance_cents'])
    highest = max(points, key=lambda p: p['projected_balance_cents'])
    assert data['lowest_balance_cents'] == lowest['projected_balance_cents']
    assert data['lowest_balance_month'] == lowest['month']
    assert data['highest_balance_cents'] == highest['projected_balance_cents']
    assert data['highest_balance_month'] == highest['month']
    assert data['has_negative_balance'] is (
        lowest['projected_balance_cents'] < 0
    )


# ---------------------------------------------------------------------------
# 1. Invariante matemática + 100% read-only + consistência com breakdown
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_projection_invariants_readonly_and_breakdown_consistency(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)

    acc_checking = _create_account(
        json_request,
        headers,
        'Conta Principal Proj',
        initial_balance_cents=100000,
        include_in_balance=True,
    )
    acc_wallet = _create_account(
        json_request,
        headers,
        'Carteira Proj',
        account_type='wallet',
        initial_balance_cents=25000,
        include_in_balance=True,
    )
    acc_reserve = _create_account(
        json_request,
        headers,
        'Reserva Proj',
        account_type='savings',
        initial_balance_cents=500000,
        include_in_balance=False,
    )
    acc_archived = _create_account(
        json_request,
        headers,
        'Conta Arquivada Proj',
        initial_balance_cents=999999,
        include_in_balance=True,
    )
    assert (
        api_client.post(
            f'/api/v1/accounts/{acc_archived["id"]}/archive',
            headers=headers,
        ).status_code
        == 200
    )

    card_main = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Proj',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc_checking['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )

    cat_salary = _create_category(
        json_request,
        headers,
        'Salário Proj',
        cat_type='income',
    )
    cat_food = _create_category(json_request, headers, 'Alimentação Proj')
    cat_home = _create_category(json_request, headers, 'Moradia Proj')

    # Movimento anterior efetivado (Dez/2025): +40000 -> opening = 165000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Bônus Dez',
            'amount_cents': 40000,
            'date_transaction': '2025-12-20',
            'date_due': '2025-12-20',
            'date_effective': '2025-12-20',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_salary['id'],
        },
    )

    # Salário fixo mensal a partir de Jan/2026: R$ 5.000,00
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Mensal',
            'amount_cents': 500000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_salary['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )

    # Transferência interna em Jan/2026 (neutra: Checking -> Wallet)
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
    # Transferência de saída para Reserva (-50000 em materialized_expense)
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
            'destination_account_id': acc_reserve['id'],
        },
    )
    # Transferência de entrada da Reserva (+15000 em materialized_income)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Resgate reserva',
            'amount_cents': 15000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-12',
            'is_effective': False,
            'account_id': acc_reserve['id'],
            'destination_account_id': acc_checking['id'],
        },
    )

    # Compra cartão em Jan/2026 (60000) com pagamento parcial de 25000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Supermercado cartão',
            'amount_cents': 60000,
            'date_transaction': '2026-01-03',
            'credit_card_id': card_main['id'],
            'category_id': cat_food['id'],
        },
    )
    inv_jan = api_client.get(
        f'/api/v1/cards/{card_main["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_jan["summary"]["id"]}/payments',
        payload={
            'account_id': acc_checking['id'],
            'amount_cents': 25000,
            'payment_date': '2026-01-15',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200

    # Despesa em conta em Jan/2026
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel Jan',
            'amount_cents': 150000,
            'date_transaction': '2026-01-08',
            'date_due': '2026-01-08',
            'is_effective': False,
            'account_id': acc_checking['id'],
            'category_id': cat_home['id'],
        },
    )

    # Orçamento de Alimentação em previsão (100000; gasto Jan = 60000 cartão)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Teto Alimentação Proj',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_food['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 100000,
            'include_in_forecast': True,
        },
    )

    # Captura contagens do banco ANTES de chamar a projeção
    tx_count_before = Transaction.objects.count()
    inv_count_before = CardInvoice.objects.count()
    rule_count_before = RecurrenceRule.objects.count()
    exc_count_before = RecurrenceException.objects.count()

    write_statements: list[str] = []

    def _audit_readonly(execute, sql, params, many, context):
        verb = sql.lstrip().split(None, 1)[0].upper() if sql.strip() else ''
        if verb in {'INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'ALTER', 'DROP'}:
            write_statements.append(sql)
        return execute(sql, params, many, context)

    with connection.execute_wrapper(_audit_readonly):
        res = api_client.get(
            '/api/v1/analytics/projection?year=2026&month=1&months=12',
            headers=headers,
        )

    assert res.status_code == 200, res.json()
    data = res.json()

    # Garantia 100% READ-ONLY (zero escritas SQL e contagens idênticas!)
    assert write_statements == []
    assert Transaction.objects.count() == tx_count_before
    assert CardInvoice.objects.count() == inv_count_before
    assert RecurrenceRule.objects.count() == rule_count_before
    assert RecurrenceException.objects.count() == exc_count_before

    _assert_projection_invariants(data)

    assert data['start_year'] == 2026
    assert data['start_month'] == 1
    assert data['months_count'] == 12
    assert data['include_opening_balance'] is True
    assert data['include_budgets'] is True
    assert data['budget_forecast_mode'] == 'remaining_only'
    assert data['actual_opening_balance_cents'] == 165000
    assert data['opening_balance_cents'] == 165000

    # Verifica Jan/2026 (mês 0) batendo 100% com balance-breakdown!
    p0 = data['points'][0]
    assert p0['month'] == '2026-01'
    assert p0['year'] == 2026
    assert p0['month_number'] == 1
    assert p0['label'] == 'Jan/26'
    assert p0['materialized_income_cents'] == 500000 + 15000
    assert p0['virtual_recurrence_income_cents'] == 0
    assert p0['budget_income_cents'] == 0
    assert p0['materialized_expense_cents'] == 150000 + 50000
    assert p0['virtual_recurrence_expense_cents'] == 0
    # 25000 pago + 35000 aberto = 60000 (sem dupla contagem!)
    assert p0['card_invoices_cents'] == 60000
    # 100000 limite - 60000 compra cartão = 40000 restante
    assert p0['budget_expense_cents'] == 40000

    bd = api_client.get(
        '/api/v1/dashboard/balance-breakdown?year=2026&month=1',
        headers=headers,
    ).json()
    assert data['actual_opening_balance_cents'] == bd['opening_cents']
    assert p0['projected_balance_cents'] == bd['projected_balance_cents']

    # Meses futuros (Fev..Dez/2026): salário virtual 500000 + orçamento 100000
    for idx in range(1, 12):
        pt = data['points'][idx]
        assert pt['materialized_income_cents'] == 0
        assert pt['virtual_recurrence_income_cents'] == 500000
        assert pt['budget_expense_cents'] == 100000
        assert pt['net_cents'] == 400000
    assert data['points'][-1]['label'] == 'Dez/26'


# ---------------------------------------------------------------------------
# 2. Recorrências fixas: materializado, RecurrenceException skip, virtual e
#    respeito a end_date (conta, cartão e transferência)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_projection_fixed_recurrences_no_duplication_skip_and_end_date(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)

    acc = _create_account(
        json_request,
        headers,
        'Conta Fixas',
        initial_balance_cents=200000,
    )
    acc_reserve = _create_account(
        json_request,
        headers,
        'Reserva Fixas',
        account_type='savings',
        include_in_balance=False,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Assinaturas',
            'credit_limit_cents': 300000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_exp = _create_category(json_request, headers, 'Assinaturas Fixas')

    # Regra fixa em conta: Jan..Jun/2026 (R$ 200,00)
    tx_jan = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Academia',
            'amount_cents': 20000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
            'recurrence_type': 'fixed',
            'recurrence': {
                'frequency': 'monthly',
                'interval_count': 1,
                'end_date': '2026-06-10',
            },
        },
    )
    rule_id = tx_jan['recurrence_rule_id']
    assert rule_id is not None

    # Materializa Fev/2026 listando lançamentos de Fev e deleta APENAS Fev
    # (gera RecurrenceException skip em 2026-02-10!)
    feb_list = api_client.get(
        '/api/v1/transactions?year=2026&month=2',
        headers=headers,
    ).json()
    feb_gym = next(
        t for t in feb_list['items'] if t['recurrence_rule_id'] == rule_id
    )
    del_res = api_client.delete(
        f'/api/v1/transactions/{feb_gym["id"]}?scope=only_this',
        headers=headers,
    )
    assert del_res.status_code == 204
    assert RecurrenceException.objects.filter(
        recurrence_rule_id=rule_id,
    ).exists()

    # Regra fixa no cartão (dia 15 > closing_day 10 -> cai na fatura seguinte!)
    # start_date=2026-01-15 -> 1ª ocorrência (Jan 15) materializada na fatura
    # de Fev/2026; ocorrências Fev 15..Abr 15 virtuais nas faturas Mar..Mai!
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Streaming',
            'amount_cents': 5000,
            'date_transaction': '2026-01-15',
            'credit_card_id': card['id'],
            'category_id': cat_exp['id'],
            'recurrence_type': 'fixed',
            'recurrence': {
                'frequency': 'monthly',
                'interval_count': 1,
                'end_date': '2026-04-15',
            },
        },
    )

    # Regra fixa de transferência (Conta -> Reserva, R$ 100 em Jan..Mar)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aporte Fixo',
            'amount_cents': 10000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'is_effective': False,
            'account_id': acc['id'],
            'destination_account_id': acc_reserve['id'],
            'recurrence_type': 'fixed',
            'recurrence': {
                'frequency': 'monthly',
                'interval_count': 1,
                'end_date': '2026-03-05',
            },
        },
    )

    tx_count_before = Transaction.objects.count()

    res = api_client.get(
        '/api/v1/analytics/projection?year=2026&month=1&months=8',
        headers=headers,
    )
    assert res.status_code == 200, res.json()
    data = res.json()
    assert Transaction.objects.count() == tx_count_before
    _assert_projection_invariants(data)

    by_month = {p['month']: p for p in data['points']}

    # Jan/2026: Academia (20000) + Aporte (10000) materializados; 0 virtual!
    assert by_month['2026-01']['materialized_expense_cents'] == 30000
    assert by_month['2026-01']['virtual_recurrence_expense_cents'] == 0
    assert by_month['2026-01']['card_invoices_cents'] == 0

    # Fev/2026: Academia SKIPPED (exception -> 0!), Aporte virtual (10000),
    # Streaming compra Jan 15 já materializada na fatura de Fev (5000)!
    assert by_month['2026-02']['materialized_expense_cents'] == 0
    assert by_month['2026-02']['virtual_recurrence_expense_cents'] == 10000
    assert by_month['2026-02']['card_invoices_cents'] == 5000

    # Mar/2026: Academia virtual (20000) + Aporte virtual (10000)
    # + Streaming compra Fev 15 virtual (5000) = 35000
    assert by_month['2026-03']['materialized_expense_cents'] == 0
    assert by_month['2026-03']['virtual_recurrence_expense_cents'] == 35000
    assert by_month['2026-03']['card_invoices_cents'] == 0

    # Abr/2026: Academia virtual (20000) + Streaming compra Mar 15 (5000)
    # (Aporte terminou em Mar!)
    assert by_month['2026-04']['virtual_recurrence_expense_cents'] == 25000

    # Mai/2026: Academia virtual (20000) + Streaming compra Abr 15 (5000)
    assert by_month['2026-05']['virtual_recurrence_expense_cents'] == 25000

    # Jun/2026: Apenas Academia virtual (20000) (Streaming terminou Abr 15!)
    assert by_month['2026-06']['virtual_recurrence_expense_cents'] == 20000

    # Jul/2026 e Ago/2026: Tudo encerrado após end_date!
    assert by_month['2026-07']['virtual_recurrence_expense_cents'] == 0
    assert by_month['2026-07']['expense_cents'] == 0
    assert by_month['2026-08']['expense_cents'] == 0


# ---------------------------------------------------------------------------
# 3. Compras parceladas no cartão de crédito (meses 1..N e desaparece em N+1)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_projection_credit_card_installments_without_double_counting(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)

    acc = _create_account(
        json_request,
        headers,
        'Conta Parcelas',
        initial_balance_cents=300000,
    )
    acc_excluded = _create_account(
        json_request,
        headers,
        'Reserva Parcelas',
        account_type='savings',
        include_in_balance=False,
    )
    card_main = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Parcelas',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    card_excluded = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Fora Saldo',
            'credit_limit_cents': 200000,
            'default_payment_account_id': acc_excluded['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_tech = _create_category(json_request, headers, 'Eletrônicos')

    # Compra parcelada 4x de R$ 100,00 (total R$ 400,00) em 2026-01-04
    # (antes do fechamento dia 10 -> faturas Jan, Fev, Mar, Abr/2026)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Notebook 4x',
            'amount_cents': 40000,
            'date_transaction': '2026-01-04',
            'credit_card_id': card_main['id'],
            'category_id': cat_tech['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'frequency': 'monthly',
                'interval_count': 1,
                'total_installments': 4,
                'start_installment': 1,
                'amount_mode': 'total_divided',
            },
        },
    )

    # Compra em cartão de conta excluída (NÃO deve impactar projeção geral!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra cartão excluído',
            'amount_cents': 50000,
            'date_transaction': '2026-01-04',
            'credit_card_id': card_excluded['id'],
            'category_id': cat_tech['id'],
        },
    )

    # Paga 4000 (parcial) da fatura de Jan/2026 -> 4000 pago + 6000 aberto
    inv_jan = api_client.get(
        f'/api/v1/cards/{card_main["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_jan["summary"]["id"]}/payments',
        payload={
            'account_id': acc['id'],
            'amount_cents': 4000,
            'payment_date': '2026-01-18',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200

    res = api_client.get(
        '/api/v1/analytics/projection?year=2026&month=1&months=6',
        headers=headers,
    )
    assert res.status_code == 200, res.json()
    data = res.json()
    _assert_projection_invariants(data)

    # Meses 1..4: exatamente 10000 cada em card_invoices_cents e 0 duplicação
    for idx in range(4):
        pt = data['points'][idx]
        assert pt['card_invoices_cents'] == 10000
        assert pt['materialized_expense_cents'] == 0
        assert pt['virtual_recurrence_expense_cents'] == 0

    # Meses 5 e 6 (N+1, N+2): parcelas encerradas!
    assert data['points'][4]['card_invoices_cents'] == 0
    assert data['points'][5]['card_invoices_cents'] == 0
    assert data['ending_balance_cents'] == 300000 - 40000


# ---------------------------------------------------------------------------
# 4. Toggle include_opening_balance=False vs True
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_projection_toggle_include_opening_balance(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)

    acc = _create_account(
        json_request,
        headers,
        'Conta Opening',
        initial_balance_cents=400000,
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Salário Opening',
        cat_type='income',
    )
    cat_exp = _create_category(json_request, headers, 'Despesa Opening')

    # Movimento anterior efetivado (+100000) -> actual_opening = 500000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Reserva Dez',
            'amount_cents': 100000,
            'date_transaction': '2025-12-15',
            'date_due': '2025-12-15',
            'date_effective': '2025-12-15',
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
            'description': 'Despesa Jan',
            'amount_cents': 75000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )

    with_open = api_client.get(
        '/api/v1/analytics/projection'
        '?year=2026&month=1&months=3&include_opening_balance=true',
        headers=headers,
    ).json()
    without_open = api_client.get(
        '/api/v1/analytics/projection'
        '?year=2026&month=1&months=3&include_opening_balance=false',
        headers=headers,
    ).json()

    _assert_projection_invariants(with_open)
    _assert_projection_invariants(without_open)

    assert with_open['include_opening_balance'] is True
    assert with_open['actual_opening_balance_cents'] == 500000
    assert with_open['opening_balance_cents'] == 500000
    assert with_open['points'][0]['projected_balance_cents'] == 425000

    assert without_open['include_opening_balance'] is False
    assert without_open['actual_opening_balance_cents'] == 500000
    assert without_open['opening_balance_cents'] == 0
    assert without_open['points'][0]['projected_balance_cents'] == -75000
    assert without_open['has_negative_balance'] is True

    for p_with, p_without in zip(
        with_open['points'],
        without_open['points'],
        strict=True,
    ):
        assert (
            p_with['projected_balance_cents'] - 500000
            == (p_without['projected_balance_cents'])
        )


# ---------------------------------------------------------------------------
# 5. Orçamentos: toggle include_budgets, ignore_in_breakdown, remaining_only
#    vs total_marked, is_percentage_of_income, limit history e arquivamento
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_projection_budgets_modes_flags_percentage_and_history(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)

    acc = _create_account(
        json_request,
        headers,
        'Conta Budgets',
        initial_balance_cents=100000,
    )
    cat_salary = _create_category(
        json_request,
        headers,
        'Salário B',
        cat_type='income',
    )
    cat_food = _create_category(json_request, headers, 'Alimentação B')
    cat_food_sub = _create_category(
        json_request,
        headers,
        'Mercado B',
        parent_id=cat_food['id'],
    )
    cat_leisure = _create_category(json_request, headers, 'Lazer B')
    cat_ignored = _create_category(json_request, headers, 'Ignorado B')

    # Salário fixo mensal R$ 4.000,00 (Jan..Jun/2026)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Mensal',
            'amount_cents': 400000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_salary['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )

    # Despesa já lançada na subcategoria Mercado em Jan/2026 (R$ 300)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra Mercado Jan',
            'amount_cents': 30000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_food_sub['id'],
        },
    )

    # Despesa fixa mensal em Alimentação (R$ 200) -> em Jan já materializada,
    # em Fev..Jun é virtual e DEVE abater do remaining_only do orçamento!
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Hortifruti Fixo',
            'amount_cents': 20000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-12',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_food['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )

    # 1) Orçamento Alimentação (categoria raiz inclui subcategoria Mercado):
    #    Jan..Mar = 100000; Abr..Jun = 120000 (via BudgetLimitHistory);
    #    arquivado a partir de Jun (archived_from_month='2026-06')!
    food_budget = _create_budget(
        json_request,
        headers,
        {
            'name': 'Teto Alimentação',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_food['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 100000,
            'include_in_forecast': True,
        },
    )
    patch_res = json_request(
        'patch',
        f'/api/v1/budgets/{food_budget["id"]}',
        payload={
            'limit_cents': 120000,
            'effective_from_month': '2026-04',
        },
        headers=headers,
    )
    assert patch_res.status_code == 200
    arch_res = json_request(
        'post',
        f'/api/v1/budgets/{food_budget["id"]}/archive',
        payload={'archived_from_month': '2026-06'},
        headers=headers,
    )
    assert arch_res.status_code == 200

    # 2) Orçamento % das receitas (10% = 1000 bps -> 40000/mês) em Lazer
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Lazer 10% Receita',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_leisure['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'is_percentage_of_income': True,
            'percentage_of_income_bps': 1000,
            'include_in_forecast': True,
        },
    )

    # 3) Orçamento com ignore_in_breakdown=True -> NÃO deve entrar!
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Ignorado no Breakdown',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_ignored['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 99000,
            'include_in_forecast': True,
            'ignore_in_breakdown': True,
        },
    )

    # 4) Orçamento de receita com include_in_forecast=True (meta 450000)
    #    Em remaining_only: 450000 - 400000 salário = +50000/mês
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Meta Receitas',
            'budget_type': 'income',
            'scope': 'general',
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 450000,
            'include_in_forecast': True,
        },
    )

    # Modo remaining_only (default) com include_budgets=True
    rem = api_client.get(
        '/api/v1/analytics/projection'
        '?year=2026&month=1&months=6&include_budgets=true',
        headers=headers,
    ).json()
    _assert_projection_invariants(rem)
    assert rem['budget_forecast_mode'] == 'remaining_only'

    # Jan: Alimentação restante = 100000 - (30000 + 20000) = 50000
    #    + Lazer 10% de 400000 = 40000 -> total budget_expense = 90000
    assert rem['points'][0]['budget_expense_cents'] == 90000
    assert rem['points'][0]['budget_income_cents'] == 50000

    # Fev e Mar: Alimentação restante = 100000 - 20000 (virtual!) = 80000
    #          + Lazer 40000 = 120000
    assert rem['points'][1]['budget_expense_cents'] == 120000
    assert rem['points'][2]['budget_expense_cents'] == 120000
    assert rem['points'][1]['budget_income_cents'] == 50000

    # Abr e Mai: limite Alimentação sobe p/ 120000 -> restante 100000 + 40000
    assert rem['points'][3]['budget_expense_cents'] == 140000
    assert rem['points'][4]['budget_expense_cents'] == 140000

    # Jun: Alimentação arquivado em 2026-06 -> apenas Lazer (40000)!
    assert rem['points'][5]['budget_expense_cents'] == 40000

    # Toggle include_budgets=False zera budget_income e budget_expense
    no_b = api_client.get(
        '/api/v1/analytics/projection'
        '?year=2026&month=1&months=6&include_budgets=false',
        headers=headers,
    ).json()
    _assert_projection_invariants(no_b)
    assert no_b['include_budgets'] is False
    for pt in no_b['points']:
        assert pt['budget_income_cents'] == 0
        assert pt['budget_expense_cents'] == 0

    # Troca preferência para budget_forecast_mode='total_marked'
    pref_res = json_request(
        'patch',
        f'/api/v1/profiles/{default_profile.id}/preferences',
        payload={'balance_config': {'budget_forecast_mode': 'total_marked'}},
        headers=headers,
    )
    assert pref_res.status_code == 200

    tot = api_client.get(
        '/api/v1/analytics/projection'
        '?year=2026&month=1&months=6&include_budgets=true',
        headers=headers,
    ).json()
    _assert_projection_invariants(tot)
    assert tot['budget_forecast_mode'] == 'total_marked'
    # Jan: 100000 integral + 40000 = 140000; receita: 450000 integral
    assert tot['points'][0]['budget_expense_cents'] == 140000
    assert tot['points'][0]['budget_income_cents'] == 450000
    # Abr: 120000 integral + 40000 = 160000
    assert tot['points'][3]['budget_expense_cents'] == 160000


# ---------------------------------------------------------------------------
# 6. Saldo negativo, horizontes (6, 12, 24), erros de validação e isolamento
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_projection_negative_balance_horizons_validation_and_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)
    company_headers = profile_headers(company_profile)

    acc = _create_account(
        json_request,
        headers,
        'Conta Negativo',
        initial_balance_cents=50000,
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Receita Neg',
        cat_type='income',
    )
    cat_exp = _create_category(json_request, headers, 'Despesa Neg')

    # Mês 1 (2026-01): +10000 -> saldo 60000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Entrada Jan',
            'amount_cents': 10000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )
    # Mês 3 (2026-03): -100000 -> saldo -40000 (vale negativo!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'IPVA Mar',
            'amount_cents': 100000,
            'date_transaction': '2026-03-15',
            'date_due': '2026-03-15',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )
    # Mês 5 (2026-05): +200000 -> saldo +160000 (pico!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Restituição Mai',
            'amount_cents': 200000,
            'date_transaction': '2026-05-20',
            'date_due': '2026-05-20',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
        },
    )

    for horizon in (6, 12, 24):
        res = api_client.get(
            f'/api/v1/analytics/projection?year=2026&month=1&months={horizon}',
            headers=headers,
        )
        assert res.status_code == 200, res.json()
        data = res.json()
        _assert_projection_invariants(data)
        assert data['months_count'] == horizon
        assert len(data['points']) == horizon
        assert data['has_negative_balance'] is True
        assert data['lowest_balance_cents'] == -40000
        assert data['lowest_balance_month'] == '2026-03'
        assert data['highest_balance_cents'] == 160000
        assert data['highest_balance_month'] == '2026-05'

    # Verifica virada de ano em 24 meses (2026-01 .. 2027-12)
    res_24 = api_client.get(
        '/api/v1/analytics/projection?year=2026&month=1&months=24',
        headers=headers,
    ).json()
    assert res_24['points'][11]['month'] == '2026-12'
    assert res_24['points'][11]['label'] == 'Dez/26'
    assert res_24['points'][12]['month'] == '2027-01'
    assert res_24['points'][12]['label'] == 'Jan/27'
    assert res_24['points'][23]['month'] == '2027-12'
    assert res_24['points'][23]['label'] == 'Dez/27'

    # Erros de validação 400 / 422 para months fora do intervalo 1..24
    for bad_months in (0, -1, 25, 100):
        bad_res = api_client.get(
            f'/api/v1/analytics/projection?year=2026&month=1'
            f'&months={bad_months}',
            headers=headers,
        )
        assert bad_res.status_code in (400, 422)

    non_int_res = api_client.get(
        '/api/v1/analytics/projection?year=2026&month=1&months=abc',
        headers=headers,
    )
    assert non_int_res.status_code == 422

    # Isolamento entre perfis: perfil Empresa vazio deve retornar tudo zerado
    company_res = api_client.get(
        '/api/v1/analytics/projection?year=2026&month=1&months=12',
        headers=company_headers,
    )
    assert company_res.status_code == 200
    company_data = company_res.json()
    _assert_projection_invariants(company_data)
    assert company_data['opening_balance_cents'] == 0
    assert company_data['ending_balance_cents'] == 0
    assert company_data['has_negative_balance'] is False
    assert all(p['net_cents'] == 0 for p in company_data['points'])


# ---------------------------------------------------------------------------
# 7. Edge cases: default period, carryover, tag/card/custom budgets,
#    date_reference='transaction' e regra de cartão cruzando virada de mês
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_projection_edge_cases_default_period_carryover_and_scoped_budgets(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    headers = profile_headers(default_profile)

    # Sem year/month: assume mês atual e marca is_current_month apenas no mês 0
    default_res = api_client.get(
        '/api/v1/analytics/projection',
        headers=headers,
    )
    assert default_res.status_code == 200, default_res.json()
    default_data = default_res.json()
    _assert_projection_invariants(default_data)
    assert default_data['months_count'] == 12
    assert default_data['points'][0]['is_current_month'] is True
    assert all(not pt['is_current_month'] for pt in default_data['points'][1:])

    acc = _create_account(
        json_request,
        headers,
        'Conta Edge',
        initial_balance_cents=200000,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Edge',
            'credit_limit_cents': 300000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_exp = _create_category(json_request, headers, 'Serviços Edge')
    tag_res = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': 'Essencial', 'color': '#10B981'},
        headers=headers,
    )
    assert tag_res.status_code == 201
    tag_essential = tag_res.json()

    # Overpayment no cartão em Jan/2026: compra 10000, paga 13000 ->
    # crédito carryover 3000 reduz fatura de Fev/2026 (compra 8000 -> 5000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra Jan',
            'amount_cents': 10000,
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
            'description': 'Compra Fev',
            'amount_cents': 8000,
            'date_transaction': '2026-02-04',
            'credit_card_id': card['id'],
            'category_id': cat_exp['id'],
        },
    )
    inv_jan = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_jan["summary"]["id"]}/payments',
        payload={
            'account_id': acc['id'],
            'amount_cents': 13000,
            'payment_date': '2026-01-15',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200

    # Recorrência fixa com tag Essencial (R$ 4000/mês) em conta
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Serviço Essencial Fixo',
            'amount_cents': 4000,
            'date_transaction': '2026-01-08',
            'date_due': '2026-01-08',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
            'tag_ids': [tag_essential['id']],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )

    # Orçamento filtrado pela tag Essencial (limite 10000) ->
    # abate 4000 tanto no mês materializado (Jan) quanto nos virtuais (Fev/Mar)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Orçamento Tag Essencial',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_exp['id'],
            'tag_ids': [tag_essential['id']],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 10000,
            'include_in_forecast': True,
        },
    )

    # Lançamento pendente com date_transaction em Jan e date_due em Fev
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Boleto virada mês',
            'amount_cents': 2500,
            'date_transaction': '2026-01-28',
            'date_due': '2026-02-05',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_exp['id'],
        },
    )

    proj_due = api_client.get(
        '/api/v1/analytics/projection'
        '?year=2026&month=1&months=3&date_reference=due',
        headers=headers,
    ).json()
    _assert_projection_invariants(proj_due)

    # Jan: pago 13000 no cartão; Fev: 8000 - 3000 carryover = 5000 aberto!
    assert proj_due['points'][0]['card_invoices_cents'] == 13000
    assert proj_due['points'][1]['card_invoices_cents'] == 5000
    assert proj_due['points'][2]['card_invoices_cents'] == 0

    # Boleto 2500 cai em Fev quando date_reference='due'
    assert proj_due['points'][0]['materialized_expense_cents'] == 4000
    assert proj_due['points'][1]['materialized_expense_cents'] == 2500

    # Orçamento tag Essencial: 10000 - 4000 = 6000 em Jan, Fev e Mar!
    assert proj_due['points'][0]['budget_expense_cents'] == 6000
    assert proj_due['points'][1]['budget_expense_cents'] == 6000
    assert proj_due['points'][2]['budget_expense_cents'] == 6000

    # Com date_reference='transaction', boleto 2500 cai em Jan!
    proj_tx = api_client.get(
        '/api/v1/analytics/projection'
        '?year=2026&month=1&months=3&date_reference=transaction',
        headers=headers,
    ).json()
    _assert_projection_invariants(proj_tx)
    assert proj_tx['points'][0]['materialized_expense_cents'] == 4000 + 2500
    assert proj_tx['points'][1]['materialized_expense_cents'] == 0
