import pytest
from apps.budgets import services as budget_services
from apps.budgets.models import (
    Budget,
    BudgetCard,
    BudgetLimitHistory,
    BudgetTag,
)
from apps.reports import services as report_services
from apps.reports.models import SavedFilter
from core.exceptions import DomainError
from django.utils import timezone

# ---------------------------------------------------------------------------
# Helpers locais para compor cenários de teste (padrão AAA)
# ---------------------------------------------------------------------------


def _create_account(
    json_request,
    headers: dict[str, str],
    name: str,
    *,
    account_type: str = 'checking',
    initial_balance_cents: int = 0,
    include_in_balance: bool = True,
    is_default: bool = False,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': name,
            'account_type': account_type,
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


def _create_tag(
    json_request,
    headers: dict[str, str],
    name: str,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': name, 'color': '#2563EB'},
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
    path = f'/api/v1/budgets{query}'
    res = json_request(
        'post',
        path,
        payload=payload,
        headers=headers,
    )
    assert res.status_code == expected_status, res.json()
    return res.json()


# ---------------------------------------------------------------------------
# 1. Orçamentos Mensais, Histórico de Limites, Subcategorias e Arquivamento
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_budgets_monthly_limit_history_subcategory_and_archiving(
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
        initial_balance_cents=500000,
    )
    cat_food = _create_category(json_request, headers, 'Alimentação QA')
    cat_market = _create_category(
        json_request,
        headers,
        'Mercado QA',
        parent_id=cat_food['id'],
    )
    cat_transport = _create_category(json_request, headers, 'Transporte QA')

    # Act: criar orçamento mensal em 2026-01 para categoria pai Alimentação
    created = _create_budget(
        json_request,
        headers,
        {
            'name': 'Orçamento Alimentação',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_food['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 200000,
            'date_reference': 'due',
            'alert_threshold_percent': 80,
        },
    )

    # Despesa direta na categoria pai (efetivada) + subcategoria Mercado
    # (prevista) + despesa de outra categoria (fora do orçamento)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Restaurante',
            'amount_cents': 30000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'date_effective': '2026-01-10',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_food['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Supermercado mensal',
            'amount_cents': 70000,
            'date_transaction': '2026-01-15',
            'date_due': '2026-01-15',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_market['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Combustível',
            'amount_cents': 50000,
            'date_transaction': '2026-01-18',
            'date_due': '2026-01-18',
            'date_effective': '2026-01-18',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_transport['id'],
        },
    )

    # Assert: consulta em 2026-01 consolida subcategoria Mercado na raiz
    res_jan = api_client.get(
        '/api/v1/budgets?year=2026&month=1&budget_type=expense',
        headers=headers,
    )
    assert res_jan.status_code == 200
    jan_data = res_jan.json()
    assert len(jan_data['items']) == 1
    item_jan = jan_data['items'][0]
    assert item_jan['id'] == created['id']
    assert item_jan['limit_cents'] == 200000
    assert item_jan['spent_effective_cents'] == 30000
    assert item_jan['spent_total_cents'] == 100000
    assert item_jan['current_balance_cents'] == 170000
    assert item_jan['projected_balance_cents'] == 100000
    assert item_jan['utilization_percent'] == 50.0
    assert item_jan['alert_status'] == 'ok'

    # Antes de start_month (2025-12) não aparece
    res_before = api_client.get(
        '/api/v1/budgets?year=2025&month=12&budget_type=expense',
        headers=headers,
    )
    assert res_before.status_code == 200
    assert res_before.json()['items'] == []

    # Act: atualizar limite para R$ 2.800,00 com vigência em 2026-06
    patch_res = json_request(
        'patch',
        f'/api/v1/budgets/{created["id"]}',
        payload={
            'limit_cents': 280000,
            'effective_from_month': '2026-06',
        },
        headers=headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()['limit_cents'] == 280000

    # Assert: 2026-05 preserva histórico (200000); 2026-06 e 2026-07 = 280000
    res_may = api_client.get(
        '/api/v1/budgets?year=2026&month=5',
        headers=headers,
    )
    assert res_may.status_code == 200
    assert res_may.json()['items'][0]['limit_cents'] == 200000

    for target_month in (6, 7):
        res_m = api_client.get(
            f'/api/v1/budgets?year=2026&month={target_month}',
            headers=headers,
        )
        assert res_m.status_code == 200
        assert res_m.json()['items'][0]['limit_cents'] == 280000

    # Act: arquivar a partir de 2026-08
    archive_res = json_request(
        'post',
        f'/api/v1/budgets/{created["id"]}/archive',
        payload={'archived_from_month': '2026-08'},
        headers=headers,
    )
    assert archive_res.status_code == 200

    # Assert: visível em 2026-07, oculto em 2026-08
    res_jul = api_client.get(
        '/api/v1/budgets?year=2026&month=7',
        headers=headers,
    )
    assert res_jul.status_code == 200
    assert len(res_jul.json()['items']) == 1
    assert res_jul.json()['items'][0]['limit_cents'] == 280000

    res_aug = api_client.get(
        '/api/v1/budgets?year=2026&month=8',
        headers=headers,
    )
    assert res_aug.status_code == 200
    assert res_aug.json()['items'] == []

    # Verificação de __str__ dos models de budgets
    budget_obj = Budget.objects.get(pk=created['id'])
    assert str(budget_obj) == 'Orçamento Alimentação'
    history_obj = BudgetLimitHistory.objects.filter(budget=budget_obj).first()
    assert history_obj is not None
    assert 'Orçamento Alimentação' in str(history_obj)


# ---------------------------------------------------------------------------
# 2. Orçamentos: general, subcategory, income, custom, tags, cards, alertas
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_budgets_scopes_general_sub_income_custom_tags_cards_alerts(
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
        'NuConta',
        initial_balance_cents=800000,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Nubank Violeta',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_food = _create_category(json_request, headers, 'Alimentação Escopo')
    cat_market = _create_category(
        json_request,
        headers,
        'Mercado Escopo',
        parent_id=cat_food['id'],
    )
    cat_delivery = _create_category(
        json_request,
        headers,
        'Delivery Escopo',
        parent_id=cat_food['id'],
    )
    cat_salary = _create_category(
        json_request,
        headers,
        'Salário Escopo',
        cat_type='income',
    )
    tag_trip = _create_tag(json_request, headers, 'Viagem')
    tag_urgent = _create_tag(json_request, headers, 'Urgente')

    # Lançamentos em 2026-02 e 2026-03
    # Despesa em subcategoria Mercado com 2 tags (NÃO pode contar dobrado!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compras viagem',
            'amount_cents': 40000,
            'date_transaction': '2026-02-12',
            'date_due': '2026-02-12',
            'date_effective': '2026-02-12',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_market['id'],
            'tag_ids': [tag_trip['id'], tag_urgent['id']],
        },
    )
    # Despesa em subcategoria irmã Delivery (cartão, fatura Fev/2026)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Jantar cartão',
            'amount_cents': 25000,
            'date_transaction': '2026-02-05',
            'credit_card_id': card['id'],
            'category_id': cat_delivery['id'],
            'tag_ids': [tag_trip['id']],
        },
    )
    # Despesa em março (dentro do orçamento custom 2026-02-10..2026-03-10)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Hotel março',
            'amount_cents': 35000,
            'date_transaction': '2026-03-05',
            'date_due': '2026-03-05',
            'date_effective': '2026-03-05',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_market['id'],
            'tag_ids': [tag_trip['id']],
        },
    )
    # Receita em Fev/2026
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Fev',
            'amount_cents': 500000,
            'date_transaction': '2026-02-05',
            'date_due': '2026-02-05',
            'date_effective': '2026-02-05',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_salary['id'],
        },
    )

    # Act: orçamento general limite 0 ('Zebra' deve ficar fixo no topo)
    b_general = _create_budget(
        json_request,
        headers,
        {
            'name': 'Zebra Geral',
            'budget_type': 'expense',
            'scope': 'general',
            'period_type': 'monthly',
            'start_month': '2026-02',
            'limit_cents': 0,
        },
        query='?year=2026&month=2',
    )
    # Orçamento subcategory (Mercado) com filtro de 2 tags
    b_sub = _create_budget(
        json_request,
        headers,
        {
            'name': 'Aaa Mercado Tags',
            'budget_type': 'expense',
            'scope': 'subcategory',
            'category_id': cat_market['id'],
            'period_type': 'monthly',
            'start_month': '2026-02',
            'limit_cents': 50000,
            'alert_threshold_percent': 80,
            'tag_ids': [tag_trip['id'], tag_urgent['id']],
        },
    )
    # Orçamento filtrado por cartão de crédito
    b_card = _create_budget(
        json_request,
        headers,
        {
            'name': 'Bbb Somente Cartão',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_food['id'],
            'period_type': 'monthly',
            'start_month': '2026-02',
            'limit_cents': 30000,
            'credit_card_ids': [card['id']],
        },
    )
    # Orçamento de Receitas (income)
    b_income = _create_budget(
        json_request,
        headers,
        {
            'name': 'Meta Salário',
            'budget_type': 'income',
            'scope': 'category',
            'category_id': cat_salary['id'],
            'period_type': 'monthly',
            'start_month': '2026-02',
            'limit_cents': 600000,
            'alert_threshold_percent': 80,
        },
    )
    # Orçamento personalizado (custom) atravessando Fev e Mar
    b_custom = _create_budget(
        json_request,
        headers,
        {
            'name': 'Ccc Viagem Custom',
            'budget_type': 'expense',
            'scope': 'general',
            'period_type': 'custom',
            'custom_start_date': '2026-02-10',
            'custom_end_date': '2026-03-10',
            'limit_cents': 100000,
            'date_reference': 'transaction',
            'tag_ids': [tag_trip['id']],
        },
    )

    # Assert: listagem de despesas em 2026-02
    res_feb = api_client.get(
        '/api/v1/budgets?year=2026&month=2&budget_type=expense',
        headers=headers,
    )
    assert res_feb.status_code == 200
    feb_items = res_feb.json()['items']

    # Orçamentos general fixos no topo antes dos por categoria/subcategoria
    assert feb_items[0]['scope'] == 'general'
    assert feb_items[1]['scope'] == 'general'
    assert feb_items[0]['id'] == b_custom['id']
    assert feb_items[1]['id'] == b_general['id']

    by_id = {item['id']: item for item in feb_items}

    # General com limit_cents=0 e gasto > 0 -> 100.0% / exceeded
    assert by_id[b_general['id']]['limit_cents'] == 0
    assert by_id[b_general['id']]['spent_total_cents'] == 65000
    assert by_id[b_general['id']]['utilization_percent'] == 100.0
    assert by_id[b_general['id']]['alert_status'] == 'exceeded'

    # Subcategory + 2 tags na mesma tx -> 40000 (sem dupla contagem), warning
    assert by_id[b_sub['id']]['spent_total_cents'] == 40000
    assert by_id[b_sub['id']]['utilization_percent'] == 80.0
    assert by_id[b_sub['id']]['alert_status'] == 'warning'
    assert by_id[b_sub['id']]['tag_ids'] == sorted(
        [tag_trip['id'], tag_urgent['id']]
    )

    # Filtro por cartão de crédito -> apenas compra no cartão (25000)
    assert by_id[b_card['id']]['spent_total_cents'] == 25000
    assert by_id[b_card['id']]['spent_effective_cents'] == 0
    assert by_id[b_card['id']]['credit_card_ids'] == [card['id']]
    assert by_id[b_card['id']]['alert_status'] == 'warning'

    # Custom (2026-02-10..2026-03-10, ref=transaction, tag=Viagem):
    # captura 40000 (02-12) + 35000 (03-05) = 75000; 02-05 fica fora!
    assert by_id[b_custom['id']]['spent_total_cents'] == 75000
    assert by_id[b_custom['id']]['utilization_percent'] == 75.0
    assert by_id[b_custom['id']]['alert_status'] == 'ok'

    # Orçamento de Receitas (income)
    res_inc = api_client.get(
        '/api/v1/budgets?year=2026&month=2&budget_type=income',
        headers=headers,
    )
    assert res_inc.status_code == 200
    inc_items = res_inc.json()['items']
    assert len(inc_items) == 1
    assert inc_items[0]['id'] == b_income['id']
    assert inc_items[0]['spent_effective_cents'] == 500000
    assert inc_items[0]['spent_total_cents'] == 500000
    assert inc_items[0]['utilization_percent'] == 83.3
    assert inc_items[0]['alert_status'] == 'warning'

    # Orçamento custom visível em 2026-03 e oculto em 2026-04
    res_mar = api_client.get(
        '/api/v1/budgets?year=2026&month=3&budget_type=expense',
        headers=headers,
    )
    assert b_custom['id'] in {i['id'] for i in res_mar.json()['items']}
    res_apr = api_client.get(
        '/api/v1/budgets?year=2026&month=4&budget_type=expense',
        headers=headers,
    )
    assert b_custom['id'] not in {i['id'] for i in res_apr.json()['items']}

    # Atualizar campos do orçamento custom (sem effective_from_month)
    patch_custom = json_request(
        'patch',
        f'/api/v1/budgets/{b_custom["id"]}?year=2026&month=2',
        payload={
            'name': 'Viagem Custom Atualizada',
            'limit_cents': 120000,
            'date_reference': 'effective',
            'alert_threshold_percent': 70,
            'include_in_forecast': True,
            'tag_ids': [tag_trip['id']],
            'credit_card_ids': [],
        },
        headers=headers,
    )
    assert patch_custom.status_code == 200
    assert patch_custom.json()['limit_cents'] == 120000
    assert patch_custom.json()['include_in_forecast'] is True

    # Arquivar custom com payload vazio -> deixa de aparecer
    arch_custom = json_request(
        'post',
        f'/api/v1/budgets/{b_custom["id"]}/archive',
        payload={},
        headers=headers,
    )
    assert arch_custom.status_code == 200
    res_mar_after = api_client.get(
        '/api/v1/budgets?year=2026&month=3&budget_type=expense',
        headers=headers,
    )
    assert b_custom['id'] not in {
        i['id'] for i in res_mar_after.json()['items']
    }

    # Testar general com limit_cents=0 e gasto=0 em 2026-05 -> 0.0% / ok
    res_may = api_client.get(
        '/api/v1/budgets?year=2026&month=5&budget_type=expense',
        headers=headers,
    )
    may_by_id = {i['id']: i for i in res_may.json()['items']}
    assert may_by_id[b_general['id']]['spent_total_cents'] == 0
    assert may_by_id[b_general['id']]['utilization_percent'] == 0.0
    assert may_by_id[b_general['id']]['alert_status'] == 'ok'

    # today_marker_percent: preenchido no mês corrente, None em outro mês
    today = timezone.localdate()
    res_curr = api_client.get(
        f'/api/v1/budgets?year={today.year}&month={today.month}',
        headers=headers,
    )
    assert res_curr.status_code == 200
    marker = res_curr.json()['today_marker_percent']
    assert marker is not None
    assert 0.0 < marker <= 100.0

    other_year = today.year - 1 if today.year > 2001 else today.year + 1
    res_other = api_client.get(
        f'/api/v1/budgets?year={other_year}&month={today.month}',
        headers=headers,
    )
    assert res_other.status_code == 200
    assert res_other.json()['today_marker_percent'] is None

    # __str__ de BudgetTag e BudgetCard
    bt = BudgetTag.objects.filter(budget_id=b_sub['id']).first()
    bc = BudgetCard.objects.filter(budget_id=b_card['id']).first()
    assert bt is not None and str(b_sub['id']) in str(bt)
    assert bc is not None and str(b_card['id']) in str(bc)


# ---------------------------------------------------------------------------
# 3. Orçamentos: Validações (400/404) e Isolamento entre Perfis
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_budgets_validations_error_cases_and_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    p_headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    acc = _create_account(json_request, p_headers, 'Conta Pessoal')
    card = _create_card(
        json_request,
        p_headers,
        {
            'name': 'Cartão Pessoal',
            'credit_limit_cents': 100000,
            'default_payment_account_id': acc['id'],
            'due_day': 15,
        },
    )
    cat_exp = _create_category(json_request, p_headers, 'Despesa Raiz')
    cat_exp_sub = _create_category(
        json_request,
        p_headers,
        'Despesa Filha',
        parent_id=cat_exp['id'],
    )
    cat_inc = _create_category(
        json_request,
        p_headers,
        'Receita Raiz',
        cat_type='income',
    )
    tag = _create_tag(json_request, p_headers, 'Tag Pessoal')

    # Rejeitar credit_card_ids em orçamento de receita (400)
    err_cards_inc = _create_budget(
        json_request,
        p_headers,
        {
            'name': 'Receita com cartão',
            'budget_type': 'income',
            'scope': 'general',
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 100000,
            'credit_card_ids': [card['id']],
        },
        expected_status=400,
    )
    assert err_cards_inc['code'] == 'CARDS_ONLY_FOR_EXPENSE'

    # Escopos inválidos e incompatibilidade com categoria (400 / 404)
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Geral com categoria',
                'scope': 'general',
                'category_id': cat_exp['id'],
                'limit_cents': 10000,
            },
            expected_status=400,
        )['code']
        == 'CATEGORY_NOT_ALLOWED_FOR_GENERAL'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Categoria sem id',
                'scope': 'category',
                'limit_cents': 10000,
            },
            expected_status=400,
        )['code']
        == 'CATEGORY_REQUIRED'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Escopo categoria com filha',
                'scope': 'category',
                'category_id': cat_exp_sub['id'],
                'limit_cents': 10000,
            },
            expected_status=400,
        )['code']
        == 'CATEGORY_MUST_BE_ROOT'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Escopo subcategoria com raiz',
                'scope': 'subcategory',
                'category_id': cat_exp['id'],
                'limit_cents': 10000,
            },
            expected_status=400,
        )['code']
        == 'CATEGORY_MUST_BE_SUBCATEGORY'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Categoria de receita em despesa',
                'budget_type': 'expense',
                'scope': 'category',
                'category_id': cat_inc['id'],
                'limit_cents': 10000,
            },
            expected_status=400,
        )['code']
        == 'CATEGORY_TYPE_MISMATCH'
    )

    # Nome vazio/longo, limite negativo, threshold fora de 1..100, mês ruim
    assert (
        _create_budget(
            json_request,
            p_headers,
            {'name': '   ', 'scope': 'general', 'limit_cents': 10000},
            expected_status=400,
        )['code']
        == 'INVALID_BUDGET_NAME'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {'name': 'X' * 101, 'scope': 'general', 'limit_cents': 10000},
            expected_status=400,
        )['code']
        == 'INVALID_BUDGET_NAME'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {'name': 'Negativo', 'scope': 'general', 'limit_cents': -1},
            expected_status=400,
        )['code']
        == 'INVALID_LIMIT'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Threshold 0',
                'scope': 'general',
                'limit_cents': 1000,
                'alert_threshold_percent': 0,
            },
            expected_status=400,
        )['code']
        == 'INVALID_ALERT_THRESHOLD'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Mês inválido',
                'scope': 'general',
                'start_month': '2026-13',
                'limit_cents': 1000,
            },
            expected_status=400,
        )['code']
        == 'INVALID_MONTH_FORMAT'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Ano fora do intervalo',
                'scope': 'general',
                'start_month': '1999-05',
                'limit_cents': 1000,
            },
            expected_status=400,
        )['code']
        == 'INVALID_MONTH_FORMAT'
    )
    # Custom sem datas ou data final < inicial
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Custom sem datas',
                'scope': 'general',
                'period_type': 'custom',
                'limit_cents': 1000,
            },
            expected_status=400,
        )['code']
        == 'CUSTOM_DATES_REQUIRED'
    )
    assert (
        _create_budget(
            json_request,
            p_headers,
            {
                'name': 'Custom invertido',
                'scope': 'general',
                'period_type': 'custom',
                'custom_start_date': '2026-03-10',
                'custom_end_date': '2026-03-01',
                'limit_cents': 1000,
            },
            expected_status=400,
        )['code']
        == 'INVALID_DATE_RANGE'
    )

    # Período inválido na listagem
    bad_period = api_client.get(
        '/api/v1/budgets?year=2026&month=13',
        headers=p_headers,
    )
    assert bad_period.status_code == 400
    assert bad_period.json()['code'] == 'INVALID_PERIOD'

    # Criar orçamento válido no perfil Pessoal (sem start_month -> mês atual)
    created = _create_budget(
        json_request,
        p_headers,
        {
            'name': 'Orçamento Pessoal',
            'scope': 'general',
            'limit_cents': 50000,
        },
    )
    # Patch sem effective_from_month atualiza mês corrente
    patch_curr = json_request(
        'patch',
        f'/api/v1/budgets/{created["id"]}',
        payload={'limit_cents': 60000},
        headers=p_headers,
    )
    assert patch_curr.status_code == 200
    assert patch_curr.json()['limit_cents'] == 60000

    # Isolamento entre perfis
    res_company = api_client.get('/api/v1/budgets', headers=c_headers)
    assert res_company.status_code == 200
    assert res_company.json()['items'] == []

    # Empresa não pode editar nem arquivar orçamento de Pessoal (404)
    assert (
        json_request(
            'patch',
            f'/api/v1/budgets/{created["id"]}',
            payload={'name': 'Hack'},
            headers=c_headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'post',
            f'/api/v1/budgets/{created["id"]}/archive',
            payload={},
            headers=c_headers,
        ).status_code
        == 404
    )

    # Empresa não pode referenciar categoria, tag ou cartão de Pessoal (404)
    assert (
        _create_budget(
            json_request,
            c_headers,
            {
                'name': 'Cross Cat',
                'scope': 'category',
                'category_id': cat_exp['id'],
                'limit_cents': 1000,
            },
            expected_status=404,
        )['code']
        == 'CATEGORY_NOT_FOUND'
    )
    assert (
        _create_budget(
            json_request,
            c_headers,
            {
                'name': 'Cross Tag',
                'scope': 'general',
                'limit_cents': 1000,
                'tag_ids': [tag['id']],
            },
            expected_status=404,
        )['code']
        == 'TAG_NOT_FOUND'
    )
    assert (
        _create_budget(
            json_request,
            c_headers,
            {
                'name': 'Cross Card',
                'scope': 'general',
                'limit_cents': 1000,
                'credit_card_ids': [card['id']],
            },
            expected_status=404,
        )['code']
        == 'CARD_NOT_FOUND'
    )

    # Guards internos de service para escopo/tipo/data inválidos
    with pytest.raises(DomainError) as exc_type:
        budget_services.evaluate_budgets(
            profile_id=default_profile.id,
            year=2026,
            month=1,
            budget_type='invalid',
        )
    assert exc_type.value.code == 'INVALID_BUDGET_TYPE'

    with pytest.raises(DomainError) as exc_ref:
        budget_services._validate_date_reference('unknown')
    assert exc_ref.value.code == 'INVALID_DATE_REFERENCE'

    with pytest.raises(DomainError) as exc_scope:
        budget_services._validate_scope_and_category(
            profile_id=default_profile.id,
            budget_type='expense',
            scope='invalid',
            category_id=None,
        )
    assert exc_scope.value.code == 'INVALID_BUDGET_SCOPE'


# ---------------------------------------------------------------------------
# 4. Dashboard Consolidado (mês anterior zerado, % vs anterior, forecast,
#    transfers_summary e exclusão de transfer / invoice_payment)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_dashboard_zero_previous_month_kpis_forecast_and_transfers_exclusion(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc_checking = _create_account(
        json_request,
        headers,
        'Conta Corrente Dash',
        account_type='checking',
        initial_balance_cents=0,
        include_in_balance=True,
    )
    acc_wallet = _create_account(
        json_request,
        headers,
        'Carteira Dash',
        account_type='wallet',
        initial_balance_cents=0,
        include_in_balance=True,
    )
    acc_savings = _create_account(
        json_request,
        headers,
        'Poupança Dash',
        account_type='savings',
        initial_balance_cents=0,
        include_in_balance=False,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Cartão Dash',
            'credit_limit_cents': 400000,
            'default_payment_account_id': acc_checking['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_food = _create_category(json_request, headers, 'Alimentação Dash')
    cat_market = _create_category(
        json_request,
        headers,
        'Mercado Dash',
        parent_id=cat_food['id'],
    )
    cat_home = _create_category(json_request, headers, 'Moradia Dash')
    cat_salary = _create_category(
        json_request,
        headers,
        'Salário Dash',
        cat_type='income',
    )

    # Lançamentos de 2026-01 (mês anterior 2025-12 totalmente zerado)
    # 1) Receita efetivada: 500000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Jan',
            'amount_cents': 500000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_salary['id'],
        },
    )
    # 2) Despesa fixa (Moradia): 150000/mês a partir de Jan/2026
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel',
            'amount_cents': 150000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'date_effective': '2026-01-10',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_home['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )
    # 3) Despesa variável em subcategoria Mercado (filha de Alimentação): 50000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado Jan',
            'amount_cents': 50000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-12',
            'date_effective': '2026-01-12',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_market['id'],
        },
    )
    # 4) Despesa variável pendente (Moradia): 20000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Conta de luz',
            'amount_cents': 20000,
            'date_transaction': '2026-01-25',
            'date_due': '2026-01-25',
            'is_effective': False,
            'account_id': acc_checking['id'],
            'category_id': cat_home['id'],
        },
    )
    # 5) Compra parcelada 2x no cartão (total 60000 -> 30000 Jan, 30000 Fev)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Liquidificador 2x',
            'amount_cents': 60000,
            'date_transaction': '2026-01-03',
            'credit_card_id': card['id'],
            'category_id': cat_home['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'total_installments': 2,
                'amount_mode': 'total_divided',
            },
        },
    )
    # Pagar a fatura de Jan/2026 (gera transação invoice_payment = 30000)
    inv_jan = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_jan["summary"]["id"]}/payments',
        payload={
            'account_id': acc_checking['id'],
            'amount_cents': 30000,
            'payment_date': '2026-01-19',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200

    # 6) Transferências (saved, withdrawal e neutral) — não contaminam KPIs
    #    (total_spent, total_received, ranking, expenses_by_recurrence)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Guardar na poupança',
            'amount_cents': 40000,
            'date_transaction': '2026-01-15',
            'date_due': '2026-01-15',
            'date_effective': '2026-01-15',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_savings['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Resgate da poupança',
            'amount_cents': 10000,
            'date_transaction': '2026-01-16',
            'date_due': '2026-01-16',
            'date_effective': '2026-01-16',
            'is_effective': True,
            'account_id': acc_savings['id'],
            'destination_account_id': acc_checking['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Saque para carteira',
            'amount_cents': 15000,
            'date_transaction': '2026-01-17',
            'date_due': '2026-01-17',
            'date_effective': '2026-01-17',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_wallet['id'],
        },
    )

    # 7) Orçamento com include_in_forecast=True (limite 120000, gasto 50000
    #    -> restante 70000 deve abater projected_cents na balance_timeline!)
    _create_budget(
        json_request,
        headers,
        {
            'name': 'Alimentação Prevista',
            'budget_type': 'expense',
            'scope': 'category',
            'category_id': cat_food['id'],
            'period_type': 'monthly',
            'start_month': '2026-01',
            'limit_cents': 120000,
            'include_in_forecast': True,
        },
    )

    # Act: Dashboard de 2026-01 (mês anterior 2025-12 zerado)
    res_jan = api_client.get(
        '/api/v1/dashboard?year=2026&month=1',
        headers=headers,
    )
    assert res_jan.status_code == 200
    dash_jan = res_jan.json()

    # Assert: ZERO divisão por zero quando mês anterior é 0
    for kpi_key in (
        'accounts_balance',
        'total_received',
        'total_spent',
        'total_invoices',
    ):
        assert dash_jan['kpis'][kpi_key]['vs_previous_month_percent'] is None

    # Assert: KPIs sem contaminação de transfer ou invoice_payment
    assert dash_jan['kpis']['total_received']['amount_cents'] == 500000
    assert dash_jan['kpis']['total_spent']['amount_cents'] == 250000
    assert dash_jan['kpis']['total_invoices']['amount_cents'] == 30000

    # Assert: balance_timeline considera include_in_forecast=True (-70000)
    assert dash_jan['balance_timeline']['opening_cents'] == 0
    assert (
        dash_jan['balance_timeline']['current_cents']
        == dash_jan['accounts_totals']['current_balance_cents']
    )
    assert (
        dash_jan['balance_timeline']['projected_cents']
        == dash_jan['accounts_totals']['projected_balance_cents'] - 70000
    )

    # Assert: category_ranking consolida subcategoria Mercado na raiz
    ranking_by_id = {
        item['category_id']: item for item in dash_jan['category_ranking']
    }
    assert set(ranking_by_id.keys()) == {cat_home['id'], cat_food['id']}
    assert ranking_by_id[cat_home['id']]['total_cents'] == 200000
    assert ranking_by_id[cat_food['id']]['total_cents'] == 50000
    assert dash_jan['category_ranking_total_cents'] == 250000

    # Assert: expenses_by_recurrence (fixed=150000, inst=30000, var=70000)
    rec_jan = dash_jan['expenses_by_recurrence']
    assert rec_jan['total_cents'] == 250000
    assert rec_jan['fixed_cents'] == 150000
    assert rec_jan['fixed_percent'] == 60.0
    assert rec_jan['installment_cents'] == 30000
    assert rec_jan['installment_percent'] == 12.0
    assert rec_jan['variable_cents'] == 70000
    assert rec_jan['variable_percent'] == 28.0

    # Assert: cash_flow (6 meses) e transfers_summary
    assert len(dash_jan['cash_flow']) == 6
    assert [pt['label'] for pt in dash_jan['cash_flow']] == [
        'Ago',
        'Set',
        'Out',
        'Nov',
        'Dez',
        'Jan',
    ]
    assert dash_jan['cash_flow'][-1] == {
        'month': '2026-01',
        'label': 'Jan',
        'income_cents': 500000,
        'expense_cents': 250000,
        'balance_cents': 250000,
        'net_cents': 250000,
        'effective_income_cents': 500000,
        'effective_expense_cents': 230000,
        'effective_net_cents': 270000,
        'projected_income_cents': 500000,
        'projected_expense_cents': 250000,
        'projected_net_cents': 250000,
    }
    assert dash_jan['transfers_summary'] == {
        'saved_cents': 40000,
        'withdrawal_cents': 10000,
        'neutral_transfer_cents': 15000,
    }
    assert len(dash_jan['accounts']) == 3
    assert len(dash_jan['budgets']) == 1

    # Act: popular 2026-02 para validar cálculo exato de % vs mês anterior
    # Receita Fev: 600000 (+20.0% vs 500000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Fev',
            'amount_cents': 600000,
            'date_transaction': '2026-02-05',
            'date_due': '2026-02-05',
            'date_effective': '2026-02-05',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_salary['id'],
        },
    )
    # Despesa variável Fev: 20000 (+ fixa materializada 150000 + parcela 2/2
    # 30000 = 200000 -> -20.0% vs 250000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Lanche Fev',
            'amount_cents': 20000,
            'date_transaction': '2026-02-14',
            'date_due': '2026-02-14',
            'date_effective': '2026-02-14',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_market['id'],
        },
    )

    res_feb = api_client.get(
        '/api/v1/dashboard?year=2026&month=2',
        headers=headers,
    )
    assert res_feb.status_code == 200
    dash_feb = res_feb.json()

    assert dash_feb['kpis']['total_received']['amount_cents'] == 600000
    assert (
        dash_feb['kpis']['total_received']['vs_previous_month_percent'] == 20.0
    )
    assert dash_feb['kpis']['total_spent']['amount_cents'] == 200000
    assert (
        dash_feb['kpis']['total_spent']['vs_previous_month_percent'] == -20.0
    )
    assert dash_feb['kpis']['total_invoices']['amount_cents'] == 30000
    assert (
        dash_feb['kpis']['total_invoices']['vs_previous_month_percent'] == 0.0
    )

    jan_bal = dash_jan['kpis']['accounts_balance']['amount_cents']
    feb_bal = dash_feb['kpis']['accounts_balance']['amount_cents']
    expected_bal_pct = round(((feb_bal - jan_bal) / abs(jan_bal)) * 100, 1)
    assert (
        dash_feb['kpis']['accounts_balance']['vs_previous_month_percent']
        == expected_bal_pct
    )

    # Verificar % de total_invoices em Mar/2026 vs Fev/2026 (30000 -> 45000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra Março',
            'amount_cents': 45000,
            'date_transaction': '2026-03-04',
            'credit_card_id': card['id'],
            'category_id': cat_food['id'],
        },
    )
    res_mar = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=headers,
    )
    assert res_mar.status_code == 200
    dash_mar = res_mar.json()
    assert dash_mar['kpis']['total_invoices']['amount_cents'] == 45000
    assert (
        dash_mar['kpis']['total_invoices']['vs_previous_month_percent'] == 50.0
    )

    # Edge case: year=2000&month=1 (prev_year < 2000) e include_pending=False
    res_2000 = api_client.get(
        '/api/v1/dashboard?year=2000&month=1&include_pending=false',
        headers=headers,
    )
    assert res_2000.status_code == 200
    assert res_2000.json()['kpis']['total_spent']['amount_cents'] == 0


# ---------------------------------------------------------------------------
# 5. Gráficos (/api/v1/analytics/overview e /category-evolution)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_analytics_overview_and_category_evolution(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    acc_main = _create_account(
        json_request,
        headers,
        'Conta Analytics',
        include_in_balance=True,
    )
    acc_save = _create_account(
        json_request,
        headers,
        'Reserva Analytics',
        account_type='savings',
        include_in_balance=False,
    )
    cat_food = _create_category(json_request, headers, 'Alimentação Graf')
    cat_market = _create_category(
        json_request,
        headers,
        'Mercado Graf',
        parent_id=cat_food['id'],
    )
    cat_rest = _create_category(
        json_request,
        headers,
        'Restaurante Graf',
        parent_id=cat_food['id'],
    )
    cat_leisure = _create_category(json_request, headers, 'Lazer Graf')
    cat_income = _create_category(
        json_request,
        headers,
        'Freela Graf',
        cat_type='income',
    )

    # Despesas em Jan e Mar de 2026
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado dia 05',
            'amount_cents': 60000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_market['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Restaurante dia 15',
            'amount_cents': 40000,
            'date_transaction': '2026-01-15',
            'date_due': '2026-01-15',
            'date_effective': '2026-01-15',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_rest['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Cinema dia 20',
            'amount_cents': 25000,
            'date_transaction': '2026-01-20',
            'date_due': '2026-01-20',
            'date_effective': '2026-01-20',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_leisure['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado Março',
            'amount_cents': 80000,
            'date_transaction': '2026-03-10',
            'date_due': '2026-03-10',
            'date_effective': '2026-03-10',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_market['id'],
        },
    )
    # Receita e transferências em Jan/2026
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Projeto Web',
            'amount_cents': 300000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'date_effective': '2026-01-10',
            'is_effective': True,
            'account_id': acc_main['id'],
            'category_id': cat_income['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Poupar',
            'amount_cents': 50000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-12',
            'date_effective': '2026-01-12',
            'is_effective': True,
            'account_id': acc_main['id'],
            'destination_account_id': acc_save['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Resgatar',
            'amount_cents': 15000,
            'date_transaction': '2026-01-18',
            'date_due': '2026-01-18',
            'date_effective': '2026-01-18',
            'is_effective': True,
            'account_id': acc_save['id'],
            'destination_account_id': acc_main['id'],
        },
    )

    # Act & Assert: aba expense
    res_exp = api_client.get(
        '/api/v1/analytics/overview?year=2026&month=1&tab=expense',
        headers=headers,
    )
    assert res_exp.status_code == 200
    exp_data = res_exp.json()
    assert exp_data['tab'] == 'expense'
    assert exp_data['total_cents'] == 125000
    assert exp_data['default_category_id'] == cat_food['id']
    assert exp_data['category_ranking'][0]['total_cents'] == 100000
    assert exp_data['category_ranking'][0]['percent'] == 80.0
    assert exp_data['cash_flow'] == []

    # Act & Assert: aba income
    res_inc = api_client.get(
        '/api/v1/analytics/overview?year=2026&month=1&tab=income',
        headers=headers,
    )
    assert res_inc.status_code == 200
    inc_data = res_inc.json()
    assert inc_data['tab'] == 'income'
    assert inc_data['total_cents'] == 300000
    assert inc_data['default_category_id'] == cat_income['id']
    assert len(inc_data['all_categories']) == 1

    # Act & Assert: aba other (fluxo de caixa 6 meses + transferências)
    res_oth = api_client.get(
        '/api/v1/analytics/overview?year=2026&month=1&tab=other',
        headers=headers,
    )
    assert res_oth.status_code == 200
    oth_data = res_oth.json()
    assert oth_data['tab'] == 'other'
    assert oth_data['category_ranking'] == []
    assert oth_data['all_categories'] == []
    assert oth_data['default_category_id'] is None
    assert len(oth_data['cash_flow']) == 6
    assert oth_data['cash_flow'][-1]['balance_cents'] == 175000
    assert oth_data['total_cents'] == 175000
    assert oth_data['transfers_summary'] == {
        'saved_cents': 50000,
        'withdrawal_cents': 15000,
        'neutral_transfer_cents': 0,
    }

    # Act & Assert: /category-evolution granularidade daily (01..31)
    res_daily = api_client.get(
        f'/api/v1/analytics/category-evolution?category_id={cat_food["id"]}'
        '&year=2026&month=1&granularity=daily&include_subcategories=true',
        headers=headers,
    )
    assert res_daily.status_code == 200
    daily = res_daily.json()
    assert daily['granularity'] == 'daily'
    assert daily['total_cents'] == 100000
    assert len(daily['series']) == 31
    assert daily['series'][0]['label'] == '01'
    assert daily['series'][-1]['label'] == '31'
    assert daily['series'][4]['total_cents'] == 60000  # dia 05
    assert daily['series'][14]['total_cents'] == 40000  # dia 15
    assert [s['name'] for s in daily['subcategories']] == [
        'Mercado Graf',
        'Restaurante Graf',
    ]
    assert daily['subcategories'][0]['percent'] == 60.0
    assert daily['subcategories'][1]['percent'] == 40.0

    # Act & Assert: /category-evolution granularidade monthly (Jan..Dez)
    res_monthly = api_client.get(
        f'/api/v1/analytics/category-evolution?category_id={cat_food["id"]}'
        '&year=2026&month=1&granularity=monthly&include_subcategories=true',
        headers=headers,
    )
    assert res_monthly.status_code == 200
    monthly = res_monthly.json()
    assert monthly['granularity'] == 'monthly'
    assert monthly['total_cents'] == 180000
    assert len(monthly['series']) == 12
    assert [pt['label'] for pt in monthly['series']] == [
        'Jan',
        'Fev',
        'Mar',
        'Abr',
        'Mai',
        'Jun',
        'Jul',
        'Ago',
        'Set',
        'Out',
        'Nov',
        'Dez',
    ]
    assert monthly['series'][0]['total_cents'] == 100000
    assert monthly['series'][2]['total_cents'] == 80000
    assert len(monthly['subcategories']) == 2

    # include_subcategories=false não traz subcategorias
    res_no_sub = api_client.get(
        f'/api/v1/analytics/category-evolution?category_id={cat_food["id"]}'
        '&year=2026&month=1&granularity=daily&include_subcategories=false',
        headers=headers,
    )
    assert res_no_sub.status_code == 200
    assert res_no_sub.json()['total_cents'] == 0
    assert res_no_sub.json()['subcategories'] == []

    # Categoria de outro perfil retorna 404
    res_cross = api_client.get(
        f'/api/v1/analytics/category-evolution?category_id={cat_food["id"]}',
        headers=c_headers,
    )
    assert res_cross.status_code == 404


# ---------------------------------------------------------------------------
# 6. Relatórios Avançados (POST /api/v1/reports/query) com 3 Datas de
#    Referência em Cartão Parcelado, Agrupamentos, Debit Only e Exclusões
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_reports_query_three_date_references_installments_grouping_and_filters(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc_checking = _create_account(
        json_request,
        headers,
        'NuConta Rel',
        initial_balance_cents=500000,
        include_in_balance=True,
    )
    acc_savings = _create_account(
        json_request,
        headers,
        'Poupança Rel',
        account_type='savings',
        include_in_balance=False,
    )
    card = _create_card(
        json_request,
        headers,
        {
            'name': 'Nubank Rel',
            'credit_limit_cents': 500000,
            'default_payment_account_id': acc_checking['id'],
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
    )
    cat_tech = _create_category(json_request, headers, 'Eletrônicos Rel')
    cat_food = _create_category(json_request, headers, 'Alimentação Rel')
    cat_market = _create_category(
        json_request,
        headers,
        'Mercado Rel',
        parent_id=cat_food['id'],
    )
    cat_income = _create_category(
        json_request,
        headers,
        'Renda Rel',
        cat_type='income',
    )
    tag_a = _create_tag(json_request, headers, 'Essencial')
    tag_b = _create_tag(json_request, headers, 'Casa')

    # Compra parcelada 3x em cartão com date_transaction='2026-01-05'
    # (faturas Jan/2026, Fev/2026, Mar/2026 -> 3 x 10000)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Fone Bluetooth 3x',
            'amount_cents': 30000,
            'date_transaction': '2026-01-05',
            'credit_card_id': card['id'],
            'category_id': cat_tech['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'total_installments': 3,
                'amount_mode': 'total_divided',
            },
        },
    )

    # Pagar SOMENTE a fatura de Jan/2026 (efetiva apenas parcela 1/3)
    inv_jan = api_client.get(
        f'/api/v1/cards/{card["id"]}/invoices/2026/1',
        headers=headers,
    ).json()
    pay_jan = json_request(
        'post',
        f'/api/v1/cards/invoices/{inv_jan["summary"]["id"]}/payments',
        payload={
            'account_id': acc_checking['id'],
            'amount_cents': 10000,
            'payment_date': '2026-01-18',
        },
        headers=headers,
    )
    assert pay_jan.status_code == 200

    # Act & Assert 1: date_reference='transaction' em Jan/2026 -> todas as 3
    q_tx = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'date_reference': 'transaction',
            'credit_card_ids': [card['id']],
        },
        headers=headers,
    )
    assert q_tx.status_code == 200
    tx_data = q_tx.json()
    assert len(tx_data['transactions']) == 3
    assert tx_data['total_expense_cents'] == 30000
    assert tx_data['total_cents'] == 30000

    # Act & Assert 2: date_reference='due' em Fev/2026 -> somente parcela 2/3
    q_due = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-02-01',
            'date_end': '2026-02-28',
            'date_reference': 'due',
            'credit_card_ids': [card['id']],
        },
        headers=headers,
    )
    assert q_due.status_code == 200
    due_data = q_due.json()
    assert len(due_data['transactions']) == 1
    assert due_data['transactions'][0]['installment_number'] == 2
    assert due_data['total_expense_cents'] == 10000

    # Act & Assert 3: date_reference='effective', include_pending=False em Jan
    # -> somente efetivados (parcela 1/3 da fatura paga de Jan!)
    q_eff = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'date_reference': 'effective',
            'include_pending': False,
            'credit_card_ids': [card['id']],
        },
        headers=headers,
    )
    assert q_eff.status_code == 200
    eff_data = q_eff.json()
    assert len(eff_data['transactions']) == 1
    assert eff_data['transactions'][0]['installment_number'] == 1
    assert eff_data['transactions'][0]['is_effective'] is True
    assert eff_data['total_expense_cents'] == 10000

    # Adicionar lançamentos em débito (subcategoria + 2 tags, sem categoria,
    # receita e transferências) para testar filtros, agrupamentos e exclusões
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado débito 2 tags',
            'amount_cents': 25000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-12',
            'date_effective': '2026-01-12',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_market['id'],
            'tag_ids': [tag_a['id'], tag_b['id']],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Despesa pendente sem tag',
            'amount_cents': 5000,
            'date_transaction': '2026-01-22',
            'date_due': '2026-01-22',
            'is_effective': False,
            'account_id': acc_checking['id'],
            'category_id': cat_food['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Receita Jan',
            'amount_cents': 120000,
            'date_transaction': '2026-01-08',
            'date_due': '2026-01-08',
            'date_effective': '2026-01-08',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'category_id': cat_income['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aporte poupança',
            'amount_cents': 45000,
            'date_transaction': '2026-01-14',
            'date_due': '2026-01-14',
            'date_effective': '2026-01-14',
            'is_effective': True,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_savings['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Resgate poupança',
            'amount_cents': 15000,
            'date_transaction': '2026-01-20',
            'date_due': '2026-01-20',
            'date_effective': '2026-01-20',
            'is_effective': True,
            'account_id': acc_savings['id'],
            'destination_account_id': acc_checking['id'],
        },
    )

    # debit_only=True exclui compras de cartão (fica 25000 + 5000 = 30000)
    q_debit = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'debit_only': True,
            'sort_by': 'amount_desc',
        },
        headers=headers,
    )
    assert q_debit.status_code == 200
    debit_data = q_debit.json()
    assert debit_data['total_expense_cents'] == 30000
    assert all(
        tx['credit_card_id'] is None for tx in debit_data['transactions']
    )

    # category_ids expande categoria pai para incluir filhas (Mercado Rel)
    q_cat = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'category_ids': [cat_food['id']],
        },
        headers=headers,
    )
    assert q_cat.status_code == 200
    assert q_cat.json()['total_expense_cents'] == 30000
    assert len(q_cat.json()['transactions']) == 2

    # tag_ids com 2 tags na mesma transação -> SEM dupla contagem!
    q_tags = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'tag_ids': [tag_a['id'], tag_b['id']],
        },
        headers=headers,
    )
    assert q_tags.status_code == 200
    assert len(q_tags.json()['transactions']) == 1
    assert q_tags.json()['total_expense_cents'] == 25000

    # Testar todos os group_by: category, subcategory, account, card, tag, none
    base_jan = {
        'report_type': 'expense',
        'date_start': '2026-01-01',
        'date_end': '2026-01-31',
    }
    for group_by, expected_keys in [
        (
            'category',
            {
                f'category:{cat_food["id"]}',
                f'category:{cat_tech["id"]}',
            },
        ),
        (
            'subcategory',
            {
                f'subcategory:{cat_food["id"]}',
                f'subcategory:{cat_market["id"]}',
                f'subcategory:{cat_tech["id"]}',
            },
        ),
        ('account', {f'account:{acc_checking["id"]}', 'account:card'}),
        ('card', {f'card:{card["id"]}', 'card:debit'}),
        ('tag', {f'tag:{tag_a["id"]}', f'tag:{tag_b["id"]}', 'tag:none'}),
        ('none', set()),
    ]:
        res_g = json_request(
            'post',
            '/api/v1/reports/query',
            payload={**base_jan, 'group_by': group_by},
            headers=headers,
        )
        assert res_g.status_code == 200
        keys = {g['key'] for g in res_g.json()['groups']}
        assert keys == expected_keys

    # report_type='cashflow' e 'all': transfer e invoice_payment NUNCA entram
    # em total_expense_cents nem total_income_cents, mas saved/withdrawal sim!
    q_cf = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'cashflow',
            'date_start': '2026-01-01',
            'date_end': '2026-03-31',
            'chart_type': 'monthly_evolution',
            'account_ids': [acc_checking['id']],
            'credit_card_ids': [card['id']],
        },
        headers=headers,
    )
    assert q_cf.status_code == 200
    cf_data = q_cf.json()
    assert cf_data['total_income_cents'] == 120000
    assert cf_data['total_expense_cents'] == 60000
    assert cf_data['total_cents'] == 60000
    assert cf_data['saved_cents'] == 45000
    assert cf_data['withdrawal_cents'] == 15000
    assert all(
        tx['type'] in ('income', 'expense') for tx in cf_data['transactions']
    )
    assert [pt['period'] for pt in cf_data['series']] == [
        '2026-01',
        '2026-02',
        '2026-03',
    ]

    # report_type='income', status='effective' e 'pending' + include_pending
    q_inc = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'income',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'status': 'effective',
            'account_ids': [acc_checking['id']],
            'chart_type': 'daily_evolution',
        },
        headers=headers,
    )
    assert q_inc.status_code == 200
    assert q_inc.json()['total_cents'] == 120000
    assert len(q_inc.json()['series']) == 31

    q_pend = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'status': 'pending',
            'include_pending': True,
            'recurrence_types': ['variable'],
        },
        headers=headers,
    )
    assert q_pend.status_code == 200
    assert q_pend.json()['total_expense_cents'] == 5000

    q_pend_none = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-01-01',
            'date_end': '2026-01-31',
            'status': 'pending',
            'include_pending': False,
        },
        headers=headers,
    )
    assert q_pend_none.status_code == 200
    assert q_pend_none.json()['transactions'] == []

    # Data final < data inicial retorna 400
    q_bad = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-02-01',
            'date_end': '2026-01-01',
        },
        headers=headers,
    )
    assert q_bad.status_code == 400
    assert q_bad.json()['code'] == 'INVALID_DATE_RANGE'


# ---------------------------------------------------------------------------
# 7. CRUD de Filtros Salvos, 409 Duplicado e Isolamento entre Perfis
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_saved_filters_crud_duplicate_409_and_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    p_headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    base_config = {
        'report_type': 'expense',
        'date_start': '2026-01-01',
        'date_end': '2026-01-31',
        'date_reference': 'due',
        'group_by': 'category',
        'chart_type': 'horizontal_bar',
    }

    # Act: POST 201
    res_1 = json_request(
        'post',
        '/api/v1/reports/saved-filters',
        payload={
            'name': 'Despesas Mensais',
            'report_type': 'expense',
            'filter_config': base_config,
            'is_favorite': False,
        },
        headers=p_headers,
    )
    assert res_1.status_code == 201
    sf_1 = res_1.json()
    assert sf_1['name'] == 'Despesas Mensais'
    assert sf_1['is_favorite'] is False

    res_2 = json_request(
        'post',
        '/api/v1/reports/saved-filters',
        payload={
            'name': 'Zebra Favorito',
            'report_type': 'cashflow',
            'filter_config': {**base_config, 'report_type': 'cashflow'},
            'is_favorite': True,
        },
        headers=p_headers,
    )
    assert res_2.status_code == 201
    sf_2 = res_2.json()

    # Assert: GET lista favoritos primeiro
    list_res = api_client.get(
        '/api/v1/reports/saved-filters',
        headers=p_headers,
    )
    assert list_res.status_code == 200
    items = list_res.json()
    assert [i['id'] for i in items] == [sf_2['id'], sf_1['id']]

    # Assert: 409 em nome duplicado (case-insensitive) no mesmo perfil
    dup_res = json_request(
        'post',
        '/api/v1/reports/saved-filters',
        payload={
            'name': 'despesas mensais',
            'report_type': 'expense',
            'filter_config': base_config,
        },
        headers=p_headers,
    )
    assert dup_res.status_code == 409
    assert dup_res.json()['code'] == 'DUPLICATE_SAVED_FILTER_NAME'

    # Mesmo nome em outro perfil é permitido (isolamento)
    res_company = json_request(
        'post',
        '/api/v1/reports/saved-filters',
        payload={
            'name': 'Despesas Mensais',
            'report_type': 'expense',
            'filter_config': base_config,
        },
        headers=c_headers,
    )
    assert res_company.status_code == 201

    # Act: PATCH renomear, alternar is_favorite e atualizar filter_config
    patch_res = json_request(
        'patch',
        f'/api/v1/reports/saved-filters/{sf_1["id"]}',
        payload={
            'name': 'Despesas Q1',
            'report_type': 'all',
            'is_favorite': True,
            'filter_config': {
                **base_config,
                'report_type': 'all',
                'date_end': '2026-03-31',
            },
        },
        headers=p_headers,
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched['name'] == 'Despesas Q1'
    assert patched['report_type'] == 'all'
    assert patched['is_favorite'] is True
    assert patched['filter_config']['date_end'] == '2026-03-31'

    # PATCH com nome duplicado -> 409; nome em branco / datas invertidas -> 400
    assert (
        json_request(
            'patch',
            f'/api/v1/reports/saved-filters/{sf_1["id"]}',
            payload={'name': 'Zebra Favorito'},
            headers=p_headers,
        ).status_code
        == 409
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/reports/saved-filters/{sf_1["id"]}',
            payload={'name': '   '},
            headers=p_headers,
        ).status_code
        == 400
    )
    assert (
        json_request(
            'post',
            '/api/v1/reports/saved-filters',
            payload={
                'name': 'Datas inválidas',
                'report_type': 'expense',
                'filter_config': {
                    **base_config,
                    'date_start': '2026-04-01',
                    'date_end': '2026-03-01',
                },
            },
            headers=p_headers,
        ).status_code
        == 400
    )

    # Isolamento: Empresa vê só seu filtro e recebe 404 nos de Pessoal
    list_comp = api_client.get(
        '/api/v1/reports/saved-filters',
        headers=c_headers,
    )
    assert list_comp.status_code == 200
    assert len(list_comp.json()) == 1
    assert list_comp.json()[0]['id'] == res_company.json()['id']

    assert (
        json_request(
            'patch',
            f'/api/v1/reports/saved-filters/{sf_1["id"]}',
            payload={'is_favorite': False},
            headers=c_headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'delete',
            f'/api/v1/reports/saved-filters/{sf_1["id"]}',
            headers=c_headers,
        ).status_code
        == 404
    )

    # Act: DELETE 204
    del_res = json_request(
        'delete',
        f'/api/v1/reports/saved-filters/{sf_1["id"]}',
        headers=p_headers,
    )
    assert del_res.status_code == 204
    assert not SavedFilter.objects.filter(pk=sf_1['id']).exists()

    # __str__ de SavedFilter e guards internos de reports.services
    sf_obj = SavedFilter.objects.get(pk=sf_2['id'])
    assert str(sf_obj) == 'Zebra Favorito'

    with pytest.raises(DomainError) as exc_period:
        report_services._validate_period(1999, 1)
    assert exc_period.value.code == 'INVALID_PERIOD'

    with pytest.raises(DomainError) as exc_ref:
        report_services._validate_date_reference('invalid')
    assert exc_ref.value.code == 'INVALID_DATE_REFERENCE'

    with pytest.raises(DomainError) as exc_tab:
        report_services.get_analytics_overview(
            profile_id=default_profile.id,
            year=2026,
            month=1,
            tab='invalid',  # type: ignore[arg-type]
        )
    assert exc_tab.value.code == 'INVALID_ANALYTICS_TAB'

    with pytest.raises(DomainError) as exc_gran:
        report_services.get_category_evolution(
            profile_id=default_profile.id,
            category_id=1,
            year=2026,
            month=1,
            granularity='weekly',  # type: ignore[arg-type]
        )
    assert exc_gran.value.code == 'INVALID_GRANULARITY'
