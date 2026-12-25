from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from apps.accounts.models import Account
from apps.backups import importer
from apps.goals.admin import GoalAdmin, GoalContributionAdmin
from apps.goals.models import Goal, GoalContribution, GoalStatus
from apps.reports import services as report_services
from apps.transactions.models import Transaction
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


def _create_goal(
    json_request,
    headers: dict[str, str],
    payload: dict,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/goals',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


# ---------------------------------------------------------------------------
# 1. CRUD completo, validações 400, ordenações, busca e isolamento de perfil
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_goals_crud_validations_sorting_search_and_profile_isolation(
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
        'Reserva Objetivos',
        account_type='savings',
        initial_balance_cents=200000,
    )
    acc_other = _create_account(
        json_request,
        other_headers,
        'Conta Empresa',
        initial_balance_cents=100000,
    )

    # Validações 400 / 404 na criação
    for bad_payload, expected_status, expected_code in (
        ({'name': '   ', 'target_cents': 10000}, 400, 'INVALID_GOAL_NAME'),
        (
            {'name': 'Zero', 'target_cents': 0},
            400,
            'INVALID_TARGET_AMOUNT',
        ),
        (
            {'name': 'Negativo', 'target_cents': -500},
            400,
            'INVALID_TARGET_AMOUNT',
        ),
        (
            {
                'name': 'Inicial negativo',
                'target_cents': 10000,
                'initial_cents': -1,
            },
            400,
            'INVALID_INITIAL_AMOUNT',
        ),
        (
            {
                'name': 'Conta outro perfil',
                'target_cents': 10000,
                'linked_account_id': acc_other['id'],
            },
            404,
            'ACCOUNT_NOT_FOUND',
        ),
    ):
        bad_res = json_request(
            'post',
            '/api/v1/goals',
            payload=bad_payload,
            headers=headers,
        )
        assert bad_res.status_code == expected_status
        assert bad_res.json()['code'] == expected_code

    # Criar objetivos variados (incluindo emoji e auto-conclusão inicial)
    g_house = _create_goal(
        json_request,
        headers,
        {
            'name': 'Entrada da Casa',
            'icon': '🏠',
            'color': '#10B981',
            'target_cents': 1000000,
            'initial_cents': 200000,
            'target_date': '2027-06-01',
            'linked_account_id': acc_main['id'],
            'notes': 'Apartamento próprio',
        },
    )
    assert g_house['status'] == 'active'
    assert g_house['completed_at'] is None
    assert g_house['icon'] == '🏠'
    assert g_house['linked_account_id'] == acc_main['id']
    assert g_house['linked_account_name'] == 'Reserva Objetivos'
    assert g_house['current_cents'] == 200000
    assert g_house['remaining_cents'] == 800000
    assert g_house['progress_percent'] == 20.0

    g_trip = _create_goal(
        json_request,
        headers,
        {
            'name': 'Viagem Japão',
            'target_cents': 500000,
            'initial_cents': 300000,
            'target_date': '2026-12-15',
            'notes': 'Passagens e hotel em Tóquio',
        },
    )
    assert g_trip['icon'] == 'target'
    assert g_trip['color'] == '#DF9A26'
    assert g_trip['progress_percent'] == 60.0

    g_no_date = _create_goal(
        json_request,
        headers,
        {
            'name': 'Reserva Liberdade',
            'target_cents': 2000000,
            'initial_cents': 100000,
            'notes': 'Sem prazo definido',
        },
    )
    assert g_no_date['target_date'] is None
    assert g_no_date['days_remaining'] is None
    assert g_no_date['ideal_monthly_cents'] is None

    # Meta que já nasce realizada (initial_cents >= target_cents)
    g_done = _create_goal(
        json_request,
        headers,
        {
            'name': 'Notebook Novo',
            'target_cents': 400000,
            'initial_cents': 450000,
        },
    )
    assert g_done['status'] == 'completed'
    assert g_done['completed_at'] is not None
    assert g_done['remaining_cents'] == 0
    assert g_done['progress_percent'] == 100.0

    # Meta no perfil Empresa (isolamento)
    g_company = _create_goal(
        json_request,
        other_headers,
        {
            'name': 'Capital de Giro',
            'target_cents': 3000000,
        },
    )

    # Listagem default (status=active, sort_by=target_date: nulls por último)
    list_res = api_client.get('/api/v1/goals', headers=headers)
    assert list_res.status_code == 200
    list_data = list_res.json()
    assert [item['id'] for item in list_data['items']] == [
        g_trip['id'],
        g_house['id'],
        g_no_date['id'],
    ]
    assert list_data['summary'] == {
        'active_count': 3,
        'completed_count': 1,
        'archived_count': 0,
        'total_target_cents': 3500000,
        'total_current_cents': 600000,
        'total_remaining_cents': 2900000,
        'overall_progress_percent': round((600000 / 3500000) * 100, 2),
    }

    # Ordenações alternativas
    by_progress = api_client.get(
        '/api/v1/goals?status=active&sort_by=progress',
        headers=headers,
    ).json()['items']
    assert [g['id'] for g in by_progress] == [
        g_trip['id'],
        g_house['id'],
        g_no_date['id'],
    ]

    by_target = api_client.get(
        '/api/v1/goals?status=active&sort_by=target_cents',
        headers=headers,
    ).json()['items']
    assert [g['id'] for g in by_target] == [
        g_no_date['id'],
        g_house['id'],
        g_trip['id'],
    ]

    by_name = api_client.get(
        '/api/v1/goals?status=active&sort_by=name',
        headers=headers,
    ).json()['items']
    assert [g['id'] for g in by_name] == [
        g_house['id'],
        g_no_date['id'],
        g_trip['id'],
    ]

    by_recent = api_client.get(
        '/api/v1/goals?status=active&sort_by=recent',
        headers=headers,
    ).json()['items']
    assert [g['id'] for g in by_recent] == [
        g_no_date['id'],
        g_trip['id'],
        g_house['id'],
    ]

    # Filtro de status=completed e status=all + busca em name e notes
    completed_res = api_client.get(
        '/api/v1/goals?status=completed',
        headers=headers,
    ).json()
    assert [g['id'] for g in completed_res['items']] == [g_done['id']]
    # Summary continua refletindo todos os objetivos do perfil
    assert completed_res['summary']['active_count'] == 3
    assert completed_res['summary']['completed_count'] == 1

    all_res = api_client.get(
        '/api/v1/goals?status=all',
        headers=headers,
    ).json()
    assert len(all_res['items']) == 4

    search_notes = api_client.get(
        '/api/v1/goals?status=all&search=tóquio',
        headers=headers,
    ).json()
    assert [g['id'] for g in search_notes['items']] == [g_trip['id']]

    # PATCH: clear_target_date, clear_linked_account e atualização de valores
    patch_res = json_request(
        'patch',
        f'/api/v1/goals/{g_house["id"]}',
        payload={
            'name': 'Casa Própria',
            'clear_target_date': True,
            'clear_linked_account': True,
            'notes': 'Meta atualizada',
        },
        headers=headers,
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched['name'] == 'Casa Própria'
    assert patched['target_date'] is None
    assert patched['linked_account_id'] is None
    assert patched['linked_account_name'] is None
    assert patched['notes'] == 'Meta atualizada'

    # PATCH alterando target_cents de g_done para cima reabre para active
    reopen_patch = json_request(
        'patch',
        f'/api/v1/goals/{g_done["id"]}',
        payload={'target_cents': 600000},
        headers=headers,
    )
    assert reopen_patch.status_code == 200
    assert reopen_patch.json()['status'] == 'active'
    assert reopen_patch.json()['completed_at'] is None

    # Isolamento estrito entre perfis
    assert (
        api_client.get(
            f'/api/v1/goals/{g_company["id"]}',
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/goals/{g_company["id"]}',
            payload={'name': 'Hack'},
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'post',
            f'/api/v1/goals/{g_company["id"]}/status',
            payload={'status': 'archived'},
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        api_client.delete(
            f'/api/v1/goals/{g_company["id"]}',
            headers=headers,
        ).status_code
        == 404
    )


# ---------------------------------------------------------------------------
# 2. Cálculos exatos de progresso, dias restantes e ideal_monthly_cents
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_goal_metrics_exact_calculations(
    api_client,
    json_request,
    default_profile,
    profile_headers,
    monkeypatch,
) -> None:
    fixed_today = date(2026, 6, 1)
    monkeypatch.setattr(timezone, 'localdate', lambda: fixed_today)
    headers = profile_headers(default_profile)

    # 1) 90 dias restantes -> months_left = ceil(90/30) = 3
    # remaining = 100000 -> ideal_monthly = ceil(100000 / 3) = 33334
    g_90 = _create_goal(
        json_request,
        headers,
        {
            'name': 'Meta 90 dias',
            'target_cents': 150000,
            'initial_cents': 50000,
            'target_date': '2026-08-30',
        },
    )
    assert g_90['days_remaining'] == 90
    assert g_90['remaining_cents'] == 100000
    assert g_90['progress_percent'] == 33.33
    assert g_90['ideal_monthly_cents'] == 33334

    # 2) 45 dias restantes -> months_left = ceil(45/30) = 2
    g_45 = _create_goal(
        json_request,
        headers,
        {
            'name': 'Meta 45 dias',
            'target_cents': 100000,
            'initial_cents': 0,
            'target_date': '2026-07-16',
        },
    )
    assert g_45['days_remaining'] == 45
    assert g_45['ideal_monthly_cents'] == 50000

    # 3) 15 dias restantes -> months_left = max(1, ceil(15/30)) = 1
    g_15 = _create_goal(
        json_request,
        headers,
        {
            'name': 'Meta 15 dias',
            'target_cents': 80000,
            'initial_cents': 20000,
            'target_date': '2026-06-16',
        },
    )
    assert g_15['days_remaining'] == 15
    assert g_15['ideal_monthly_cents'] == 60000

    # 4) Prazo hoje (days_remaining == 0) e prazo vencido (days_remaining < 0)
    g_today = _create_goal(
        json_request,
        headers,
        {
            'name': 'Meta Hoje',
            'target_cents': 75000,
            'initial_cents': 25000,
            'target_date': '2026-06-01',
        },
    )
    assert g_today['days_remaining'] == 0
    assert g_today['ideal_monthly_cents'] == 50000

    g_overdue = _create_goal(
        json_request,
        headers,
        {
            'name': 'Meta Vencida',
            'target_cents': 90000,
            'initial_cents': 30000,
            'target_date': '2026-05-20',
        },
    )
    assert g_overdue['days_remaining'] == -12
    assert g_overdue['ideal_monthly_cents'] == 60000

    # 5) Meta concluída com prazo futuro -> ideal_monthly_cents == 0
    g_completed = _create_goal(
        json_request,
        headers,
        {
            'name': 'Meta Completa',
            'target_cents': 50000,
            'initial_cents': 60000,
            'target_date': '2026-12-01',
        },
    )
    assert g_completed['remaining_cents'] == 0
    assert g_completed['progress_percent'] == 100.0
    assert g_completed['days_remaining'] == 183
    assert g_completed['ideal_monthly_cents'] == 0


# ---------------------------------------------------------------------------
# 3. Aportes, resgates, integração bancária, auto-conclusão e reabertura
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_contributions_standalone_and_linked_transactions_and_lifecycle(
    api_client,
    json_request,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    acc_checking = _create_account(
        json_request,
        headers,
        'Conta Corrente Meta',
        account_type='checking',
        initial_balance_cents=1000000,
    )
    acc_savings = _create_account(
        json_request,
        headers,
        'Poupança Meta',
        account_type='savings',
        initial_balance_cents=200000,
        include_in_balance=False,
    )
    cat_exp = _create_category(
        json_request,
        headers,
        'Investimentos Meta',
        cat_type='expense',
    )
    cat_inc = _create_category(
        json_request,
        headers,
        'Resgate Meta',
        cat_type='income',
    )

    goal = _create_goal(
        json_request,
        headers,
        {
            'name': 'Fundo de Emergência',
            'target_cents': 500000,
            'initial_cents': 100000,
            'linked_account_id': acc_savings['id'],
        },
    )

    # 1) Depósito standalone (sem transação)
    dep_standalone = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 50000,
            'contribution_date': '2026-06-05',
            'notes': 'Aporte manual',
            'create_transaction': False,
        },
        headers=headers,
    )
    assert dep_standalone.status_code == 201, dep_standalone.json()
    res_data = dep_standalone.json()
    assert res_data['contribution']['kind'] == 'deposit'
    assert res_data['contribution']['amount_cents'] == 50000
    assert res_data['contribution']['transaction_id'] is None
    assert res_data['contribution']['transaction_description'] is None
    assert res_data['goal']['current_cents'] == 150000
    assert res_data['goal']['contributions_total_cents'] == 50000
    assert res_data['goal']['contributions_count'] == 1
    assert res_data['goal']['status'] == 'active'

    # 2) Validações de erro (400): resgate > saldo, amount <= 0,
    # create_transaction sem account, mesma conta origem/destino, categoria err
    bad_withdraw = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'withdrawal',
            'amount_cents': 150001,
            'contribution_date': '2026-06-06',
        },
        headers=headers,
    )
    assert bad_withdraw.status_code == 400
    assert bad_withdraw.json()['code'] == 'INSUFFICIENT_GOAL_BALANCE'

    bad_zero = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 0,
            'contribution_date': '2026-06-06',
        },
        headers=headers,
    )
    assert bad_zero.status_code == 400
    assert bad_zero.json()['code'] == 'INVALID_AMOUNT'

    bad_no_acc = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 10000,
            'contribution_date': '2026-06-06',
            'create_transaction': True,
        },
        headers=headers,
    )
    assert bad_no_acc.status_code == 400
    assert bad_no_acc.json()['code'] == 'ACCOUNT_REQUIRED'

    bad_same_acc = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 10000,
            'contribution_date': '2026-06-06',
            'create_transaction': True,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_checking['id'],
        },
        headers=headers,
    )
    assert bad_same_acc.status_code == 400
    assert bad_same_acc.json()['code'] == 'SAME_TRANSFER_ACCOUNT'

    bad_cat_type = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 10000,
            'contribution_date': '2026-06-06',
            'create_transaction': True,
            'account_id': acc_checking['id'],
            'category_id': cat_inc['id'],
        },
        headers=headers,
    )
    assert bad_cat_type.status_code == 400
    assert bad_cat_type.json()['code'] == 'CATEGORY_TYPE_MISMATCH'

    # 3) Depósito com create_transaction=True gerando TRANSFERÊNCIA
    # checking (1.000k -> 850k) -> savings (200k -> 350k)
    dep_transfer = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 150000,
            'contribution_date': '2026-06-10',
            'notes': 'Transferência mensal',
            'create_transaction': True,
            'account_id': acc_checking['id'],
            'destination_account_id': acc_savings['id'],
        },
        headers=headers,
    )
    assert dep_transfer.status_code == 201, dep_transfer.json()
    transfer_payload = dep_transfer.json()
    tx_transfer_id = transfer_payload['contribution']['transaction_id']
    assert tx_transfer_id is not None
    assert (
        transfer_payload['contribution']['transaction_description']
        == 'Aporte objetivo: Fundo de Emergência'
    )
    tx_transfer = Transaction.objects.get(pk=tx_transfer_id)
    assert tx_transfer.type == 'transfer'
    assert tx_transfer.is_effective is True
    assert tx_transfer.account_id == acc_checking['id']
    assert tx_transfer.destination_account_id == acc_savings['id']

    accounts_after_transfer = {
        a['id']: a
        for a in api_client.get(
            '/api/v1/accounts?year=2026&month=6',
            headers=headers,
        ).json()['items']
    }
    assert (
        accounts_after_transfer[acc_checking['id']]['current_balance_cents']
        == 850000
    )
    assert (
        accounts_after_transfer[acc_savings['id']]['current_balance_cents']
        == 350000
    )

    # 4) Depósito com create_transaction=True criando DESPESA vinculada
    # checking: 850k -> 750k; goal current: 300k -> 400k
    dep_expense = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 100000,
            'contribution_date': '2026-06-12',
            'create_transaction': True,
            'account_id': acc_checking['id'],
            'category_id': cat_exp['id'],
        },
        headers=headers,
    )
    assert dep_expense.status_code == 201
    tx_expense_id = dep_expense.json()['contribution']['transaction_id']
    tx_expense = Transaction.objects.get(pk=tx_expense_id)
    assert tx_expense.type == 'expense'
    assert tx_expense.category_id == cat_exp['id']
    assert tx_expense.is_effective is True

    # 5) Resgate com create_transaction=True criando RECEITA vinculada
    # checking: 750k -> 800k; goal current: 400k -> 350k
    wd_income = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'withdrawal',
            'amount_cents': 50000,
            'contribution_date': '2026-06-14',
            'notes': 'Emergência dentista',
            'create_transaction': True,
            'account_id': acc_checking['id'],
            'category_id': cat_inc['id'],
        },
        headers=headers,
    )
    assert wd_income.status_code == 201
    wd_data = wd_income.json()
    assert wd_data['contribution']['kind'] == 'withdrawal'
    assert wd_data['contribution']['amount_cents'] == -50000
    assert wd_data['goal']['current_cents'] == 350000
    tx_income = Transaction.objects.get(
        pk=wd_data['contribution']['transaction_id']
    )
    assert tx_income.type == 'income'
    assert tx_income.category_id == cat_inc['id']
    assert tx_income.description == 'Resgate objetivo: Fundo de Emergência'

    accounts_after_wd = {
        a['id']: a
        for a in api_client.get(
            '/api/v1/accounts?year=2026&month=6',
            headers=headers,
        ).json()['items']
    }
    assert (
        accounts_after_wd[acc_checking['id']]['current_balance_cents']
        == 800000
    )

    # 6) Depósito final sem category_id (opcional!) que atinge 100% ->
    # auto-conclusão! current: 350k + 150k = 500k == target
    dep_final = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 150000,
            'contribution_date': '2026-06-20',
            'create_transaction': True,
            'account_id': acc_checking['id'],
        },
        headers=headers,
    )
    assert dep_final.status_code == 201
    final_data = dep_final.json()
    final_contrib_id = final_data['contribution']['id']
    final_tx_id = final_data['contribution']['transaction_id']
    assert final_data['goal']['status'] == 'completed'
    assert final_data['goal']['completed_at'] is not None
    assert final_data['goal']['current_cents'] == 500000
    assert final_data['goal']['remaining_cents'] == 0
    assert final_data['goal']['progress_percent'] == 100.0
    assert Transaction.objects.get(pk=final_tx_id).category_id is None

    # GET detail inclui histórico ordenado com transaction_id e description
    detail_res = api_client.get(
        f'/api/v1/goals/{goal["id"]}',
        headers=headers,
    )
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert len(detail['contributions']) == 5
    assert detail['contributions'][0]['id'] == final_contrib_id
    assert (
        detail['contributions'][0]['transaction_description']
        == 'Aporte objetivo: Fundo de Emergência'
    )

    # 7) DELETE do aporte final -> reabre para active + preserva Transaction!
    del_contrib_res = api_client.delete(
        f'/api/v1/goals/{goal["id"]}/contributions/{final_contrib_id}',
        headers=headers,
    )
    assert del_contrib_res.status_code == 200
    reopened = del_contrib_res.json()
    assert reopened['status'] == 'active'
    assert reopened['completed_at'] is None
    assert reopened['current_cents'] == 350000
    assert reopened['contributions_count'] == 4
    # Transação bancária vinculada permanece intacta!
    assert Transaction.objects.filter(pk=final_tx_id).exists()

    # 8) Apagar uma Transaction vinculada faz SET_NULL no aporte (não apaga!)
    del_tx_res = api_client.delete(
        f'/api/v1/transactions/{tx_expense_id}',
        headers=headers,
    )
    assert del_tx_res.status_code == 204
    contrib_after_tx_del = GoalContribution.objects.get(
        pk=dep_expense.json()['contribution']['id']
    )
    assert contrib_after_tx_del.transaction_id is None

    # 9) POST /status: concluir, arquivar (mantém completed_at) e reativar
    st_done = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/status',
        payload={'status': 'completed'},
        headers=headers,
    )
    assert st_done.status_code == 200
    completed_ts = st_done.json()['completed_at']
    assert st_done.json()['status'] == 'completed'
    assert completed_ts is not None

    st_arch = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/status',
        payload={'status': 'archived'},
        headers=headers,
    )
    assert st_arch.status_code == 200
    assert st_arch.json()['status'] == 'archived'
    assert st_arch.json()['completed_at'] == completed_ts

    st_active = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/status',
        payload={'status': 'active'},
        headers=headers,
    )
    assert st_active.status_code == 200
    assert st_active.json()['status'] == 'active'
    assert st_active.json()['completed_at'] is None


# ---------------------------------------------------------------------------
# 4. PROTECT no ORM vs exclusão atômica de objetivo preservando Transaction
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_goal_delete_respects_protect_and_preserves_linked_transactions(
    api_client,
    json_request,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Protect Goal',
        initial_balance_cents=300000,
    )
    goal_data = _create_goal(
        json_request,
        headers,
        {
            'name': 'Carro Novo',
            'target_cents': 5000000,
            'linked_account_id': acc['id'],
        },
    )
    contrib_res = json_request(
        'post',
        f'/api/v1/goals/{goal_data["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 100000,
            'contribution_date': '2026-06-15',
            'create_transaction': True,
            'account_id': acc['id'],
        },
        headers=headers,
    )
    assert contrib_res.status_code == 201
    linked_tx_id = contrib_res.json()['contribution']['transaction_id']
    assert linked_tx_id is not None

    # ORM direto deve disparar ProtectedError para Goal com aportes e Account
    goal_obj = Goal.objects.get(pk=goal_data['id'])
    with pytest.raises(ProtectedError):
        goal_obj.delete()

    acc_obj = Account.objects.get(pk=acc['id'])
    with pytest.raises(ProtectedError):
        acc_obj.delete()

    # Endpoint DELETE exclui aportes antes do objetivo atomicamente
    del_res = api_client.delete(
        f'/api/v1/goals/{goal_data["id"]}',
        headers=headers,
    )
    assert del_res.status_code == 204
    assert not Goal.objects.filter(pk=goal_data['id']).exists()
    assert not GoalContribution.objects.filter(
        goal_id=goal_data['id']
    ).exists()
    # Transação bancária vinculada continua preservada!
    assert Transaction.objects.filter(pk=linked_tx_id).exists()


# ---------------------------------------------------------------------------
# 5. Integração com Dashboard (goals_summary em 1 única query) e auditoria N+1
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_dashboard_goals_summary_single_query_and_zero_n_plus_one(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
    monkeypatch,
) -> None:
    fixed_today = date(2026, 6, 1)
    monkeypatch.setattr(timezone, 'localdate', lambda: fixed_today)
    headers = profile_headers(default_profile)
    empty_headers = profile_headers(company_profile)

    # Perfil sem objetivos
    dash_empty = api_client.get(
        '/api/v1/dashboard?year=2026&month=6',
        headers=empty_headers,
    )
    assert dash_empty.status_code == 200
    assert dash_empty.json()['goals_summary'] == {
        'active_count': 0,
        'completed_count': 0,
        'total_target_cents': 0,
        'total_current_cents': 0,
        'overall_progress_percent': 0.0,
        'top_goals': [],
    }

    # Criar 6 objetivos ativos + 1 concluído + 1 arquivado + aportes
    created_active: list[dict] = []
    dates = [
        '2026-09-01',
        '2026-07-01',
        '2026-12-01',
        '2026-08-01',
        '2026-10-01',
        None,
    ]
    for idx, tdate in enumerate(dates, start=1):
        g = _create_goal(
            json_request,
            headers,
            {
                'name': f'Objetivo {idx}',
                'target_cents': 100000 * idx,
                'initial_cents': 10000 * idx,
                'target_date': tdate,
            },
        )
        created_active.append(g)
        for c_idx in range(2):
            c_res = json_request(
                'post',
                f'/api/v1/goals/{g["id"]}/contributions',
                payload={
                    'kind': 'deposit',
                    'amount_cents': 5000 * (c_idx + 1),
                    'contribution_date': f'2026-06-0{c_idx + 1}',
                },
                headers=headers,
            )
            assert c_res.status_code == 201

    _create_goal(
        json_request,
        headers,
        {
            'name': 'Objetivo Concluído',
            'target_cents': 200000,
            'initial_cents': 200000,
        },
    )
    g_arch = _create_goal(
        json_request,
        headers,
        {
            'name': 'Objetivo Arquivado',
            'target_cents': 500000,
            'initial_cents': 100000,
        },
    )
    json_request(
        'post',
        f'/api/v1/goals/{g_arch["id"]}/status',
        payload={'status': 'archived'},
        headers=headers,
    )

    # Validar exatamente 1 query em _build_goals_dashboard_summary
    with CaptureQueriesContext(connection) as ctx:
        summary = report_services._build_goals_dashboard_summary(
            profile_id=default_profile.id
        )
    assert len(ctx) == 1, f'Esperada 1 query, executou {len(ctx)}'
    assert summary.active_count == 6
    assert summary.completed_count == 1
    # Somas dos 6 ativos:
    # target = 100k*(1+2+3+4+5+6) = 2.100.000
    # initial = 10k*21 = 210.000; aportes = 6 * (5k + 10k) = 90.000 -> 300.000
    assert summary.total_target_cents == 2100000
    assert summary.total_current_cents == 300000
    assert summary.overall_progress_percent == round(
        (300000 / 2100000) * 100,
        2,
    )
    # top_goals limitado a 5 e ordenado por target_date asc (nulls por último)
    assert len(summary.top_goals) == 5
    assert [g.name for g in summary.top_goals] == [
        'Objetivo 2',
        'Objetivo 4',
        'Objetivo 1',
        'Objetivo 5',
        'Objetivo 3',
    ]

    # Dashboard HTTP endpoint entrega exatamente o mesmo resumo
    dash_res = api_client.get(
        '/api/v1/dashboard?year=2026&month=6',
        headers=headers,
    )
    assert dash_res.status_code == 200
    dash_goals = dash_res.json()['goals_summary']
    assert dash_goals['active_count'] == 6
    assert dash_goals['completed_count'] == 1
    assert dash_goals['total_target_cents'] == 2100000
    assert dash_goals['total_current_cents'] == 300000
    assert len(dash_goals['top_goals']) == 5

    # Auditoria O(1) em GET /api/v1/goals (não escala com nº de metas/aportes)
    with CaptureQueriesContext(connection) as list_ctx:
        list_resp = api_client.get(
            '/api/v1/goals?status=all',
            headers=headers,
        )
    assert list_resp.status_code == 200
    # Auth session/user + resolve_profile_id + 1 query anotada
    assert len(list_ctx) <= 5

    # Auditoria O(1) em GET /api/v1/goals/{id}
    with CaptureQueriesContext(connection) as detail_ctx:
        detail_resp = api_client.get(
            f'/api/v1/goals/{created_active[0]["id"]}',
            headers=headers,
        )
    assert detail_resp.status_code == 200
    assert len(detail_ctx) <= 6


# ---------------------------------------------------------------------------
# 6. Portabilidade de Backup (round-trip JSON + backups legados JSON/SQLite)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_goals_backup_portability_roundtrip_and_legacy_compatibility(
    json_request,
    default_profile,
    profile_headers,
    tmp_path: Path,
) -> None:
    headers = profile_headers(default_profile)
    acc = _create_account(
        json_request,
        headers,
        'Conta Backup Meta',
        initial_balance_cents=400000,
    )
    goal_data = _create_goal(
        json_request,
        headers,
        {
            'name': 'Meta Backup',
            'icon': '🎯',
            'color': '#DF9A26',
            'target_cents': 1000000,
            'initial_cents': 150000,
            'target_date': '2027-01-15',
            'linked_account_id': acc['id'],
            'notes': 'Portabilidade completa',
        },
    )
    c_res = json_request(
        'post',
        f'/api/v1/goals/{goal_data["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 75000,
            'contribution_date': '2026-06-10',
            'notes': 'Aporte portátil',
            'create_transaction': True,
            'account_id': acc['id'],
        },
        headers=headers,
    )
    assert c_res.status_code == 201
    contrib_id = c_res.json()['contribution']['id']
    tx_id = c_res.json()['contribution']['transaction_id']

    # 1) Export + Round-trip completo preserva Goal e GoalContribution
    exported = importer.export_portable_json_payload()
    assert 'goals' in exported['tables']
    assert 'goal_contributions' in exported['tables']
    assert len(exported['tables']['goals']) == 1
    assert len(exported['tables']['goal_contributions']) == 1

    counts = importer.load_portable_payload_into_db(exported)
    assert counts['goals'] == 1
    assert counts['goal_contributions'] == 1

    reloaded_goal = Goal.objects.get(pk=goal_data['id'])
    assert reloaded_goal.name == 'Meta Backup'
    assert reloaded_goal.linked_account_id == acc['id']
    assert reloaded_goal.icon == '🎯'

    reloaded_contrib = GoalContribution.objects.get(pk=contrib_id)
    assert reloaded_contrib.goal_id == goal_data['id']
    assert reloaded_contrib.transaction_id == tx_id
    assert reloaded_contrib.amount_cents == 75000

    # 2) Backup portátil JSON LEGADO (sem chaves goals / goal_contributions)
    legacy_json = {
        'format': importer.PORTABLE_FORMAT,
        'schema_version': importer.PORTABLE_SCHEMA_VERSION,
        'tables': {
            k: v
            for k, v in exported['tables'].items()
            if k not in {'goals', 'goal_contributions'}
        },
    }
    legacy_counts = importer.load_portable_payload_into_db(legacy_json)
    assert legacy_counts['goals'] == 0
    assert legacy_counts['goal_contributions'] == 0
    assert Goal.objects.count() == 0
    assert GoalContribution.objects.count() == 0

    # 3) Backup SQLite LEGADO (sem tabelas goals / goal_contributions)
    legacy_sqlite = tmp_path / 'legacy_without_goals.sqlite3'
    with closing(sqlite3.connect(str(legacy_sqlite))) as conn:
        conn.execute(
            """
            CREATE TABLE profiles (
                id INTEGER PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                icon VARCHAR(40) NOT NULL,
                color VARCHAR(20) NOT NULL,
                is_default BOOLEAN NOT NULL,
                is_archived BOOLEAN NOT NULL,
                preferences_json TEXT NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL
            );
            """
        )
        conn.execute(
            """
            INSERT INTO profiles (
                id, name, icon, color, is_default, is_archived,
                preferences_json, created_at, updated_at
            ) VALUES (
                1, 'Pessoal Legado', 'user', '#2563EB', 1, 0,
                '{}', '2026-01-01T00:00:00+00:00',
                '2026-01-01T00:00:00+00:00'
            );
            """
        )
        conn.commit()

    extracted_legacy = importer.extract_sqlite_to_portable_payload(
        legacy_sqlite
    )
    assert extracted_legacy['tables']['goals'] == []
    assert extracted_legacy['tables']['goal_contributions'] == []
    sqlite_counts = importer.load_portable_payload_into_db(extracted_legacy)
    assert sqlite_counts['profiles'] == 1
    assert sqlite_counts['goals'] == 0
    assert sqlite_counts['goal_contributions'] == 0


# ---------------------------------------------------------------------------
# 7. Admin (list_select_related) e __str__ dos models
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_goals_admin_select_related_and_model_str(default_profile) -> None:
    assert 'profile' in GoalAdmin.list_select_related
    assert 'linked_account' in GoalAdmin.list_select_related
    assert 'goal' in GoalContributionAdmin.list_select_related
    assert 'transaction' in GoalContributionAdmin.list_select_related

    goal = Goal.objects.create(
        profile=default_profile,
        name='Aposentadoria',
        target_cents=10000000,
        status=GoalStatus.ACTIVE,
    )
    contrib = GoalContribution.objects.create(
        goal=goal,
        amount_cents=50000,
        contribution_date=date(2026, 6, 1),
    )
    assert str(goal) == 'Aposentadoria'
    assert 'Aposentadoria' in str(contrib)
    assert '50000' in str(contrib)


@pytest.mark.django_db
def test_goals_negative_balance_guards_and_openapi_contract(
    api_client,
    json_request,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)
    goal = _create_goal(
        json_request,
        headers,
        {
            'name': 'Reserva Guarda',
            'target_cents': 200000,
            'initial_cents': 50000,
        },
    )
    dep = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'deposit',
            'amount_cents': 100000,
            'contribution_date': '2026-06-01',
        },
        headers=headers,
    )
    assert dep.status_code == 201
    dep_id = dep.json()['contribution']['id']

    wd = json_request(
        'post',
        f'/api/v1/goals/{goal["id"]}/contributions',
        payload={
            'kind': 'withdrawal',
            'amount_cents': 120000,
            'contribution_date': '2026-06-02',
        },
        headers=headers,
    )
    assert wd.status_code == 201
    assert wd.json()['goal']['current_cents'] == 30000

    # Deletar o depósito de 100k deixaria saldo 50k - 120k = -70k -> 400
    bad_del = api_client.delete(
        f'/api/v1/goals/{goal["id"]}/contributions/{dep_id}',
        headers=headers,
    )
    assert bad_del.status_code == 400
    assert bad_del.json()['code'] == 'INSUFFICIENT_GOAL_BALANCE'

    # PATCH reduzindo initial_cents abaixo do saldo líquido negativo -> 400
    bad_patch = json_request(
        'patch',
        f'/api/v1/goals/{goal["id"]}',
        payload={'initial_cents': 10000},
        headers=headers,
    )
    assert bad_patch.status_code == 400
    assert bad_patch.json()['code'] == 'INSUFFICIENT_GOAL_BALANCE'

    # OpenAPI expõe todas as rotas /api/v1/goals e DashboardOut.goals_summary
    openapi = api_client.get('/api/v1/openapi.json').json()
    paths = openapi['paths']
    for expected in (
        '/api/v1/goals',
        '/api/v1/goals/{goal_id}',
        '/api/v1/goals/{goal_id}/status',
        '/api/v1/goals/{goal_id}/contributions',
        '/api/v1/goals/{goal_id}/contributions/{contribution_id}',
    ):
        assert expected in paths, f'Rota ausente no OpenAPI: {expected}'

    dash_props = openapi['components']['schemas']['DashboardOut']['properties']
    assert 'goals_summary' in dash_props
