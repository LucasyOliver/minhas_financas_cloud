from __future__ import annotations

import csv
import io
import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from apps.accounts.models import Account
from apps.backups import importer
from apps.cards.models import CardInvoice, InvoicePayment, InvoiceStatus
from apps.categories.models import Tag
from apps.transactions.models import RecurrenceException, Transaction
from django.db import connection
from django.test.utils import CaptureQueriesContext

# ---------------------------------------------------------------------------
# Helpers locais (padrão AAA)
# ---------------------------------------------------------------------------


def _create_account(
    json_request,
    headers: dict[str, str],
    name: str,
    *,
    initial_balance_cents: int = 0,
    is_default: bool = False,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': name,
            'account_type': 'checking',
            'initial_balance_cents': initial_balance_cents,
            'include_in_balance': True,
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
    name: str,
    payment_account_id: int,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/cards',
        payload={
            'name': name,
            'credit_limit_cents': 500000,
            'default_payment_account_id': payment_account_id,
            'closing_mode': 'fixed_day',
            'closing_day': 10,
            'due_day': 20,
        },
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


# ---------------------------------------------------------------------------
# 1. Contas: display_order, PATCH /api/v1/accounts/reorder & backup legado
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_accounts_reorder_persists_reflects_in_list_dashboard_and_isolates(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    p_headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    acc_alpha = _create_account(
        json_request,
        p_headers,
        'Alpha',
        is_default=True,
    )
    acc_beta = _create_account(json_request, p_headers, 'Beta')
    acc_gamma = _create_account(json_request, p_headers, 'Gamma')
    acc_archived = _create_account(json_request, p_headers, 'Delta Arquivada')
    api_client.post(
        f'/api/v1/accounts/{acc_archived["id"]}/archive',
        headers=p_headers,
    )
    acc_company = _create_account(json_request, c_headers, 'Empresa Conta')

    # Legacy order before any reorder: display_order=0 -> (-is_default, name)
    initial_list = api_client.get('/api/v1/accounts', headers=p_headers).json()
    assert [a['id'] for a in initial_list['items']] == [
        acc_alpha['id'],
        acc_beta['id'],
        acc_gamma['id'],
    ]
    assert all(a['display_order'] == 0 for a in initial_list['items'])

    # Act: reorder partial subset [Gamma, Beta] (Alpha & archived follow after)
    reorder_res = json_request(
        'patch',
        '/api/v1/accounts/reorder',
        payload={'account_ids': [acc_gamma['id'], acc_beta['id']]},
        headers=p_headers,
    )

    # Assert: response 200 with updated order and display_order 1, 2, 3
    assert reorder_res.status_code == 200, reorder_res.json()
    reordered = reorder_res.json()
    assert [a['id'] for a in reordered] == [
        acc_gamma['id'],
        acc_beta['id'],
        acc_alpha['id'],
    ]
    assert [a['display_order'] for a in reordered] == [1, 2, 3]
    assert Account.objects.get(pk=acc_archived['id']).display_order == 4

    # Assert: GET /api/v1/accounts respects persisted display_order
    list_after = api_client.get('/api/v1/accounts', headers=p_headers).json()
    assert [a['id'] for a in list_after['items']] == [
        acc_gamma['id'],
        acc_beta['id'],
        acc_alpha['id'],
    ]

    # Assert: GET /api/v1/dashboard respects display_order in accounts list
    dash_res = api_client.get(
        '/api/v1/dashboard?year=2026&month=3',
        headers=p_headers,
    )
    assert dash_res.status_code == 200
    dash_accounts = dash_res.json()['accounts']
    assert [a['id'] for a in dash_accounts] == [
        acc_gamma['id'],
        acc_beta['id'],
        acc_alpha['id'],
    ]

    # Assert: creating a new account after manual reorder places it at the end
    acc_new = _create_account(json_request, p_headers, 'Aaa Nova Conta')
    assert acc_new['display_order'] == 5
    list_with_new = api_client.get(
        '/api/v1/accounts',
        headers=p_headers,
    ).json()
    assert [a['id'] for a in list_with_new['items']] == [
        acc_gamma['id'],
        acc_beta['id'],
        acc_alpha['id'],
        acc_new['id'],
    ]

    # Assert: validation errors (duplicate IDs -> 400, other profile -> 404)
    dup_res = json_request(
        'patch',
        '/api/v1/accounts/reorder',
        payload={'account_ids': [acc_gamma['id'], acc_gamma['id']]},
        headers=p_headers,
    )
    assert dup_res.status_code == 400
    assert dup_res.json()['code'] == 'DUPLICATE_ACCOUNT_IDS'

    cross_res = json_request(
        'patch',
        '/api/v1/accounts/reorder',
        payload={'account_ids': [acc_gamma['id'], acc_company['id']]},
        headers=p_headers,
    )
    assert cross_res.status_code == 404
    assert cross_res.json()['code'] == 'ACCOUNT_NOT_FOUND'

    unknown_res = json_request(
        'patch',
        '/api/v1/accounts/reorder',
        payload={'account_ids': [999999]},
        headers=p_headers,
    )
    assert unknown_res.status_code == 404
    assert unknown_res.json()['code'] == 'ACCOUNT_NOT_FOUND'


@pytest.mark.django_db
def test_importer_legacy_backup_without_display_order_defaults_to_zero(
    json_request,
    default_profile,
    profile_headers,
    tmp_path: Path,
):
    # Arrange: create an account and export portable payload
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Legada')

    # 1) Legacy portable JSON without display_order field
    payload = importer.export_portable_json_payload()
    for row in payload['tables']['accounts']:
        row.pop('display_order', None)

    importer.load_portable_payload_into_db(payload)
    restored = Account.objects.get(pk=acc['id'])
    assert restored.display_order == 0

    # 2) Legacy SQLite DB whose accounts table lacks display_order column
    legacy_db = tmp_path / 'legacy_desktop.sqlite3'
    with closing(sqlite3.connect(str(legacy_db))) as conn:
        conn.execute(
            """
            CREATE TABLE profiles (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                icon TEXT NOT NULL,
                color TEXT NOT NULL,
                is_default INTEGER NOT NULL,
                is_archived INTEGER NOT NULL,
                balance_config TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        conn.execute(
            """
            CREATE TABLE accounts (
                id INTEGER PRIMARY KEY,
                profile_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                account_type TEXT NOT NULL,
                institution TEXT,
                icon TEXT NOT NULL,
                color TEXT NOT NULL,
                initial_balance_cents INTEGER NOT NULL,
                include_in_balance INTEGER NOT NULL,
                is_default INTEGER NOT NULL,
                is_archived INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        conn.execute(
            """
            INSERT INTO profiles VALUES (
                1, 'Pessoal', 'user', '#2563EB', 1, 0, '{}',
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            """
        )
        conn.execute(
            """
            INSERT INTO accounts VALUES (
                10, 1, 'Carteira Antiga', 'wallet', NULL, 'wallet', '#2563EB',
                50000, 1, 1, 0,
                '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'
            );
            """
        )
        conn.commit()

    # Act
    extracted = importer.extract_sqlite_to_portable_payload(legacy_db)
    assert extracted['tables']['accounts'][0]['display_order'] == 0
    importer.load_portable_payload_into_db(extracted)

    # Assert
    reloaded = Account.objects.get(pk=10)
    assert reloaded.name == 'Carteira Antiga'
    assert reloaded.display_order == 0


# ---------------------------------------------------------------------------
# 2. Categorias: totais mensais opcionais, rollup, filtros e zero N+1
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_categories_monthly_totals_rollup_filters_and_no_n_plus_one(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc1 = _create_account(
        json_request,
        headers,
        'Conta Corrente',
        initial_balance_cents=500000,
    )
    acc2 = _create_account(json_request, headers, 'Poupança')
    card = _create_card(json_request, headers, 'Cartão Visa', acc1['id'])

    cat_food = _create_category(json_request, headers, 'Comida M8')
    sub_market = _create_category(
        json_request,
        headers,
        'Mercado M8',
        parent_id=cat_food['id'],
    )
    sub_delivery = _create_category(
        json_request,
        headers,
        'Delivery M8',
        parent_id=cat_food['id'],
    )
    cat_empty = _create_category(json_request, headers, 'Sem Gastos M8')
    cat_salary = _create_category(
        json_request,
        headers,
        'Salário M8',
        cat_type='income',
    )

    # Extra categories to ensure query count stays constant O(1)
    for idx in range(8):
        extra_root = _create_category(json_request, headers, f'Extra {idx}')
        _create_category(
            json_request,
            headers,
            f'Extra Sub {idx}',
            parent_id=extra_root['id'],
        )

    # Effective direct expense on root (due Mar, tx Feb, eff Mar)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Almoço raiz',
            'amount_cents': 10000,
            'date_transaction': '2026-02-28',
            'date_due': '2026-03-05',
            'date_effective': '2026-03-05',
            'is_effective': True,
            'account_id': acc1['id'],
            'category_id': cat_food['id'],
        },
    )
    # Effective expense on sub_market
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Supermercado',
            'amount_cents': 25000,
            'date_transaction': '2026-03-10',
            'date_due': '2026-03-10',
            'date_effective': '2026-03-10',
            'is_effective': True,
            'account_id': acc1['id'],
            'category_id': sub_market['id'],
        },
    )
    # Pending expense on sub_delivery
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'iFood pendente',
            'amount_cents': 8000,
            'date_transaction': '2026-03-15',
            'date_due': '2026-03-15',
            'is_effective': False,
            'account_id': acc1['id'],
            'category_id': sub_delivery['id'],
        },
    )
    # Ignored expense on sub_market (MUST be excluded)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Reembolsável ignorado',
            'amount_cents': 99000,
            'date_transaction': '2026-03-12',
            'date_due': '2026-03-12',
            'date_effective': '2026-03-12',
            'is_effective': True,
            'ignore_in_totals': True,
            'account_id': acc1['id'],
            'category_id': sub_market['id'],
        },
    )
    # Transfer (MUST be excluded)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Transferência reserva',
            'amount_cents': 70000,
            'date_transaction': '2026-03-14',
            'date_due': '2026-03-14',
            'date_effective': '2026-03-14',
            'is_effective': True,
            'account_id': acc1['id'],
            'destination_account_id': acc2['id'],
        },
    )
    # Card purchase + invoice payment (purchase counts on cat_food,
    # invoice_payment must NOT double count)
    card_tx = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Padaria cartão',
            'amount_cents': 5000,
            'date_transaction': '2026-03-04',
            'credit_card_id': card['id'],
            'category_id': sub_market['id'],
        },
    )
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{card_tx["invoice_id"]}/payments',
        payload={
            'account_id': acc1['id'],
            'amount_cents': 5000,
            'payment_date': '2026-03-20',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200, pay_res.json()

    # Income in March
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Março',
            'amount_cents': 400000,
            'date_transaction': '2026-03-01',
            'date_due': '2026-03-01',
            'date_effective': '2026-03-01',
            'is_effective': True,
            'account_id': acc1['id'],
            'category_id': cat_salary['id'],
        },
    )

    # 1) Without year/month -> monthly_total_cents is None and <= 2 domain SQLs
    with CaptureQueriesContext(connection) as no_period_queries:
        res_plain = api_client.get('/api/v1/categories', headers=headers)
    assert res_plain.status_code == 200
    plain_tree = res_plain.json()
    plain_domain_sql = [
        q
        for q in no_period_queries
        if 'django_session' not in q['sql'] and 'auth_user' not in q['sql']
    ]
    assert len(plain_domain_sql) <= 2
    for root in plain_tree:
        assert root['monthly_total_cents'] is None
        for sub in root['subcategories']:
            assert sub['monthly_total_cents'] is None

    # 2) With year=2026&month=3 (include_pending=true, date_reference=due)
    with CaptureQueriesContext(connection) as month_queries:
        res_month = api_client.get(
            '/api/v1/categories?year=2026&month=3',
            headers=headers,
        )
    assert res_month.status_code == 200
    month_domain_sql = [
        q
        for q in month_queries
        if 'django_session' not in q['sql'] and 'auth_user' not in q['sql']
    ]
    # 1 profile + 1 categories + 1 recurrence_rules + 1 aggregated tx = 4 SQLs
    assert len(month_domain_sql) <= 4

    by_id = {c['id']: c for c in res_month.json()}
    food_node = by_id[cat_food['id']]
    food_subs = {s['id']: s for s in food_node['subcategories']}

    # sub_market = 25000 + 5000 (card) = 30000 (ignored 99000 excluded!)
    assert food_subs[sub_market['id']]['monthly_total_cents'] == 30000
    # sub_delivery = 8000 (pending included)
    assert food_subs[sub_delivery['id']]['monthly_total_cents'] == 8000
    # root cat_food = 10000 (direct) + 30000 + 8000 = 48000
    assert food_node['monthly_total_cents'] == 48000
    assert by_id[cat_empty['id']]['monthly_total_cents'] == 0
    assert by_id[cat_salary['id']]['monthly_total_cents'] == 400000

    # 3) include_pending=false excludes pending iFood (8000) and card item
    #    (is_effective=False on card purchase -> wait: card_tx became
    #    is_effective=True when invoice was paid! So 10000 + 25000 + 5000)
    res_eff = api_client.get(
        '/api/v1/categories?year=2026&month=3&include_pending=false',
        headers=headers,
    )
    assert res_eff.status_code == 200
    eff_food = next(c for c in res_eff.json() if c['id'] == cat_food['id'])
    eff_subs = {s['id']: s for s in eff_food['subcategories']}
    assert eff_subs[sub_delivery['id']]['monthly_total_cents'] == 0
    assert eff_food['monthly_total_cents'] == 40000

    # 4) date_reference=transaction puts Almoço raiz (tx date 2026-02-28)
    #    in February instead of March
    res_tx_feb = api_client.get(
        '/api/v1/categories?year=2026&month=2&date_reference=transaction',
        headers=headers,
    )
    assert res_tx_feb.status_code == 200
    feb_food = next(c for c in res_tx_feb.json() if c['id'] == cat_food['id'])
    assert feb_food['monthly_total_cents'] == 10000

    # 5) date_reference=effective reflects effective dates cleanly
    res_eff_ref = api_client.get(
        '/api/v1/categories?year=2026&month=3&date_reference=effective',
        headers=headers,
    )
    assert res_eff_ref.status_code == 200
    eff_ref_food = next(
        c for c in res_eff_ref.json() if c['id'] == cat_food['id']
    )
    assert eff_ref_food['monthly_total_cents'] == 48000

    # 6) Partial period (only year without month) returns 400
    partial_res = api_client.get(
        '/api/v1/categories?year=2026',
        headers=headers,
    )
    assert partial_res.status_code == 400
    assert partial_res.json()['code'] == 'INVALID_PERIOD'


# ---------------------------------------------------------------------------
# 3. Tags: POST /api/v1/tags/{id}/archive (toggle, explícito e isolamento)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_tags_archive_toggle_explicit_and_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    p_headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    acc = _create_account(json_request, p_headers, 'Conta Tag')
    cat = _create_category(json_request, p_headers, 'Cat Tag')
    tag = _create_tag(json_request, p_headers, 'Projeto X')
    other_tag = _create_tag(json_request, c_headers, 'Tag Empresa')

    _create_tx(
        json_request,
        p_headers,
        {
            'type': 'expense',
            'description': 'Compra tagueada',
            'amount_cents': 1500,
            'date_transaction': '2026-03-10',
            'date_due': '2026-03-10',
            'account_id': acc['id'],
            'category_id': cat['id'],
            'tag_ids': [tag['id']],
        },
    )

    # Act: toggle without payload -> True
    toggle_1 = api_client.post(
        f'/api/v1/tags/{tag["id"]}/archive',
        content_type='application/json',
        headers=p_headers,
    )
    assert toggle_1.status_code == 200
    assert toggle_1.json()['is_archived'] is True
    assert toggle_1.json()['usage_count'] == 1

    # Act: toggle again without payload -> False
    toggle_2 = api_client.post(
        f'/api/v1/tags/{tag["id"]}/archive',
        content_type='application/json',
        headers=p_headers,
    )
    assert toggle_2.status_code == 200
    assert toggle_2.json()['is_archived'] is False

    # Act: explicit True (and idempotent True)
    exp_true = json_request(
        'post',
        f'/api/v1/tags/{tag["id"]}/archive',
        payload={'is_archived': True},
        headers=p_headers,
    )
    assert exp_true.status_code == 200
    assert exp_true.json()['is_archived'] is True

    # Act: explicit False -> restores
    exp_false = json_request(
        'post',
        f'/api/v1/tags/{tag["id"]}/archive',
        payload={'is_archived': False},
        headers=p_headers,
    )
    assert exp_false.status_code == 200
    assert exp_false.json()['is_archived'] is False
    assert Tag.objects.get(pk=tag['id']).is_archived is False

    # Assert: cross-profile returns 404 and does not modify target tag
    cross = api_client.post(
        f'/api/v1/tags/{other_tag["id"]}/archive',
        content_type='application/json',
        headers=p_headers,
    )
    assert cross.status_code == 404
    assert cross.json()['code'] == 'TAG_NOT_FOUND'
    assert Tag.objects.get(pk=other_tag['id']).is_archived is False


# ---------------------------------------------------------------------------
# 4. Lançamentos: batch-update e batch-delete
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_transactions_batch_update_and_guards(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    p_headers = profile_headers(default_profile)
    c_headers = profile_headers(company_profile)

    acc1 = _create_account(
        json_request,
        p_headers,
        'Conta Lote 1',
        initial_balance_cents=300000,
    )
    acc2 = _create_account(json_request, p_headers, 'Conta Lote 2')
    card = _create_card(json_request, p_headers, 'Card Lote', acc1['id'])

    cat_exp1 = _create_category(json_request, p_headers, 'Desp Lote A')
    cat_exp2 = _create_category(json_request, p_headers, 'Desp Lote B')
    cat_arch = _create_category(json_request, p_headers, 'Desp Arquivada')
    arch_cat_res = api_client.post(
        f'/api/v1/categories/{cat_arch["id"]}/archive',
        content_type='application/json',
        headers=p_headers,
    )
    assert arch_cat_res.status_code == 200
    cat_inc = _create_category(
        json_request,
        p_headers,
        'Rec Lote',
        cat_type='income',
    )
    tag1 = _create_tag(json_request, p_headers, 'Tag A')
    tag2 = _create_tag(json_request, p_headers, 'Tag B')

    tx1 = _create_tx(
        json_request,
        p_headers,
        {
            'type': 'expense',
            'description': 'Tx 1',
            'amount_cents': 1000,
            'date_transaction': '2026-03-05',
            'date_due': '2026-03-05',
            'account_id': acc1['id'],
            'category_id': cat_exp1['id'],
            'tag_ids': [tag1['id']],
        },
    )
    tx2 = _create_tx(
        json_request,
        p_headers,
        {
            'type': 'expense',
            'description': 'Tx 2',
            'amount_cents': 2000,
            'date_transaction': '2026-03-06',
            'date_due': '2026-03-06',
            'account_id': acc1['id'],
            'category_id': cat_exp1['id'],
        },
    )
    tx_inc = _create_tx(
        json_request,
        p_headers,
        {
            'type': 'income',
            'description': 'Receita',
            'amount_cents': 5000,
            'date_transaction': '2026-03-06',
            'date_due': '2026-03-06',
            'account_id': acc1['id'],
            'category_id': cat_inc['id'],
        },
    )
    tx_transfer = _create_tx(
        json_request,
        p_headers,
        {
            'type': 'transfer',
            'description': 'Transf',
            'amount_cents': 3000,
            'date_transaction': '2026-03-06',
            'date_due': '2026-03-06',
            'account_id': acc1['id'],
            'destination_account_id': acc2['id'],
        },
    )
    tx_card = _create_tx(
        json_request,
        p_headers,
        {
            'type': 'expense',
            'description': 'Compra fatura fechada',
            'amount_cents': 4000,
            'date_transaction': '2026-03-04',
            'credit_card_id': card['id'],
            'category_id': cat_exp1['id'],
        },
    )
    # Mark invoice as closed
    CardInvoice.objects.filter(pk=tx_card['invoice_id']).update(
        status=InvoiceStatus.CLOSED
    )

    # Company tx for cross-profile isolation check
    c_acc = _create_account(json_request, c_headers, 'Conta Emp')
    c_cat = _create_category(json_request, c_headers, 'Cat Emp')
    c_tx = _create_tx(
        json_request,
        c_headers,
        {
            'type': 'expense',
            'description': 'Emp Tx',
            'amount_cents': 1000,
            'date_transaction': '2026-03-05',
            'date_due': '2026-03-05',
            'account_id': c_acc['id'],
            'category_id': c_cat['id'],
        },
    )

    # Act: batch-update category, add tags (including already-present tag1),
    # and ignore_in_totals=True
    res_ok = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx1['id'], tx2['id']],
            'category_id': cat_exp2['id'],
            'add_tag_ids': [tag1['id'], tag2['id']],
            'ignore_in_totals': True,
        },
        headers=p_headers,
    )

    # Assert
    assert res_ok.status_code == 200, res_ok.json()
    assert res_ok.json() == {
        'affected_count': 2,
        'transaction_ids': [tx1['id'], tx2['id']],
    }
    db_tx1 = Transaction.objects.get(pk=tx1['id'])
    db_tx2 = Transaction.objects.get(pk=tx2['id'])
    assert db_tx1.category_id == cat_exp2['id']
    assert db_tx2.category_id == cat_exp2['id']
    assert db_tx1.ignore_in_totals is True
    assert db_tx2.ignore_in_totals is True
    assert set(db_tx1.tags.values_list('id', flat=True)) == {
        tag1['id'],
        tag2['id'],
    }
    assert set(db_tx2.tags.values_list('id', flat=True)) == {
        tag1['id'],
        tag2['id'],
    }

    # Act: clear_category=True
    res_clear = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx2['id']],
            'clear_category': True,
        },
        headers=p_headers,
    )
    assert res_clear.status_code == 200
    assert Transaction.objects.get(pk=tx2['id']).category_id is None

    # Guard: closed invoice blocks entire batch atomically
    res_closed = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx1['id'], tx_card['id']],
            'ignore_in_totals': False,
        },
        headers=p_headers,
    )
    assert res_closed.status_code == 409
    assert res_closed.json()['code'] == 'INVOICE_LOCKED'
    # tx1 remained True (no partial update!)
    assert Transaction.objects.get(pk=tx1['id']).ignore_in_totals is True

    # Guard: archived category rejected
    res_arch = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx1['id']],
            'category_id': cat_arch['id'],
        },
        headers=p_headers,
    )
    assert res_arch.status_code == 400
    assert res_arch.json()['code'] == 'CATEGORY_ARCHIVED'

    # Guard: transfer cannot receive expense/income category
    res_transfer = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx1['id'], tx_transfer['id']],
            'category_id': cat_exp1['id'],
        },
        headers=p_headers,
    )
    assert res_transfer.status_code == 400
    assert res_transfer.json()['code'] == 'CATEGORY_NOT_ALLOWED_ON_TRANSFER'

    # Guard: category type mismatch (expense category on income tx)
    res_mismatch = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx1['id'], tx_inc['id']],
            'category_id': cat_exp1['id'],
        },
        headers=p_headers,
    )
    assert res_mismatch.status_code == 400
    assert res_mismatch.json()['code'] == 'CATEGORY_TYPE_MISMATCH'

    # Guard: conflicting category_id + clear_category=True returns 400
    res_conflict = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx1['id']],
            'category_id': cat_exp1['id'],
            'clear_category': True,
        },
        headers=p_headers,
    )
    assert res_conflict.status_code == 400
    assert res_conflict.json()['code'] == 'CONFLICTING_CATEGORY_UPDATE'

    # Guard: cross-profile transaction returns 404
    res_cross = json_request(
        'post',
        '/api/v1/transactions/batch-update',
        payload={
            'transaction_ids': [tx1['id'], c_tx['id']],
            'ignore_in_totals': False,
        },
        headers=p_headers,
    )
    assert res_cross.status_code == 404
    assert res_cross.json()['code'] == 'TRANSACTION_NOT_FOUND'


@pytest.mark.django_db
def test_transactions_batch_delete_guards_open_invoice_and_fixed_exception(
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
        'Conta Delete',
        initial_balance_cents=400000,
    )
    card_open = _create_card(
        json_request,
        headers,
        'Card Aberto',
        acc['id'],
    )
    card_paid = _create_card(
        json_request,
        headers,
        'Card Pago',
        acc['id'],
    )
    cat = _create_category(json_request, headers, 'Desp Delete')

    # Normal tx
    tx_normal = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Tx Normal',
            'amount_cents': 1500,
            'date_transaction': '2026-03-05',
            'date_due': '2026-03-05',
            'account_id': acc['id'],
            'category_id': cat['id'],
        },
    )
    # Fixed monthly recurrence starting Jan 2026 -> materialize up to Mar 2026
    tx_fixed_jan = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel Fixo',
            'amount_cents': 100000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'account_id': acc['id'],
            'category_id': cat['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )
    # Trigger materialization for Feb and Mar
    mar_list = api_client.get(
        '/api/v1/transactions?year=2026&month=3',
        headers=headers,
    ).json()
    tx_fixed_mar = next(
        t for t in mar_list['items'] if t['description'] == 'Aluguel Fixo'
    )

    # Open invoice card tx (future date so invoice stays genuinely OPEN)
    tx_card_open = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra aberta',
            'amount_cents': 20000,
            'date_transaction': '2027-03-04',
            'credit_card_id': card_open['id'],
            'category_id': cat['id'],
        },
    )

    # Closed invoice card tx (explicitly closed)
    tx_card_closed = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra fechada',
            'amount_cents': 8000,
            'date_transaction': '2027-04-04',
            'credit_card_id': card_open['id'],
            'category_id': cat['id'],
        },
    )
    CardInvoice.objects.filter(pk=tx_card_closed['invoice_id']).update(
        status=InvoiceStatus.CLOSED
    )

    # Paid invoice card tx + invoice payment tx
    tx_card_paid = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra paga',
            'amount_cents': 12000,
            'date_transaction': '2026-03-04',
            'credit_card_id': card_paid['id'],
            'category_id': cat['id'],
        },
    )
    pay_res = json_request(
        'post',
        f'/api/v1/cards/invoices/{tx_card_paid["invoice_id"]}/payments',
        payload={
            'account_id': acc['id'],
            'amount_cents': 12000,
            'payment_date': '2026-03-20',
        },
        headers=headers,
    )
    assert pay_res.status_code == 200, pay_res.json()
    inv_payment = InvoicePayment.objects.get(
        invoice_id=tx_card_paid['invoice_id']
    )

    # 1) Guard: blocking batch-delete with closed invoice tx (no corruption!)
    res_closed_block = json_request(
        'post',
        '/api/v1/transactions/batch-delete',
        payload={'transaction_ids': [tx_normal['id'], tx_card_closed['id']]},
        headers=headers,
    )
    assert res_closed_block.status_code == 409
    assert res_closed_block.json()['code'] == 'INVOICE_LOCKED'
    assert Transaction.objects.filter(pk=tx_normal['id']).exists()
    assert Transaction.objects.filter(pk=tx_card_closed['id']).exists()

    # 2) Guard: blocking batch-delete with paid invoice tx (no corruption!)
    res_paid_block = json_request(
        'post',
        '/api/v1/transactions/batch-delete',
        payload={'transaction_ids': [tx_normal['id'], tx_card_paid['id']]},
        headers=headers,
    )
    assert res_paid_block.status_code == 409
    assert res_paid_block.json()['code'] == 'INVOICE_LOCKED'
    assert Transaction.objects.filter(pk=tx_normal['id']).exists()
    assert Transaction.objects.filter(pk=tx_card_paid['id']).exists()

    # 3) Guard: blocking batch-delete with invoice_payment tx (no corruption!)
    res_pay_block = json_request(
        'post',
        '/api/v1/transactions/batch-delete',
        payload={
            'transaction_ids': [tx_normal['id'], inv_payment.transaction_id]
        },
        headers=headers,
    )
    assert res_pay_block.status_code == 409
    assert res_pay_block.json()['code'] == 'INVOICE_PAYMENT_LOCKED'
    assert Transaction.objects.filter(pk=tx_normal['id']).exists()
    assert Transaction.objects.filter(pk=inv_payment.transaction_id).exists()

    # 4) Act: valid batch-delete of normal + open-invoice card + fixed Mar
    res_del = json_request(
        'post',
        '/api/v1/transactions/batch-delete',
        payload={
            'transaction_ids': [
                tx_normal['id'],
                tx_card_open['id'],
                tx_fixed_mar['id'],
            ]
        },
        headers=headers,
    )

    # Assert: all 3 deleted, RecurrenceException created, open invoice updated
    assert res_del.status_code == 200, res_del.json()
    assert res_del.json() == {
        'affected_count': 3,
        'transaction_ids': [
            tx_normal['id'],
            tx_card_open['id'],
            tx_fixed_mar['id'],
        ],
    }
    assert not Transaction.objects.filter(
        id__in=[tx_normal['id'], tx_card_open['id'], tx_fixed_mar['id']]
    ).exists()

    # Fixed occurrence exception prevents resurrection on month reload!
    assert RecurrenceException.objects.filter(
        recurrence_rule_id=tx_fixed_jan['recurrence_rule_id'],
        occurrence_date=date(2026, 3, 10),
    ).exists()
    mar_after = api_client.get(
        '/api/v1/transactions?year=2026&month=3',
        headers=headers,
    ).json()
    assert not any(
        t['description'] == 'Aluguel Fixo' for t in mar_after['items']
    )

    # Open invoice recomputed to 0
    card_open_detail = api_client.get(
        f'/api/v1/cards/{card_open["id"]}/invoices/2027/3',
        headers=headers,
    ).json()
    assert card_open_detail['summary']['net_due_cents'] == 0


# ---------------------------------------------------------------------------
# 5. Relatórios: Modo Comparativo & Exportação CSV com proteção Formula Inj.
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_reports_comparison_full_month_and_custom_range(
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Relatórios')
    cat_food = _create_category(json_request, headers, 'Food Comp')
    cat_leisure = _create_category(json_request, headers, 'Leisure Comp')
    cat_travel = _create_category(json_request, headers, 'Travel Comp')

    # February 2026 (2026-02-01..2026-02-28): Food=10000, Travel=4000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado Fev',
            'amount_cents': 10000,
            'date_transaction': '2026-02-15',
            'date_due': '2026-02-15',
            'account_id': acc['id'],
            'category_id': cat_food['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Viagem Fev',
            'amount_cents': 4000,
            'date_transaction': '2026-02-28',
            'date_due': '2026-02-28',
            'account_id': acc['id'],
            'category_id': cat_travel['id'],
        },
    )

    # March 2026 (2026-03-01..2026-03-31): Food=12500, Leisure=5000
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Mercado Mar',
            'amount_cents': 12500,
            'date_transaction': '2026-03-12',
            'date_due': '2026-03-12',
            'account_id': acc['id'],
            'category_id': cat_food['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Cinema Mar',
            'amount_cents': 5000,
            'date_transaction': '2026-03-15',
            'date_due': '2026-03-15',
            'account_id': acc['id'],
            'category_id': cat_leisure['id'],
        },
    )

    # 1) Default compare_previous_period=False keeps comparison=None
    res_plain = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-03-01',
            'date_end': '2026-03-31',
            'group_by': 'category',
        },
        headers=headers,
    )
    assert res_plain.status_code == 200
    plain_body = res_plain.json()
    assert plain_body['comparison'] is None
    for grp in plain_body['groups']:
        assert grp['previous_total_cents'] is None
        assert grp['delta_cents'] is None
        assert grp['delta_percent'] is None

    # 2) Full month 2026-03-01..2026-03-31 -> 2026-02-01..2026-02-28
    res_comp = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-03-01',
            'date_end': '2026-03-31',
            'group_by': 'category',
            'compare_previous_period': True,
        },
        headers=headers,
    )
    assert res_comp.status_code == 200, res_comp.json()
    body = res_comp.json()
    assert body['total_cents'] == 17500
    assert body['comparison'] == {
        'previous_date_start': '2026-02-01',
        'previous_date_end': '2026-02-28',
        'previous_total_cents': 14000,
        'delta_cents': 3500,
        'delta_percent': 25.0,
    }

    groups_by_key = {g['key']: g for g in body['groups']}
    # Food: 12500 vs 10000 -> +2500 (+25.0%)
    food_g = groups_by_key[f'category:{cat_food["id"]}']
    assert food_g['previous_total_cents'] == 10000
    assert food_g['delta_cents'] == 2500
    assert food_g['delta_percent'] == 25.0

    # Leisure: 5000 vs 0 -> +5000 (delta_percent=None)
    leisure_g = groups_by_key[f'category:{cat_leisure["id"]}']
    assert leisure_g['previous_total_cents'] == 0
    assert leisure_g['delta_cents'] == 5000
    assert leisure_g['delta_percent'] is None

    # Travel: 0 vs 4000 -> -4000 (-100.0%)
    travel_g = groups_by_key[f'category:{cat_travel["id"]}']
    assert travel_g['total_cents'] == 0
    assert travel_g['previous_total_cents'] == 4000
    assert travel_g['delta_cents'] == -4000
    assert travel_g['delta_percent'] == -100.0

    # 3) Custom arbitrary range: 2026-03-10..2026-03-19 (10 days)
    #    Previous period: 2026-02-28..2026-03-09 (10 days) -> captures Viagem
    res_custom = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-03-10',
            'date_end': '2026-03-19',
            'group_by': 'category',
            'compare_previous_period': True,
        },
        headers=headers,
    )
    assert res_custom.status_code == 200
    comp_custom = res_custom.json()['comparison']
    assert comp_custom['previous_date_start'] == '2026-02-28'
    assert comp_custom['previous_date_end'] == '2026-03-09'
    assert comp_custom['previous_total_cents'] == 4000
    assert comp_custom['delta_cents'] == 13500
    assert comp_custom['delta_percent'] == 337.5

    # 4) Leap year full month: 2024-03-01..2024-03-31 -> 2024-02-01..2024-02-29
    res_leap = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2024-03-01',
            'date_end': '2024-03-31',
            'compare_previous_period': True,
        },
        headers=headers,
    )
    assert res_leap.status_code == 200
    assert res_leap.json()['comparison']['previous_date_start'] == '2024-02-01'
    assert res_leap.json()['comparison']['previous_date_end'] == '2024-02-29'

    # 5) Full quarter: 2026-04-01..2026-06-30 -> 2026-01-01..2026-03-31
    res_q2 = json_request(
        'post',
        '/api/v1/reports/query',
        payload={
            'report_type': 'expense',
            'date_start': '2026-04-01',
            'date_end': '2026-06-30',
            'compare_previous_period': True,
        },
        headers=headers,
    )
    assert res_q2.status_code == 200
    assert res_q2.json()['comparison']['previous_date_start'] == '2026-01-01'
    assert res_q2.json()['comparison']['previous_date_end'] == '2026-03-31'
    assert res_q2.json()['comparison']['previous_total_cents'] == 31500


@pytest.mark.django_db
def test_reports_export_csv_bom_columns_and_formula_injection_protection(
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Banco Principal')
    cat_root = _create_category(json_request, headers, 'Alimentação CSV')
    cat_sub = _create_category(
        json_request,
        headers,
        'Restaurante CSV',
        parent_id=cat_root['id'],
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Receita CSV',
        cat_type='income',
    )
    tag = _create_tag(json_request, headers, 'Trabalho')

    # Expense with formula injection payload in description and notes
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': '=SUM(A1:A10)',
            'amount_cents': 12345,
            'date_transaction': '2026-03-10',
            'date_due': '2026-03-12',
            'date_effective': '2026-03-12',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat_sub['id'],
            'tag_ids': [tag['id']],
            'notes': '+cmd|calc',
        },
    )
    # Income with '@' prefix in description
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': '@SUM(1,2)',
            'amount_cents': 50000,
            'date_transaction': '2026-03-15',
            'date_due': '2026-03-15',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat_inc['id'],
            'notes': '-2+3',
        },
    )

    # Act
    res = json_request(
        'post',
        '/api/v1/reports/export',
        payload={
            'report_type': 'all',
            'date_start': '2026-03-01',
            'date_end': '2026-03-31',
            'sort_by': 'due_asc',
        },
        headers=headers,
    )

    # Assert: headers and BOM UTF-8
    assert res.status_code == 200
    assert res['Content-Type'] == 'text/csv; charset=utf-8'
    assert (
        res['Content-Disposition']
        == 'attachment; filename="relatorio_2026-03-01_2026-03-31.csv"'
    )
    raw_bytes = res.content
    assert raw_bytes.startswith(b'\xef\xbb\xbf')

    decoded = raw_bytes.decode('utf-8-sig')
    rows = list(csv.reader(io.StringIO(decoded), delimiter=';'))
    assert len(rows) == 3

    assert rows[0] == [
        'Data Lançamento',
        'Data Vencimento',
        'Data Efetivação',
        'Tipo',
        'Descrição',
        'Categoria',
        'Subcategoria',
        'Conta/Cartão',
        'Tags',
        'Situação',
        'Valor (R$)',
        'Notas',
    ]

    # Row 1: Expense with formula injection neutralized & numeric Value signed
    assert rows[1] == [
        '10/03/2026',
        '12/03/2026',
        '12/03/2026',
        'Despesa',
        "'=SUM(A1:A10)",
        'Alimentação CSV',
        'Restaurante CSV',
        'Banco Principal',
        'Trabalho',
        'Efetivado',
        '-123,45',
        "'+cmd|calc",
    ]

    # Row 2: Income pending with formula injection neutralized
    assert rows[2] == [
        '15/03/2026',
        '15/03/2026',
        '',
        'Receita',
        "'@SUM(1,2)",
        'Receita CSV',
        '',
        'Banco Principal',
        '',
        'Pendente',
        '500,00',
        "'-2+3",
    ]
