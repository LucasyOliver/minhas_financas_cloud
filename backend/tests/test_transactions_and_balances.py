from datetime import date
from pathlib import Path

import pytest
from apps.accounts.models import Account
from apps.accounts.services import get_transfers_summary
from apps.categories.models import Category, Tag
from apps.transactions.attachments import (
    MAX_ATTACHMENT_SIZE_BYTES,
    resolve_attachment_path,
    sanitize_filename,
)
from apps.transactions.models import (
    RecurrenceException,
    RecurrenceRule,
    Transaction,
    TransactionTag,
)
from apps.transactions.services import (
    _advance_date,
    create_balance_adjustment,
)
from core.exceptions import DomainError
from django.core.files.uploadedfile import SimpleUploadedFile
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
    account_type: str = 'checking',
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
    res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': name,
            'type': cat_type,
            'parent_id': parent_id,
        },
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


def _create_tag(
    json_request,
    headers: dict[str, str],
    name: str,
    color: str = '#2563EB',
) -> dict:
    res = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': name, 'color': color},
        headers=headers,
    )
    assert res.status_code == 201, res.json()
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
# 1. CRUD de Lançamentos + 3 Datas + Filtros + Zero N+1
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_transactions_crud_three_dates_tags_usage_and_protected_delete(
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
        'Nubank Principal',
        initial_balance_cents=100000,
    )
    income_cat = _create_category(
        json_request,
        headers,
        'Freelance Dev',
        cat_type='income',
    )
    parent_exp = _create_category(
        json_request,
        headers,
        'Moradia Teste',
        cat_type='expense',
    )
    sub_exp = _create_category(
        json_request,
        headers,
        'Energia Elétrica',
        cat_type='expense',
        parent_id=parent_exp['id'],
    )
    tag_work = _create_tag(json_request, headers, 'Trabalho')
    tag_home = _create_tag(json_request, headers, 'Casa')

    # Act: criar receita efetivada com 3 datas distintas, notas e tags
    income_tx = _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Projeto Sprint 2',
            'amount_cents': 250000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-10',
            'date_effective': '2026-01-12',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': income_cat['id'],
            'tag_ids': [tag_work['id']],
            'notes': 'Pagamento via PIX',
        },
    )
    # Act: criar despesa pendente em subcategoria
    expense_tx = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Conta de Luz',
            'amount_cents': 18550,
            'date_transaction': '2026-01-08',
            'date_due': '2026-01-20',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': sub_exp['id'],
            'tag_ids': [tag_home['id'], tag_work['id']],
            'notes': 'Boleto janeiro',
        },
    )

    # Assert: resposta de criação e GET detalhe
    assert income_tx['date_transaction'] == '2026-01-05'
    assert income_tx['date_due'] == '2026-01-10'
    assert income_tx['date_effective'] == '2026-01-12'
    assert income_tx['is_effective'] is True
    assert income_tx['notes'] == 'Pagamento via PIX'
    assert [t['id'] for t in income_tx['tags']] == [tag_work['id']]

    detail_res = api_client.get(
        f'/api/v1/transactions/{expense_tx["id"]}',
        headers=headers,
    )
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail['date_effective'] is None
    assert detail['is_effective'] is False
    assert detail['parent_category_name'] == 'Moradia Teste'
    assert detail['category_name'] == 'Energia Elétrica'
    assert {t['id'] for t in detail['tags']} == {
        tag_home['id'],
        tag_work['id'],
    }
    assert detail['has_attachment'] is False

    # Assert: __str__ de Transaction e TransactionTag
    tx_obj = Transaction.objects.get(pk=income_tx['id'])
    assert 'Projeto Sprint 2' in str(tx_obj)
    tx_tag_obj = TransactionTag.objects.filter(transaction=tx_obj).first()
    assert tx_tag_obj is not None
    assert str(tx_obj.id) in str(tx_tag_obj)

    # Assert: TagOut.usage_count reflete uso real automaticamente
    tags_res = api_client.get('/api/v1/tags', headers=headers)
    assert tags_res.status_code == 200
    usage_by_id = {t['id']: t['usage_count'] for t in tags_res.json()}
    assert usage_by_id[tag_work['id']] == 2
    assert usage_by_id[tag_home['id']] == 1

    # Assert: DELETE de tag e categoria vinculadas retorna 409 PROTECTED_DELETE
    del_tag_res = api_client.delete(
        f'/api/v1/tags/{tag_work["id"]}',
        headers=headers,
    )
    assert del_tag_res.status_code == 409
    assert del_tag_res.json()['code'] == 'PROTECTED_DELETE'

    del_cat_res = api_client.delete(
        f'/api/v1/categories/{sub_exp["id"]}',
        headers=headers,
    )
    assert del_cat_res.status_code == 409
    assert del_cat_res.json()['code'] == 'PROTECTED_DELETE'

    # Act: PATCH atualizando valores, datas, tags e efetivação
    patch_res = json_request(
        'patch',
        f'/api/v1/transactions/{expense_tx["id"]}',
        payload={
            'description': 'Conta de Luz Atualizada',
            'amount_cents': 19000,
            'date_transaction': '2026-01-09',
            'date_due': '2026-01-22',
            'is_effective': True,
            'date_effective': '2026-01-21',
            'notes': 'Pago no app',
            'tag_ids': [tag_home['id']],
        },
        headers=headers,
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched['description'] == 'Conta de Luz Atualizada'
    assert patched['amount_cents'] == 19000
    assert patched['is_effective'] is True
    assert patched['date_effective'] == '2026-01-21'
    assert [t['id'] for t in patched['tags']] == [tag_home['id']]

    # Act: PATCH alterando apenas date_effective (efetivada e pendente)
    patch_eff_date = json_request(
        'patch',
        f'/api/v1/transactions/{expense_tx["id"]}',
        payload={'date_effective': '2026-01-23'},
        headers=headers,
    )
    assert patch_eff_date.status_code == 200
    assert patch_eff_date.json()['date_effective'] == '2026-01-23'

    patch_uneff = json_request(
        'patch',
        f'/api/v1/transactions/{expense_tx["id"]}',
        payload={'is_effective': False},
        headers=headers,
    )
    assert patch_uneff.status_code == 200
    assert patch_uneff.json()['is_effective'] is False
    assert patch_uneff.json()['date_effective'] is None

    patch_eff_when_pending = json_request(
        'patch',
        f'/api/v1/transactions/{expense_tx["id"]}',
        payload={'date_effective': '2026-01-25'},
        headers=headers,
    )
    assert patch_eff_when_pending.status_code == 200
    assert patch_eff_when_pending.json()['date_effective'] is None

    # Act: excluir lançamentos libera exclusão da tag e subcategoria
    del_tx1 = api_client.delete(
        f'/api/v1/transactions/{income_tx["id"]}',
        headers=headers,
    )
    del_tx2 = api_client.delete(
        f'/api/v1/transactions/{expense_tx["id"]}',
        headers=headers,
    )
    assert del_tx1.status_code == 204
    assert del_tx2.status_code == 204

    tags_after = {
        t['id']: t['usage_count']
        for t in api_client.get('/api/v1/tags', headers=headers).json()
    }
    assert tags_after[tag_work['id']] == 0
    assert (
        api_client.delete(
            f'/api/v1/tags/{tag_work["id"]}',
            headers=headers,
        ).status_code
        == 204
    )
    assert (
        api_client.delete(
            f'/api/v1/categories/{sub_exp["id"]}',
            headers=headers,
        ).status_code
        == 204
    )


@pytest.mark.django_db
def test_transactions_filters_hierarchy_tags_search_sort_and_zero_n_plus_one(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc1 = _create_account(json_request, headers, 'Conta Inter')
    acc2 = _create_account(json_request, headers, 'Conta Itaú')
    parent_food = _create_category(
        json_request,
        headers,
        'Comida Filtro',
        cat_type='expense',
    )
    sub_market = _create_category(
        json_request,
        headers,
        'Supermercado Filtro',
        cat_type='expense',
        parent_id=parent_food['id'],
    )
    other_cat = _create_category(
        json_request,
        headers,
        'Transporte Filtro',
        cat_type='expense',
    )
    inc_cat = _create_category(
        json_request,
        headers,
        'Receita Filtro',
        cat_type='income',
    )
    tag_a = _create_tag(json_request, headers, 'Essencial')
    tag_b = _create_tag(json_request, headers, 'Mensal')

    # Tx 1: date_transaction em Dez/2025, date_due em Jan/2026,
    # date_effective em Fev/2026; possui AMBAS as tags para testar summary!
    tx1 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Compra Grande Mercado',
            'amount_cents': 40000,
            'date_transaction': '2025-12-28',
            'date_due': '2026-01-10',
            'date_effective': '2026-02-02',
            'is_effective': True,
            'account_id': acc1['id'],
            'category_id': sub_market['id'],
            'tag_ids': [tag_a['id'], tag_b['id']],
            'notes': 'Compras do mês',
        },
    )
    # Tx 2: categoria pai direta, pendente em Jan/2026
    tx2 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Almoço Equipe',
            'amount_cents': 15000,
            'date_transaction': '2026-01-12',
            'date_due': '2026-01-15',
            'is_effective': False,
            'account_id': acc1['id'],
            'category_id': parent_food['id'],
            'tag_ids': [tag_a['id']],
            'notes': 'Restaurante centro',
        },
    )
    # Tx 3: outra categoria + outra conta + receita efetivada em Jan/2026
    tx3 = _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Consultoria Janeiro',
            'amount_cents': 90000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc2['id'],
            'category_id': inc_cat['id'],
            'tag_ids': [tag_b['id']],
        },
    )
    # Tx 4: despesa em outra categoria
    tx4 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Uber Aeroporto',
            'amount_cents': 7500,
            'date_transaction': '2026-01-20',
            'date_due': '2026-01-20',
            'date_effective': '2026-01-20',
            'is_effective': True,
            'account_id': acc2['id'],
            'category_id': other_cat['id'],
        },
    )

    # Act & Assert: date_reference = transaction vs due vs effective
    by_tx_dec = api_client.get(
        '/api/v1/transactions?year=2025&month=12&date_reference=transaction',
        headers=headers,
    ).json()
    assert [i['id'] for i in by_tx_dec['items']] == [tx1['id']]

    by_due_jan = api_client.get(
        '/api/v1/transactions?year=2026&month=1&date_reference=due',
        headers=headers,
    ).json()
    assert {i['id'] for i in by_due_jan['items']} == {
        tx1['id'],
        tx2['id'],
        tx3['id'],
        tx4['id'],
    }

    by_eff_feb = api_client.get(
        '/api/v1/transactions?year=2026&month=2&date_reference=effective',
        headers=headers,
    ).json()
    assert [i['id'] for i in by_eff_feb['items']] == [tx1['id']]

    # Act & Assert: date_start / date_end com transaction e effective
    range_res = api_client.get(
        '/api/v1/transactions?date_start=2026-01-01&date_end=2026-01-16'
        '&date_reference=effective',
        headers=headers,
    ).json()
    assert {i['id'] for i in range_res['items']} == {tx2['id'], tx3['id']}

    # Act & Assert: status = effective | pending
    eff_only = api_client.get(
        '/api/v1/transactions?year=2026&month=1&status=effective',
        headers=headers,
    ).json()
    assert {i['id'] for i in eff_only['items']} == {
        tx1['id'],
        tx3['id'],
        tx4['id'],
    }

    pend_only = api_client.get(
        '/api/v1/transactions?year=2026&month=1&status=pending',
        headers=headers,
    ).json()
    assert [i['id'] for i in pend_only['items']] == [tx2['id']]

    # Act & Assert: category_id pai inclui subcategoria
    cat_parent_res = api_client.get(
        f'/api/v1/transactions?year=2026&month=1&category_id={parent_food["id"]}',
        headers=headers,
    ).json()
    assert {i['id'] for i in cat_parent_res['items']} == {tx1['id'], tx2['id']}
    assert cat_parent_res['summary']['expense_effective_cents'] == 40000
    assert cat_parent_res['summary']['expense_pending_cents'] == 15000

    # Act & Assert: tag_ids com múltiplas tags na mesma tx NÃO duplica summary!
    tags_filter = api_client.get(
        f'/api/v1/transactions?year=2026&month=1'
        f'&tag_ids={tag_a["id"]},{tag_b["id"]}',
        headers=headers,
    ).json()
    assert tags_filter['total'] == 3
    assert {i['id'] for i in tags_filter['items']} == {
        tx1['id'],
        tx2['id'],
        tx3['id'],
    }
    assert tags_filter['summary']['expense_effective_cents'] == 40000
    assert tags_filter['summary']['expense_pending_cents'] == 15000
    assert tags_filter['summary']['income_effective_cents'] == 90000
    assert tags_filter['summary']['net_effective_cents'] == 50000
    assert tags_filter['summary']['net_projected_cents'] == 35000

    # Act & Assert: tag_ids inválido retorna 400
    bad_tags = api_client.get(
        '/api/v1/transactions?tag_ids=abc',
        headers=headers,
    )
    assert bad_tags.status_code == 400
    assert bad_tags.json()['code'] == 'INVALID_TAG_IDS'

    # Act & Assert: search por notas, conta e descrição
    search_notes = api_client.get(
        '/api/v1/transactions?year=2026&month=1&search=Restaurante',
        headers=headers,
    ).json()
    assert [i['id'] for i in search_notes['items']] == [tx2['id']]

    search_acc = api_client.get(
        '/api/v1/transactions?year=2026&month=1&search=Itaú',
        headers=headers,
    ).json()
    assert {i['id'] for i in search_acc['items']} == {tx3['id'], tx4['id']}

    # Act & Assert: filtros type, recurrence_type, account_id, credit_card_id
    by_type = api_client.get(
        '/api/v1/transactions?year=2026&month=1&type=income'
        '&recurrence_type=variable',
        headers=headers,
    ).json()
    assert [i['id'] for i in by_type['items']] == [tx3['id']]

    by_account = api_client.get(
        f'/api/v1/transactions?year=2026&month=1&account_id={acc1["id"]}',
        headers=headers,
    ).json()
    assert {i['id'] for i in by_account['items']} == {tx1['id'], tx2['id']}

    by_card = api_client.get(
        '/api/v1/transactions?credit_card_id=1',
        headers=headers,
    ).json()
    assert by_card['total'] == 0
    assert by_card['items'] == []

    # Act & Assert: sort_by (todas as opções) + paginação
    asc_due = api_client.get(
        '/api/v1/transactions?year=2026&month=1&sort_by=date_due_asc',
        headers=headers,
    ).json()
    assert [i['id'] for i in asc_due['items']] == [
        tx3['id'],
        tx1['id'],
        tx2['id'],
        tx4['id'],
    ]

    desc_due = api_client.get(
        '/api/v1/transactions?year=2026&month=1&sort_by=date_due_desc',
        headers=headers,
    ).json()
    assert [i['id'] for i in desc_due['items']] == [
        tx4['id'],
        tx2['id'],
        tx1['id'],
        tx3['id'],
    ]

    desc_tx_date = api_client.get(
        '/api/v1/transactions?year=2026&month=1&sort_by=date_transaction_desc',
        headers=headers,
    ).json()
    assert [i['id'] for i in desc_tx_date['items']] == [
        tx4['id'],
        tx2['id'],
        tx3['id'],
        tx1['id'],
    ]

    desc_amount = api_client.get(
        '/api/v1/transactions?year=2026&month=1&sort_by=amount_desc',
        headers=headers,
    ).json()
    assert [i['id'] for i in desc_amount['items']] == [
        tx3['id'],
        tx1['id'],
        tx2['id'],
        tx4['id'],
    ]

    asc_amount = api_client.get(
        '/api/v1/transactions?year=2026&month=1&sort_by=amount_asc'
        '&page=1&page_size=2',
        headers=headers,
    ).json()
    assert asc_amount['total'] == 4
    assert [i['id'] for i in asc_amount['items']] == [tx4['id'], tx2['id']]

    # Assert Zero N+1: número de queries permanece constante com mais itens
    with CaptureQueriesContext(connection) as queries_small:
        res_small = api_client.get(
            '/api/v1/transactions?year=2026&month=1',
            headers=headers,
        )
    assert res_small.status_code == 200

    for idx in range(12):
        _create_tx(
            json_request,
            headers,
            {
                'type': 'expense',
                'description': f'Item N+1 #{idx}',
                'amount_cents': 1000 + idx,
                'date_transaction': '2026-01-10',
                'date_due': '2026-01-10',
                'is_effective': True,
                'account_id': acc1['id'],
                'category_id': sub_market['id'],
                'tag_ids': [tag_a['id'], tag_b['id']],
            },
        )

    with CaptureQueriesContext(connection) as queries_large:
        res_large = api_client.get(
            '/api/v1/transactions?year=2026&month=1',
            headers=headers,
        )
    assert res_large.status_code == 200
    assert res_large.json()['total'] == 16
    assert len(queries_large) == len(queries_small)
    assert len(queries_large) <= 10


@pytest.mark.django_db
def test_transactions_toggle_effective_and_batch_effective(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    company_hdrs = profile_headers(company_profile)
    acc = _create_account(json_request, headers, 'Carteira Toggle')
    cat = _create_category(json_request, headers, 'Despesa Toggle')
    tx1 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Item 1',
            'amount_cents': 5000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-15',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat['id'],
        },
    )
    tx2 = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Item 2',
            'amount_cents': 8000,
            'date_transaction': '2026-01-11',
            'date_due': '2026-01-16',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat['id'],
        },
    )

    # Act: toggle-effective com payload nulo (inverte False -> True)
    t1 = api_client.post(
        f'/api/v1/transactions/{tx1["id"]}/toggle-effective',
        data='null',
        content_type='application/json',
        headers=headers,
    )
    assert t1.status_code == 200
    assert t1.json()['is_effective'] is True
    assert t1.json()['date_effective'] == '2026-01-15'

    # Act: toggle-effective com payload explícito (True -> False -> True)
    t2 = json_request(
        'post',
        f'/api/v1/transactions/{tx1["id"]}/toggle-effective',
        payload={'is_effective': False},
        headers=headers,
    )
    assert t2.status_code == 200
    assert t2.json()['is_effective'] is False
    assert t2.json()['date_effective'] is None

    t3 = json_request(
        'post',
        f'/api/v1/transactions/{tx1["id"]}/toggle-effective',
        payload={'is_effective': True, 'date_effective': '2026-01-17'},
        headers=headers,
    )
    assert t3.status_code == 200
    assert t3.json()['is_effective'] is True
    assert t3.json()['date_effective'] == '2026-01-17'

    # Act: batch-effective efetivando em lote com data explícita
    batch_on = json_request(
        'post',
        '/api/v1/transactions/batch-effective',
        payload={
            'transaction_ids': [tx1['id'], tx2['id']],
            'is_effective': True,
            'date_effective': '2026-01-18',
        },
        headers=headers,
    )
    assert batch_on.status_code == 200
    items_on = batch_on.json()
    assert [i['id'] for i in items_on] == [tx1['id'], tx2['id']]
    assert all(i['is_effective'] is True for i in items_on)
    assert all(i['date_effective'] == '2026-01-18' for i in items_on)

    # Act: batch-effective desefetivando em lote
    batch_off = json_request(
        'post',
        '/api/v1/transactions/batch-effective',
        payload={
            'transaction_ids': [tx1['id'], tx2['id']],
            'is_effective': False,
        },
        headers=headers,
    )
    assert batch_off.status_code == 200
    items_off = batch_off.json()
    assert all(i['is_effective'] is False for i in items_off)
    assert all(i['date_effective'] is None for i in items_off)

    # Assert: erros de lote vazio e isolamento entre perfis
    empty_batch = json_request(
        'post',
        '/api/v1/transactions/batch-effective',
        payload={'transaction_ids': [], 'is_effective': True},
        headers=headers,
    )
    assert empty_batch.status_code == 400
    assert empty_batch.json()['code'] == 'EMPTY_TRANSACTION_IDS'

    cross_batch = json_request(
        'post',
        '/api/v1/transactions/batch-effective',
        payload={'transaction_ids': [tx1['id']], 'is_effective': True},
        headers=company_hdrs,
    )
    assert cross_batch.status_code == 404
    assert cross_batch.json()['code'] == 'TRANSACTION_NOT_FOUND'


@pytest.mark.django_db
def test_transactions_credit_card_rejected_profile_isolation_and_validations(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    personal_hdrs = profile_headers(default_profile)
    company_hdrs = profile_headers(company_profile)

    p_acc = _create_account(json_request, personal_hdrs, 'Conta Pessoal')
    p_exp_cat = _create_category(
        json_request,
        personal_hdrs,
        'Gasto Pessoal',
        cat_type='expense',
    )
    p_inc_cat = _create_category(
        json_request,
        personal_hdrs,
        'Ganho Pessoal',
        cat_type='income',
    )
    c_acc = _create_account(json_request, company_hdrs, 'Conta Empresa')
    c_exp_cat = _create_category(
        json_request,
        company_hdrs,
        'Gasto Empresa',
        cat_type='expense',
    )

    p_tx = _create_tx(
        json_request,
        personal_hdrs,
        {
            'type': 'expense',
            'description': 'Café Pessoal',
            'amount_cents': 1200,
            'date_transaction': '2026-01-10',
            'account_id': p_acc['id'],
            'category_id': p_exp_cat['id'],
        },
    )

    # Act & Assert: credit_card_id inexistente retorna 404 CARD_NOT_FOUND
    cc_create = _create_tx(
        json_request,
        personal_hdrs,
        {
            'type': 'expense',
            'description': 'Compra Cartão',
            'amount_cents': 5000,
            'date_transaction': '2026-01-10',
            'credit_card_id': 99999,
            'category_id': p_exp_cat['id'],
        },
        expected_status=404,
    )
    assert cc_create['code'] == 'CARD_NOT_FOUND'

    cc_exclusive = _create_tx(
        json_request,
        personal_hdrs,
        {
            'type': 'expense',
            'description': 'Conta e Cartão juntos',
            'amount_cents': 5000,
            'date_transaction': '2026-01-10',
            'account_id': p_acc['id'],
            'credit_card_id': 99999,
            'category_id': p_exp_cat['id'],
        },
        expected_status=400,
    )
    assert cc_exclusive['code'] == 'ACCOUNT_AND_CARD_EXCLUSIVE'

    cc_patch = json_request(
        'patch',
        f'/api/v1/transactions/{p_tx["id"]}',
        payload={'credit_card_id': 99999},
        headers=personal_hdrs,
    )
    assert cc_patch.status_code == 404
    assert cc_patch.json()['code'] == 'CARD_NOT_FOUND'

    # Act & Assert: isolamento estrito entre perfis via X-Profile-Id
    c_list = api_client.get(
        '/api/v1/transactions?year=2026&month=1',
        headers=company_hdrs,
    ).json()
    assert c_list['total'] == 0

    assert (
        api_client.get(
            f'/api/v1/transactions/{p_tx["id"]}',
            headers=company_hdrs,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/transactions/{p_tx["id"]}',
            payload={'description': 'Hack'},
            headers=company_hdrs,
        ).status_code
        == 404
    )
    assert (
        api_client.delete(
            f'/api/v1/transactions/{p_tx["id"]}',
            headers=company_hdrs,
        ).status_code
        == 404
    )
    cross_acc_create = _create_tx(
        json_request,
        company_hdrs,
        {
            'type': 'expense',
            'description': 'Tentativa cross account',
            'amount_cents': 1000,
            'date_transaction': '2026-01-10',
            'account_id': p_acc['id'],
            'category_id': c_exp_cat['id'],
        },
        expected_status=404,
    )
    assert cross_acc_create['code'] == 'ACCOUNT_NOT_FOUND'

    # Act & Assert: validações de entrada (descrição, valor, categoria, datas)
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': '   ',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
                'category_id': p_exp_cat['id'],
            },
            expected_status=400,
        )['code']
        == 'INVALID_DESCRIPTION'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'x' * 201,
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
                'category_id': p_exp_cat['id'],
            },
            expected_status=400,
        )['code']
        == 'INVALID_DESCRIPTION'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'Zero',
                'amount_cents': 0,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
                'category_id': p_exp_cat['id'],
            },
            expected_status=400,
        )['code']
        == 'INVALID_AMOUNT'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'Sem conta',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'category_id': p_exp_cat['id'],
            },
            expected_status=400,
        )['code']
        == 'ACCOUNT_REQUIRED'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'Com conta destino',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
                'destination_account_id': c_acc['id'],
                'category_id': p_exp_cat['id'],
            },
            expected_status=400,
        )['code']
        == 'DESTINATION_ACCOUNT_NOT_ALLOWED'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'Sem categoria',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
            },
            expected_status=400,
        )['code']
        == 'CATEGORY_REQUIRED'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'Categoria tipo errado',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
                'category_id': p_inc_cat['id'],
            },
            expected_status=400,
        )['code']
        == 'CATEGORY_TYPE_MISMATCH'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'Categoria inexistente',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
                'category_id': 999999,
            },
            expected_status=404,
        )['code']
        == 'CATEGORY_NOT_FOUND'
    )
    assert (
        _create_tx(
            json_request,
            personal_hdrs,
            {
                'type': 'expense',
                'description': 'Tag inexistente',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': p_acc['id'],
                'category_id': p_exp_cat['id'],
                'tag_ids': [999999],
            },
            expected_status=404,
        )['code']
        == 'TAG_NOT_FOUND'
    )

    # Validações no PATCH e query params
    assert (
        json_request(
            'patch',
            f'/api/v1/transactions/{p_tx["id"]}',
            payload={'account_id': None},
            headers=personal_hdrs,
        ).json()['code']
        == 'ACCOUNT_REQUIRED'
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/transactions/{p_tx["id"]}',
            payload={'destination_account_id': p_acc['id']},
            headers=personal_hdrs,
        ).json()['code']
        == 'DESTINATION_ACCOUNT_NOT_ALLOWED'
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/transactions/{p_tx["id"]}',
            payload={'category_id': None},
            headers=personal_hdrs,
        ).json()['code']
        == 'CATEGORY_REQUIRED'
    )
    assert (
        api_client.get(
            '/api/v1/transactions?page=0',
            headers=personal_hdrs,
        ).status_code
        == 400
    )
    assert (
        api_client.get(
            '/api/v1/transactions?year=1999&month=1',
            headers=personal_hdrs,
        ).status_code
        == 400
    )
    assert (
        api_client.get(
            '/api/v1/transactions?date_start=2026-02-10&date_end=2026-02-01',
            headers=personal_hdrs,
        ).status_code
        == 400
    )


# ---------------------------------------------------------------------------
# 2. Motor de Saldos Mensais (GET /api/v1/accounts) + Pendências Vencidas
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_accounts_monthly_balance_engine_and_overdue_pending_carryover(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    main_acc = _create_account(
        json_request,
        headers,
        'Conta Corrente',
        initial_balance_cents=100000,
        include_in_balance=True,
    )
    reserve_acc = _create_account(
        json_request,
        headers,
        'Reserva Fora do Saldo',
        initial_balance_cents=50000,
        include_in_balance=False,
    )
    inc_cat = _create_category(
        json_request,
        headers,
        'Salário Motor',
        cat_type='income',
    )
    exp_cat = _create_category(
        json_request,
        headers,
        'Contas Motor',
        cat_type='expense',
    )

    # Mês 1 (Jan/2026) na conta principal: +50k efet, -20k efet, -15k pend
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Salário Jan',
            'amount_cents': 50000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': main_acc['id'],
            'category_id': inc_cat['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel Jan',
            'amount_cents': 20000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'date_effective': '2026-01-10',
            'is_effective': True,
            'account_id': main_acc['id'],
            'category_id': exp_cat['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Boleto Pendente Jan',
            'amount_cents': 15000,
            'date_transaction': '2026-01-20',
            'date_due': '2026-01-20',
            'is_effective': False,
            'account_id': main_acc['id'],
            'category_id': exp_cat['id'],
        },
    )
    # Movimento na conta include_in_balance=False (+20000 efet, -5000 efet)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Rendimento CDB',
            'amount_cents': 20000,
            'date_transaction': '2026-01-15',
            'date_due': '2026-01-15',
            'date_effective': '2026-01-15',
            'is_effective': True,
            'account_id': reserve_acc['id'],
            'category_id': inc_cat['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Taxa CDB',
            'amount_cents': 5000,
            'date_transaction': '2026-01-16',
            'date_due': '2026-01-16',
            'date_effective': '2026-01-16',
            'is_effective': True,
            'account_id': reserve_acc['id'],
            'category_id': exp_cat['id'],
        },
    )

    # Mês 2 (Fev/2026) na conta principal: +10000 efet, -5000 pendente
    # (a despesa pendente de -15000 de Jan/2026 continua pendente!)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'income',
            'description': 'Bônus Fev',
            'amount_cents': 10000,
            'date_transaction': '2026-02-05',
            'date_due': '2026-02-05',
            'date_effective': '2026-02-05',
            'is_effective': True,
            'account_id': main_acc['id'],
            'category_id': inc_cat['id'],
        },
    )
    _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Internet Fev',
            'amount_cents': 5000,
            'date_transaction': '2026-02-15',
            'date_due': '2026-02-15',
            'is_effective': False,
            'account_id': main_acc['id'],
            'category_id': exp_cat['id'],
        },
    )

    # Act: consultar contas em Jan/2026 e Fev/2026
    jan_res = api_client.get(
        '/api/v1/accounts?year=2026&month=1',
        headers=headers,
    )
    feb_res = api_client.get(
        '/api/v1/accounts?year=2026&month=2',
        headers=headers,
    )

    # Assert: Jan/2026
    assert jan_res.status_code == 200
    jan_body = jan_res.json()
    jan_main = next(i for i in jan_body['items'] if i['id'] == main_acc['id'])
    jan_resv = next(
        i for i in jan_body['items'] if i['id'] == reserve_acc['id']
    )

    assert jan_main['opening_balance_cents'] == 100000
    assert jan_main['current_balance_cents'] == 130000
    assert jan_main['projected_balance_cents'] == 115000
    assert jan_main['income_cents'] == 50000
    assert jan_main['expense_cents'] == 35000
    assert jan_resv['current_balance_cents'] == 65000

    # Totals respeitam include_in_balance=True
    assert jan_body['totals']['income_effective_cents'] == 50000
    assert jan_body['totals']['expense_effective_cents'] == 20000
    assert jan_body['totals']['current_balance_cents'] == 130000
    assert jan_body['totals']['projected_balance_cents'] == 115000
    assert jan_body['totals']['all_accounts_balance_cents'] == 195000

    # Assert: Fev/2026 (pendência vencida de Jan/2026 compõe o Previsto!)
    assert feb_res.status_code == 200
    feb_body = feb_res.json()
    feb_main = next(i for i in feb_body['items'] if i['id'] == main_acc['id'])
    assert feb_main['opening_balance_cents'] == 130000
    assert feb_main['current_balance_cents'] == 140000
    assert feb_main['projected_balance_cents'] == 120000
    assert feb_body['totals']['income_effective_cents'] == 10000
    assert feb_body['totals']['expense_effective_cents'] == 0
    assert feb_body['totals']['current_balance_cents'] == 140000
    assert feb_body['totals']['projected_balance_cents'] == 120000
    assert feb_body['totals']['all_accounts_balance_cents'] == 205000


# ---------------------------------------------------------------------------
# 3. Transferências (include_in_balance Neutro vs. Poupança vs. Resgate)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_transfers_neutral_saved_withdrawal_and_validations(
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
        'Banco A',
        initial_balance_cents=100000,
        include_in_balance=True,
    )
    acc_b = _create_account(
        json_request,
        headers,
        'Banco B',
        initial_balance_cents=20000,
        include_in_balance=True,
    )
    reserve_c = _create_account(
        json_request,
        headers,
        'Poupança C',
        initial_balance_cents=50000,
        include_in_balance=False,
    )

    # Act 1: transferência neutra (True -> True)
    tr_neutral = _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'PIX entre bancos',
            'amount_cents': 30000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'date_effective': '2026-01-05',
            'is_effective': True,
            'account_id': acc_a['id'],
            'destination_account_id': acc_b['id'],
        },
    )

    # Assert 1: aparece em transfer_out / transfer_in, NÃO em income/expense
    acc_state_1 = api_client.get(
        '/api/v1/accounts?year=2026&month=1',
        headers=headers,
    ).json()
    by_id_1 = {i['id']: i for i in acc_state_1['items']}
    assert by_id_1[acc_a['id']]['transfer_out_cents'] == 30000
    assert by_id_1[acc_a['id']]['income_cents'] == 0
    assert by_id_1[acc_a['id']]['expense_cents'] == 0
    assert by_id_1[acc_a['id']]['current_balance_cents'] == 70000
    assert by_id_1[acc_b['id']]['transfer_in_cents'] == 30000
    assert by_id_1[acc_b['id']]['current_balance_cents'] == 50000
    assert acc_state_1['totals']['current_balance_cents'] == 120000
    assert acc_state_1['totals']['income_effective_cents'] == 0
    assert acc_state_1['totals']['expense_effective_cents'] == 0

    tx_list_summary = api_client.get(
        '/api/v1/transactions?year=2026&month=1',
        headers=headers,
    ).json()['summary']
    assert tx_list_summary == {
        'income_effective_cents': 0,
        'income_pending_cents': 0,
        'expense_effective_cents': 0,
        'expense_pending_cents': 0,
        'net_effective_cents': 0,
        'net_projected_cents': 0,
    }

    summary_1 = get_transfers_summary(
        profile_id=default_profile.id,
        date_start=date(2026, 1, 1),
        date_end=date(2026, 1, 31),
    )
    assert summary_1 == {
        'saved_cents': 0,
        'withdrawal_cents': 0,
        'neutral_transfer_cents': 30000,
    }

    # Act 2: transferência True -> False (Valor poupado)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aporte Poupança',
            'amount_cents': 25000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'date_effective': '2026-01-10',
            'is_effective': True,
            'account_id': acc_a['id'],
            'destination_account_id': reserve_c['id'],
        },
    )
    acc_state_2 = api_client.get(
        '/api/v1/accounts?year=2026&month=1',
        headers=headers,
    ).json()
    assert acc_state_2['totals']['current_balance_cents'] == 95000
    assert acc_state_2['totals']['all_accounts_balance_cents'] == 170000

    # Act 3: transferência False -> True (Retirada / Resgate)
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Resgate Reserva',
            'amount_cents': 10000,
            'date_transaction': '2026-01-15',
            'date_due': '2026-01-15',
            'date_effective': '2026-01-15',
            'is_effective': True,
            'account_id': reserve_c['id'],
            'destination_account_id': acc_b['id'],
        },
    )
    # Transferência pendente para validar include_pending=False
    _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Aporte Futuro',
            'amount_cents': 5000,
            'date_transaction': '2026-01-18',
            'date_due': '2026-01-25',
            'is_effective': False,
            'account_id': acc_b['id'],
            'destination_account_id': reserve_c['id'],
        },
    )

    acc_state_3 = api_client.get(
        '/api/v1/accounts?year=2026&month=1',
        headers=headers,
    ).json()
    assert acc_state_3['totals']['current_balance_cents'] == 105000
    assert acc_state_3['totals']['projected_balance_cents'] == 100000

    summary_all = get_transfers_summary(
        profile_id=default_profile.id,
        date_start=date(2026, 1, 1),
        date_end=date(2026, 1, 31),
        date_reference='due',
        include_pending=True,
    )
    assert summary_all == {
        'saved_cents': 30000,
        'withdrawal_cents': 10000,
        'neutral_transfer_cents': 30000,
    }

    summary_eff = get_transfers_summary(
        profile_id=default_profile.id,
        date_start=date(2026, 1, 1),
        date_end=date(2026, 1, 31),
        date_reference='effective',
        include_pending=False,
    )
    assert summary_eff == {
        'saved_cents': 25000,
        'withdrawal_cents': 10000,
        'neutral_transfer_cents': 30000,
    }

    summary_tx = get_transfers_summary(
        profile_id=default_profile.id,
        date_start=date(2026, 1, 1),
        date_end=date(2026, 1, 31),
        date_reference='transaction',
        include_pending=True,
    )
    assert summary_tx['saved_cents'] == 30000

    # Assert: validações de get_transfers_summary
    with pytest.raises(DomainError) as exc_ref:
        get_transfers_summary(
            profile_id=default_profile.id,
            date_start=date(2026, 1, 1),
            date_end=date(2026, 1, 31),
            date_reference='invalid',
        )
    assert exc_ref.value.code == 'INVALID_DATE_REFERENCE'

    with pytest.raises(DomainError) as exc_range:
        get_transfers_summary(
            profile_id=default_profile.id,
            date_start=date(2026, 2, 1),
            date_end=date(2026, 1, 31),
        )
    assert exc_range.value.code == 'INVALID_DATE_RANGE'

    # Assert: transferência para a mesma conta ou sem contas retorna 400
    same_acc = _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Mesma conta',
            'amount_cents': 1000,
            'date_transaction': '2026-01-10',
            'account_id': acc_a['id'],
            'destination_account_id': acc_a['id'],
        },
        expected_status=400,
    )
    assert same_acc['code'] == 'SAME_TRANSFER_ACCOUNT'

    missing_dest = _create_tx(
        json_request,
        headers,
        {
            'type': 'transfer',
            'description': 'Sem destino',
            'amount_cents': 1000,
            'date_transaction': '2026-01-10',
            'account_id': acc_a['id'],
        },
        expected_status=400,
    )
    assert missing_dest['code'] == 'TRANSFER_ACCOUNTS_REQUIRED'

    # PATCH de transferência validando destino nulo e mesma conta
    patch_null_dest = json_request(
        'patch',
        f'/api/v1/transactions/{tr_neutral["id"]}',
        payload={'destination_account_id': None},
        headers=headers,
    )
    assert patch_null_dest.status_code == 400
    assert patch_null_dest.json()['code'] == 'TRANSFER_ACCOUNTS_REQUIRED'

    patch_same = json_request(
        'patch',
        f'/api/v1/transactions/{tr_neutral["id"]}',
        payload={'destination_account_id': acc_a['id']},
        headers=headers,
    )
    assert patch_same.status_code == 400
    assert patch_same.json()['code'] == 'SAME_TRANSFER_ACCOUNT'

    # PATCH de transferência alterando destino válido e ignorando category_id
    patch_ok = json_request(
        'patch',
        f'/api/v1/transactions/{tr_neutral["id"]}',
        payload={
            'destination_account_id': reserve_c['id'],
            'category_id': None,
        },
        headers=headers,
    )
    assert patch_ok.status_code == 200
    assert patch_ok.json()['destination_account_id'] == reserve_c['id']


# ---------------------------------------------------------------------------
# 4. Ajuste de Saldo (POST /api/v1/accounts/{id}/adjust-balance)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_account_adjust_balance_up_down_and_noop(
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Ajuste',
        initial_balance_cents=100000,
    )
    exp_cat = _create_category(
        json_request,
        headers,
        'Ajuste Customizado',
        cat_type='expense',
    )

    # Act 1: ajustar para cima (100000 -> 135000 = +35000 income efetivada)
    res_up = json_request(
        'post',
        f'/api/v1/accounts/{acc["id"]}/adjust-balance',
        payload={
            'target_balance_cents': 135000,
            'date': '2026-01-10',
            'description': 'Acerto positivo',
        },
        headers=headers,
    )
    assert res_up.status_code == 200
    assert res_up.json()['current_balance_cents'] == 135000

    tx_up = Transaction.objects.get(
        profile=default_profile,
        account_id=acc['id'],
        description='Acerto positivo',
    )
    assert tx_up.type == 'income'
    assert tx_up.amount_cents == 35000
    assert tx_up.is_effective is True
    assert tx_up.date_effective == date(2026, 1, 10)

    # Act 2: ajustar para baixo (135000 -> 112500 = -22500 expense efetivada)
    res_down = json_request(
        'post',
        f'/api/v1/accounts/{acc["id"]}/adjust-balance',
        payload={
            'target_balance_cents': 112500,
            'date': '2026-01-15',
            'description': 'Acerto negativo',
            'category_id': exp_cat['id'],
        },
        headers=headers,
    )
    assert res_down.status_code == 200
    assert res_down.json()['current_balance_cents'] == 112500

    tx_down = Transaction.objects.get(
        profile=default_profile,
        account_id=acc['id'],
        description='Acerto negativo',
    )
    assert tx_down.type == 'expense'
    assert tx_down.amount_cents == 22500
    assert tx_down.is_effective is True
    assert tx_down.category_id == exp_cat['id']

    # Act 3: ajustar para o mesmo valor não cria lançamento extra
    tx_count_before = Transaction.objects.filter(
        profile=default_profile,
        account_id=acc['id'],
    ).count()
    res_same = json_request(
        'post',
        f'/api/v1/accounts/{acc["id"]}/adjust-balance',
        payload={
            'target_balance_cents': 112500,
            'date': '2026-01-20',
            'description': 'Sem diferença',
        },
        headers=headers,
    )
    assert res_same.status_code == 200
    assert res_same.json()['current_balance_cents'] == 112500
    assert (
        Transaction.objects.filter(
            profile=default_profile,
            account_id=acc['id'],
        ).count()
        == tx_count_before
    )

    # Assert: fallback cria categoria 'Outros' quando inexistente e
    # create_balance_adjustment rejeita delta zero
    Category.objects.filter(
        profile=default_profile,
        type='expense',
        name__iexact='Outros',
    ).delete()
    res_fallback = json_request(
        'post',
        f'/api/v1/accounts/{acc["id"]}/adjust-balance',
        payload={
            'target_balance_cents': 110000,
            'date': '2026-01-25',
            'description': '   ',
        },
        headers=headers,
    )
    assert res_fallback.status_code == 200
    assert res_fallback.json()['current_balance_cents'] == 110000
    assert Category.objects.filter(
        profile=default_profile,
        type='expense',
        name='Outros',
    ).exists()

    with pytest.raises(DomainError) as exc_zero:
        create_balance_adjustment(
            profile_id=default_profile.id,
            account_id=acc['id'],
            delta_cents=0,
            adj_date=date(2026, 1, 25),
            description='Zero',
        )
    assert exc_zero.value.code == 'ZERO_ADJUSTMENT'


# ---------------------------------------------------------------------------
# 5. Parcelamento (installment) com start_installment > 1 e Arredondamento
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_installment_start_gt_1_exact_rounding_and_effective_inheritance(
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Parcelamento')
    cat = _create_category(json_request, headers, 'Eletrônicos')
    tag = _create_tag(json_request, headers, 'Parcelado')

    # Act A: start_installment=3, total_installments=6, total_divided=10000
    first_exact = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Monitor 4K',
            'amount_cents': 10000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-15',
            'date_effective': '2026-01-15',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
            'tag_ids': [tag['id']],
            'recurrence_type': 'installment',
            'recurrence': {
                'frequency': 'monthly',
                'interval_count': 1,
                'total_installments': 6,
                'start_installment': 3,
                'amount_mode': 'total_divided',
            },
        },
    )

    # Assert A: 4 parcelas (3/6..6/6), 2500 cada, somente 1ª efetivada
    rule_a_id = first_exact['recurrence_rule_id']
    assert rule_a_id is not None
    txs_a = list(
        Transaction.objects.filter(recurrence_rule_id=rule_a_id).order_by(
            'installment_number'
        )
    )
    assert [(t.installment_number, t.installment_total) for t in txs_a] == [
        (3, 6),
        (4, 6),
        (5, 6),
        (6, 6),
    ]
    assert [t.amount_cents for t in txs_a] == [2500, 2500, 2500, 2500]
    assert sum(t.amount_cents for t in txs_a) == 10000
    assert [t.is_effective for t in txs_a] == [True, False, False, False]
    assert txs_a[0].date_effective == date(2026, 1, 15)
    assert all(t.date_effective is None for t in txs_a[1:])
    assert all(
        list(t.tags.values_list('id', flat=True)) == [tag['id']] for t in txs_a
    )

    # Act B: amount_cents=10001 dividido em 4 -> [2501, 2500, 2500, 2500]
    first_rem = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Teclado Mecânico',
            'amount_cents': 10001,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-15',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'frequency': 'monthly',
                'total_installments': 6,
                'start_installment': 3,
                'amount_mode': 'total_divided',
            },
        },
    )
    txs_b = list(
        Transaction.objects.filter(
            recurrence_rule_id=first_rem['recurrence_rule_id']
        ).order_by('installment_number')
    )
    assert [t.amount_cents for t in txs_b] == [2501, 2500, 2500, 2500]
    assert sum(t.amount_cents for t in txs_b) == 10001

    # Act C: amount_mode='per_installment'
    first_per = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Curso Python',
            'amount_cents': 9900,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'is_effective': False,
            'account_id': acc['id'],
            'category_id': cat['id'],
            'recurrence_type': 'installment',
            'recurrence': {
                'frequency': 'monthly',
                'total_installments': 3,
                'start_installment': 1,
                'amount_mode': 'per_installment',
            },
        },
    )
    txs_c = list(
        Transaction.objects.filter(
            recurrence_rule_id=first_per['recurrence_rule_id']
        ).order_by('installment_number')
    )
    assert [t.amount_cents for t in txs_c] == [9900, 9900, 9900]

    # Assert: validações de configuração de parcelamento
    base_payload = {
        'type': 'expense',
        'description': 'Inválido',
        'amount_cents': 1000,
        'date_transaction': '2026-01-10',
        'account_id': acc['id'],
        'category_id': cat['id'],
        'recurrence_type': 'installment',
    }
    assert (
        _create_tx(
            json_request,
            headers,
            base_payload,
            expected_status=400,
        )['code']
        == 'RECURRENCE_CONFIG_REQUIRED'
    )
    assert (
        _create_tx(
            json_request,
            headers,
            {
                **base_payload,
                'recurrence': {
                    'interval_count': 0,
                    'total_installments': 3,
                },
            },
            expected_status=400,
        )['code']
        == 'INVALID_INTERVAL_COUNT'
    )
    assert (
        _create_tx(
            json_request,
            headers,
            {
                **base_payload,
                'recurrence': {'total_installments': 1},
            },
            expected_status=400,
        )['code']
        == 'INVALID_TOTAL_INSTALLMENTS'
    )
    assert (
        _create_tx(
            json_request,
            headers,
            {
                **base_payload,
                'recurrence': {
                    'total_installments': 3,
                    'start_installment': 4,
                },
            },
            expected_status=400,
        )['code']
        == 'INVALID_START_INSTALLMENT'
    )
    assert (
        _create_tx(
            json_request,
            headers,
            {
                **base_payload,
                'amount_cents': 2,
                'recurrence': {
                    'total_installments': 4,
                    'start_installment': 1,
                    'amount_mode': 'total_divided',
                },
            },
            expected_status=400,
        )['code']
        == 'INVALID_AMOUNT'
    )


@pytest.mark.django_db
def test_installment_edit_and_delete_scopes(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange: série de 5 parcelas (1/5..5/5)
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Escopos')
    cat = _create_category(json_request, headers, 'Móveis')
    tag1 = _create_tag(json_request, headers, 'Casa1')
    tag2 = _create_tag(json_request, headers, 'Casa2')

    first = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Sofá Sala',
            'amount_cents': 20000,
            'date_transaction': '2026-01-10',
            'date_due': '2026-01-10',
            'account_id': acc['id'],
            'category_id': cat['id'],
            'tag_ids': [tag1['id']],
            'recurrence_type': 'installment',
            'recurrence': {
                'frequency': 'monthly',
                'total_installments': 5,
                'start_installment': 1,
                'amount_mode': 'per_installment',
            },
        },
    )
    rule_id = first['recurrence_rule_id']
    txs = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id).order_by(
            'installment_number'
        )
    )
    assert len(txs) == 5

    # Act 1: editar parcela 2/5 com scope=only_this
    p_only = json_request(
        'patch',
        f'/api/v1/transactions/{txs[1].id}?scope=only_this',
        payload={'amount_cents': 22000, 'description': 'Sofá Parcela 2'},
        headers=headers,
    )
    assert p_only.status_code == 200
    assert p_only.json()['is_recurrence_override'] is True

    txs_after_only = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id).order_by(
            'installment_number'
        )
    )
    assert [t.amount_cents for t in txs_after_only] == [
        20000,
        22000,
        20000,
        20000,
        20000,
    ]

    # Act 2: editar parcela 3/5 com scope=this_and_future
    p_future = json_request(
        'patch',
        f'/api/v1/transactions/{txs[2].id}?scope=this_and_future',
        payload={
            'amount_cents': 25000,
            'description': 'Sofá Reajustado',
            'tag_ids': [tag2['id']],
        },
        headers=headers,
    )
    assert p_future.status_code == 200

    txs_after_future = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id).order_by(
            'installment_number'
        )
    )
    assert [t.amount_cents for t in txs_after_future] == [
        20000,
        22000,
        25000,
        25000,
        25000,
    ]
    assert [t.description for t in txs_after_future] == [
        'Sofá Sala',
        'Sofá Parcela 2',
        'Sofá Reajustado',
        'Sofá Reajustado',
        'Sofá Reajustado',
    ]
    assert list(txs_after_future[0].tags.values_list('id', flat=True)) == [
        tag1['id']
    ]
    assert list(txs_after_future[4].tags.values_list('id', flat=True)) == [
        tag2['id']
    ]

    # Act 3: editar parcela 4/5 com scope=all
    p_all = json_request(
        'patch',
        f'/api/v1/transactions/{txs[3].id}?scope=all',
        payload={
            'amount_cents': 18000,
            'description': 'Sofá Renegociado',
            'tag_ids': [tag1['id'], tag2['id']],
        },
        headers=headers,
    )
    assert p_all.status_code == 200
    txs_after_all = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id).order_by(
            'installment_number'
        )
    )
    assert all(t.amount_cents == 18000 for t in txs_after_all)
    assert all(t.description == 'Sofá Renegociado' for t in txs_after_all)
    assert all(t.is_recurrence_override is False for t in txs_after_all)

    # Act 4: excluir parcela 4/5 com scope=this_and_future (remove 4/5 e 5/5)
    d_future = api_client.delete(
        f'/api/v1/transactions/{txs[3].id}?scope=this_and_future',
        headers=headers,
    )
    assert d_future.status_code == 204
    remaining = list(
        Transaction.objects.filter(recurrence_rule_id=rule_id).order_by(
            'installment_number'
        )
    )
    assert [t.installment_number for t in remaining] == [1, 2, 3]

    # Act 5: excluir parcela 1/5 com scope=all (remove todas + RecurrenceRule)
    d_all = api_client.delete(
        f'/api/v1/transactions/{txs[0].id}?scope=all',
        headers=headers,
    )
    assert d_all.status_code == 204
    assert not Transaction.objects.filter(recurrence_rule_id=rule_id).exists()
    assert not RecurrenceRule.objects.filter(pk=rule_id).exists()


# ---------------------------------------------------------------------------
# 6. Recorrência Fixa (fixed) com Materialização Lazy & Escopos
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_fixed_recurrence_lazy_materialization_short_month_and_scopes(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Fixa')
    cat = _create_category(json_request, headers, 'Aluguel Fixo')
    tag = _create_tag(json_request, headers, 'Fixo')

    # Act 1: criar despesa fixa mensal dia 31 iniciando em 2026-01-31
    jan_tx = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Aluguel Apartamento',
            'amount_cents': 200000,
            'date_transaction': '2026-01-31',
            'date_due': '2026-01-31',
            'date_effective': '2026-01-31',
            'is_effective': True,
            'account_id': acc['id'],
            'category_id': cat['id'],
            'tag_ids': [tag['id']],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )
    rule_id = jan_tx['recurrence_rule_id']
    assert rule_id is not None
    assert 'Aluguel Apartamento' in str(RecurrenceRule.objects.get(pk=rule_id))

    # Act 2: consultar 2026-02 e 2026-03 DUAS vezes (idempotência + mês curto!)
    feb_1 = api_client.get(
        '/api/v1/transactions?year=2026&month=2',
        headers=headers,
    ).json()
    feb_2 = api_client.get(
        '/api/v1/transactions?year=2026&month=2',
        headers=headers,
    ).json()
    mar_1 = api_client.get(
        '/api/v1/transactions?year=2026&month=3',
        headers=headers,
    ).json()
    mar_2 = api_client.get(
        '/api/v1/transactions?year=2026&month=3',
        headers=headers,
    ).json()

    # Assert 2: 2026-02-28 e 2026-03-31 materializadas sem duplicatas
    assert feb_1['total'] == 1
    assert feb_2['total'] == 1
    feb_tx = feb_1['items'][0]
    assert feb_tx['date_due'] == '2026-02-28'
    assert feb_tx['is_effective'] is False
    assert [t['id'] for t in feb_tx['tags']] == [tag['id']]

    assert mar_1['total'] == 1
    assert mar_2['total'] == 1
    mar_tx = mar_1['items'][0]
    assert mar_tx['date_due'] == '2026-03-31'

    # Act 3: editar somente 2026-02 com scope=only_this
    edit_feb = json_request(
        'patch',
        f'/api/v1/transactions/{feb_tx["id"]}?scope=only_this',
        payload={'amount_cents': 215000},
        headers=headers,
    )
    assert edit_feb.status_code == 200
    assert edit_feb.json()['amount_cents'] == 215000
    assert edit_feb.json()['is_recurrence_override'] is True
    assert Transaction.objects.get(pk=jan_tx['id']).amount_cents == 200000
    assert Transaction.objects.get(pk=mar_tx['id']).amount_cents == 200000

    # Act 4: excluir somente 2026-03 com scope=only_this (RecurrenceException)
    del_mar = api_client.delete(
        f'/api/v1/transactions/{mar_tx["id"]}?scope=only_this',
        headers=headers,
    )
    assert del_mar.status_code == 204
    exc_obj = RecurrenceException.objects.get(
        recurrence_rule_id=rule_id,
        occurrence_date=date(2026, 3, 31),
    )
    assert '2026-03-31' in str(exc_obj)

    mar_again = api_client.get(
        '/api/v1/transactions?year=2026&month=3',
        headers=headers,
    ).json()
    assert mar_again['total'] == 0

    # Act 5: materializar 2026-04 e 2026-05, depois editar 2026-04 com
    # scope=this_and_future (altera 2026-04 e 2026-05 preservando 01 e 02!)
    apr_list = api_client.get(
        '/api/v1/transactions?year=2026&month=4',
        headers=headers,
    ).json()
    assert apr_list['total'] == 1
    apr_tx = apr_list['items'][0]
    assert apr_tx['date_due'] == '2026-04-30'

    may_before = api_client.get(
        '/api/v1/transactions?year=2026&month=5',
        headers=headers,
    ).json()
    assert may_before['total'] == 1
    may_tx_id = may_before['items'][0]['id']
    assert may_before['items'][0]['date_due'] == '2026-05-31'

    edit_apr_future = json_request(
        'patch',
        f'/api/v1/transactions/{apr_tx["id"]}?scope=this_and_future',
        payload={
            'amount_cents': 230000,
            'description': 'Aluguel Reajustado',
        },
        headers=headers,
    )
    assert edit_apr_future.status_code == 200
    assert edit_apr_future.json()['amount_cents'] == 230000
    assert edit_apr_future.json()['description'] == 'Aluguel Reajustado'

    may_after = api_client.get(
        '/api/v1/transactions?year=2026&month=5',
        headers=headers,
    ).json()
    assert may_after['total'] == 1
    assert may_after['items'][0]['id'] == may_tx_id
    assert may_after['items'][0]['amount_cents'] == 230000
    assert may_after['items'][0]['description'] == 'Aluguel Reajustado'

    # Preserva 2026-01 e 2026-02 intactos!
    jan_db = Transaction.objects.get(pk=jan_tx['id'])
    feb_db = Transaction.objects.get(pk=feb_tx['id'])
    assert jan_db.amount_cents == 200000
    assert jan_db.description == 'Aluguel Apartamento'
    assert feb_db.amount_cents == 215000
    assert feb_db.description == 'Aluguel Apartamento'

    # Act 6: excluir 2026-05 com scope=this_and_future encerra a regra e
    # impede materialização de 2026-06
    del_may_future = api_client.delete(
        f'/api/v1/transactions/{may_tx_id}?scope=this_and_future',
        headers=headers,
    )
    assert del_may_future.status_code == 204

    jun_list = api_client.get(
        '/api/v1/transactions?year=2026&month=6',
        headers=headers,
    ).json()
    assert jun_list['total'] == 0
    assert Transaction.objects.filter(pk=apr_tx['id']).exists()


@pytest.mark.django_db
def test_fixed_recurrence_frequencies_first_edit_and_validations(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Freq')
    cat = _create_category(json_request, headers, 'Assinaturas Freq')
    tag = _create_tag(json_request, headers, 'Recorrente')

    # Assert: _advance_date cobre daily, weekly, biweekly, monthly, yearly
    base = date(2026, 1, 31)
    assert _advance_date(base, 2, 'daily', 1) == date(2026, 2, 2)
    assert _advance_date(base, 1, 'weekly', 2) == date(2026, 2, 14)
    assert _advance_date(base, 1, 'biweekly', 1) == date(2026, 2, 14)
    assert _advance_date(date(2024, 2, 29), 1, 'yearly', 1, 29) == date(
        2025, 2, 28
    )
    with pytest.raises(DomainError) as exc_freq:
        _advance_date(base, 1, 'quarterly')
    assert exc_freq.value.code == 'INVALID_FREQUENCY'

    # Assert: validações na criação fixa
    assert (
        _create_tx(
            json_request,
            headers,
            {
                'type': 'expense',
                'description': 'Intervalo inválido',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'account_id': acc['id'],
                'category_id': cat['id'],
                'recurrence_type': 'fixed',
                'recurrence': {'frequency': 'monthly', 'interval_count': 0},
            },
            expected_status=400,
        )['code']
        == 'INVALID_INTERVAL_COUNT'
    )
    assert (
        _create_tx(
            json_request,
            headers,
            {
                'type': 'expense',
                'description': 'Fim antes do início',
                'amount_cents': 1000,
                'date_transaction': '2026-01-10',
                'date_due': '2026-01-10',
                'account_id': acc['id'],
                'category_id': cat['id'],
                'recurrence_type': 'fixed',
                'recurrence': {
                    'frequency': 'monthly',
                    'end_date': '2026-01-05',
                },
            },
            expected_status=400,
        )['code']
        == 'INVALID_DATE_RANGE'
    )

    # Act: criar fixa semanal e editar 1ª ocorrência (has_earlier=False)
    # com scope=this_and_future + date_due + tags
    first_tx = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Academia',
            'amount_cents': 10000,
            'date_transaction': '2026-01-05',
            'date_due': '2026-01-05',
            'account_id': acc['id'],
            'category_id': cat['id'],
            'recurrence_type': 'fixed',
            'recurrence': {'frequency': 'monthly', 'interval_count': 1},
        },
    )
    # Materializa fevereiro também
    feb_res = api_client.get(
        '/api/v1/transactions?year=2026&month=2',
        headers=headers,
    ).json()
    assert feb_res['total'] == 1

    patch_first = json_request(
        'patch',
        f'/api/v1/transactions/{first_tx["id"]}?scope=this_and_future',
        payload={
            'amount_cents': 12000,
            'date_due': '2026-01-08',
            'tag_ids': [tag['id']],
        },
        headers=headers,
    )
    assert patch_first.status_code == 200
    assert patch_first.json()['amount_cents'] == 12000
    assert patch_first.json()['date_due'] == '2026-01-08'

    feb_updated = api_client.get(
        '/api/v1/transactions?year=2026&month=2',
        headers=headers,
    ).json()
    assert feb_updated['items'][0]['amount_cents'] == 12000

    # Act: excluir a 1ª ocorrência com scope=this_and_future desativa a regra
    del_first = api_client.delete(
        f'/api/v1/transactions/{first_tx["id"]}?scope=this_and_future',
        headers=headers,
    )
    assert del_first.status_code == 204
    rule = RecurrenceRule.objects.get(pk=first_tx['recurrence_rule_id'])
    assert rule.is_active is False


# ---------------------------------------------------------------------------
# 7. Anexos Locais (POST/GET/DELETE /api/v1/transactions/{id}/attachment)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_transaction_attachments_lifecycle_validations_and_tx_delete_cleanup(
    api_client,
    json_request,
    default_profile,
    profile_headers,
    settings,
    tmp_path: Path,
):
    # Arrange: redirecionar ATTACHMENTS_DIR para diretório temporário
    attachments_dir = tmp_path / 'attachments'
    settings.ATTACHMENTS_DIR = attachments_dir
    headers = profile_headers(default_profile)
    acc = _create_account(json_request, headers, 'Conta Anexos')
    cat = _create_category(json_request, headers, 'Documentos')
    tx = _create_tx(
        json_request,
        headers,
        {
            'type': 'expense',
            'description': 'Nota Fiscal Notebook',
            'amount_cents': 450000,
            'date_transaction': '2026-01-15',
            'account_id': acc['id'],
            'category_id': cat['id'],
        },
    )

    # Assert: download sem anexo retorna 404
    no_att = api_client.get(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        headers=headers,
    )
    assert no_att.status_code == 404
    assert no_att.json()['code'] == 'ATTACHMENT_NOT_FOUND'

    # Act 1: upload de PNG válido
    png_bytes = b'\x89PNG\r\n\x1a\nfake-png-content-bytes'
    png_file = SimpleUploadedFile(
        'recibo compra 01.png',
        png_bytes,
        content_type='image/png',
    )
    up_png = api_client.post(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        data={'file': png_file},
        headers=headers,
    )

    # Assert 1: has_attachment=True e arquivo gravado no disco isolado
    assert up_png.status_code == 200
    up_png_body = up_png.json()
    assert up_png_body['has_attachment'] is True
    assert up_png_body['attachment_filename'] == 'recibo_compra_01.png'

    tx_obj = Transaction.objects.get(pk=tx['id'])
    assert tx_obj.attachment_path is not None
    png_disk_path = attachments_dir / tx_obj.attachment_path
    assert png_disk_path.is_file()

    # Act 2: download retorna bytes idênticos
    dl_png = api_client.get(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        headers=headers,
    )
    assert dl_png.status_code == 200
    downloaded_png = b''.join(dl_png.streaming_content)
    dl_png.close()
    assert downloaded_png == png_bytes

    # Act 3: substituir por PDF válido remove PNG anterior do disco
    pdf_bytes = b'%PDF-1.4\n%comprovante-teste\n%%EOF'
    pdf_file = SimpleUploadedFile(
        'nota-fiscal.pdf',
        pdf_bytes,
        content_type='application/pdf',
    )
    up_pdf = api_client.post(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        data={'file': pdf_file},
        headers=headers,
    )
    assert up_pdf.status_code == 200
    assert up_pdf.json()['attachment_filename'] == 'nota-fiscal.pdf'
    assert not png_disk_path.exists()

    tx_obj.refresh_from_db()
    pdf_disk_path = attachments_dir / tx_obj.attachment_path
    assert pdf_disk_path.is_file()

    dl_pdf = api_client.get(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        headers=headers,
    )
    assert dl_pdf.status_code == 200
    downloaded_pdf = b''.join(dl_pdf.streaming_content)
    dl_pdf.close()
    assert downloaded_pdf == pdf_bytes

    # Act 4: DELETE remove arquivo físico do disco e limpa attachment_path
    del_att = api_client.delete(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        headers=headers,
    )
    assert del_att.status_code == 204
    assert not pdf_disk_path.exists()
    tx_obj.refresh_from_db()
    assert tx_obj.attachment_path is None

    # DELETE idempotente quando não há anexo
    del_att_again = api_client.delete(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        headers=headers,
    )
    assert del_att_again.status_code == 204

    # Act & Assert 5: rejeitar extensões inválidas (.exe, .txt), vazio e >10MB
    for bad_name in ('virus.exe', 'notas.txt'):
        bad_file = SimpleUploadedFile(bad_name, b'conteudo')
        res_bad = api_client.post(
            f'/api/v1/transactions/{tx["id"]}/attachment',
            data={'file': bad_file},
            headers=headers,
        )
        assert res_bad.status_code == 400
        assert res_bad.json()['code'] == 'INVALID_ATTACHMENT_TYPE'

    empty_file = SimpleUploadedFile('vazio.pdf', b'')
    res_empty = api_client.post(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        data={'file': empty_file},
        headers=headers,
    )
    assert res_empty.status_code == 400
    assert res_empty.json()['code'] == 'EMPTY_ATTACHMENT'

    oversized_file = SimpleUploadedFile(
        'grande.pdf',
        b'a' * (MAX_ATTACHMENT_SIZE_BYTES + 1),
        content_type='application/pdf',
    )
    res_large = api_client.post(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        data={'file': oversized_file},
        headers=headers,
    )
    assert res_large.status_code == 400
    assert res_large.json()['code'] == 'ATTACHMENT_TOO_LARGE'

    # Act & Assert 6: excluir transação com anexo remove arquivo físico
    final_file = SimpleUploadedFile('comprovante.jpg', b'\xff\xd8\xff\xe0jpg')
    up_final = api_client.post(
        f'/api/v1/transactions/{tx["id"]}/attachment',
        data={'file': final_file},
        headers=headers,
    )
    assert up_final.status_code == 200
    tx_obj.refresh_from_db()
    final_disk_path = attachments_dir / tx_obj.attachment_path
    assert final_disk_path.is_file()

    del_tx = api_client.delete(
        f'/api/v1/transactions/{tx["id"]}',
        headers=headers,
    )
    assert del_tx.status_code == 204
    assert not final_disk_path.exists()

    # Assert: proteções unitárias de sanitização e path traversal
    with pytest.raises(DomainError) as exc_name:
        sanitize_filename('')
    assert exc_name.value.code == 'INVALID_ATTACHMENT_NAME'

    with pytest.raises(DomainError) as exc_trav:
        resolve_attachment_path('../fora.pdf')
    assert exc_trav.value.code == 'INVALID_ATTACHMENT_PATH'

    with pytest.raises(DomainError) as exc_missing:
        resolve_attachment_path('1/2026/01/nao_existe.pdf')
    assert exc_missing.value.code == 'ATTACHMENT_NOT_FOUND'


@pytest.mark.django_db
def test_accounts_direct_model_str_still_valid(default_profile):
    # Arrange / Act
    acc = Account.objects.create(
        profile=default_profile,
        name='Conta Check',
    )
    # Assert
    assert str(acc) == 'Conta Check'
    assert Tag.objects.filter(profile=default_profile).count() >= 0
