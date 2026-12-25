from __future__ import annotations

from datetime import date, timedelta

import pytest
from apps.loans.models import Loan, LoanDirection, LoanPayment
from apps.notes.admin import FinancialNoteAdmin
from apps.notes.models import FinancialNote
from django.core.management import call_command
from django.db import connection
from django.db.models.deletion import ProtectedError
from django.test.utils import CaptureQueriesContext
from django.utils import timezone


def _create_note(
    json_request,
    headers: dict[str, str],
    payload: dict,
) -> dict:
    res = json_request(
        'post',
        '/api/v1/notes',
        payload=payload,
        headers=headers,
    )
    assert res.status_code == 201, res.json()
    return res.json()


@pytest.mark.django_db
def test_notes_crud_search_pin_archive_reminder_and_isolation(
    api_client,
    anon_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
) -> None:
    assert anon_client.get('/api/v1/notes').status_code == 401

    headers = profile_headers(default_profile)
    other_headers = profile_headers(company_profile)

    # Validações 400 na criação
    for bad_payload, expected_code in (
        ({'title': '   '}, 'INVALID_NOTE_TITLE'),
        ({'title': 'A' * 141}, 'INVALID_NOTE_TITLE'),
        (
            {'title': 'Cor longa', 'color': '#' + 'F' * 25},
            'INVALID_NOTE_COLOR',
        ),
    ):
        bad_res = json_request(
            'post',
            '/api/v1/notes',
            payload=bad_payload,
            headers=headers,
        )
        assert bad_res.status_code == 400
        assert bad_res.json()['code'] == expected_code

    # Criar notas com defaults e completas
    n1 = _create_note(
        json_request,
        headers,
        {
            'title': 'Renovar seguro auto',
            'content': 'Cotar Porto Seguro e Azul até sexta.',
            'reminder_date': '2026-08-15',
        },
    )
    assert n1['color'] == '#3B82F6'
    assert n1['is_pinned'] is False
    assert n1['is_archived'] is False
    assert n1['reminder_date'] == '2026-08-15'

    n2 = _create_note(
        json_request,
        headers,
        {
            'title': 'Metas 2º semestre',
            'content': 'Quitar financiamento e reforçar reserva CDI.',
            'color': '#10B981',
            'is_pinned': True,
        },
    )
    assert n2['is_pinned'] is True
    assert n2['color'] == '#10B981'

    n3 = _create_note(
        json_request,
        headers,
        {
            'title': 'Checklist IRPF',
            'content': 'Separar informes de rendimentos bancários.',
            'color': '#F59E0B',
        },
    )

    # Nota em outro perfil (isolamento)
    company_note = _create_note(
        json_request,
        other_headers,
        {
            'title': 'Fluxo caixa PJ',
            'content': 'Emitir NF-e dia 05.',
            'is_pinned': True,
        },
    )

    # Garantir updated_at distinto para validar ordenação determinística
    now = timezone.now()
    FinancialNote.objects.filter(pk=n1['id']).update(
        updated_at=now - timedelta(minutes=10)
    )
    FinancialNote.objects.filter(pk=n2['id']).update(
        updated_at=now - timedelta(minutes=20)
    )
    FinancialNote.objects.filter(pk=n3['id']).update(updated_at=now)

    # Listagem default: fixadas primeiro (n2), depois mais recente (n3, n1)
    list_res = api_client.get('/api/v1/notes', headers=headers)
    assert list_res.status_code == 200
    list_data = list_res.json()
    assert [item['id'] for item in list_data['items']] == [
        n2['id'],
        n3['id'],
        n1['id'],
    ]
    assert list_data['summary'] == {
        'active_count': 3,
        'pinned_count': 1,
        'archived_count': 0,
    }

    # Filtro only_pinned=true
    pinned_res = api_client.get(
        '/api/v1/notes?only_pinned=true',
        headers=headers,
    ).json()
    assert [item['id'] for item in pinned_res['items']] == [n2['id']]

    # Busca no título e no conteúdo (case-insensitive)
    search_title = api_client.get(
        '/api/v1/notes?search=IRPF',
        headers=headers,
    ).json()
    assert [item['id'] for item in search_title['items']] == [n3['id']]

    search_content = api_client.get(
        '/api/v1/notes?search=porto seguro',
        headers=headers,
    ).json()
    assert [item['id'] for item in search_content['items']] == [n1['id']]

    # GET detalhe + isolamento de perfil
    detail_res = api_client.get(f'/api/v1/notes/{n1["id"]}', headers=headers)
    assert detail_res.status_code == 200
    assert detail_res.json()['title'] == 'Renovar seguro auto'

    assert (
        api_client.get(
            f'/api/v1/notes/{company_note["id"]}',
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        json_request(
            'patch',
            f'/api/v1/notes/{company_note["id"]}',
            payload={'title': 'Alterado'},
            headers=headers,
        ).status_code
        == 404
    )
    assert (
        api_client.delete(
            f'/api/v1/notes/{company_note["id"]}',
            headers=headers,
        ).status_code
        == 404
    )

    # PATCH + clear_reminder_date e validações 400
    bad_patch_color = json_request(
        'patch',
        f'/api/v1/notes/{n1["id"]}',
        payload={'color': '   '},
        headers=headers,
    )
    assert bad_patch_color.status_code == 400
    assert bad_patch_color.json()['code'] == 'INVALID_NOTE_COLOR'

    bad_patch_title = json_request(
        'patch',
        f'/api/v1/notes/{n1["id"]}',
        payload={'title': ''},
        headers=headers,
    )
    assert bad_patch_title.status_code == 400
    assert bad_patch_title.json()['code'] == 'INVALID_NOTE_TITLE'

    patch_res = json_request(
        'patch',
        f'/api/v1/notes/{n1["id"]}',
        payload={
            'title': 'Seguro auto renovado',
            'content': 'Fechado com desconto.',
            'color': '#8B5CF6',
            'clear_reminder_date': True,
        },
        headers=headers,
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched['title'] == 'Seguro auto renovado'
    assert patched['content'] == 'Fechado com desconto.'
    assert patched['color'] == '#8B5CF6'
    assert patched['reminder_date'] is None

    # Re-definir reminder_date
    set_rem_res = json_request(
        'patch',
        f'/api/v1/notes/{n1["id"]}',
        payload={'reminder_date': '2027-08-15'},
        headers=headers,
    )
    assert set_rem_res.status_code == 200
    assert set_rem_res.json()['reminder_date'] == '2027-08-15'

    # Toggle pin sem body (JSON vazio), com {} e explícito
    toggle_pin_1 = api_client.post(
        f'/api/v1/notes/{n1["id"]}/pin',
        content_type='application/json',
        headers=headers,
    )
    assert toggle_pin_1.status_code == 200
    assert toggle_pin_1.json()['is_pinned'] is True

    toggle_pin_2 = json_request(
        'post',
        f'/api/v1/notes/{n1["id"]}/pin',
        payload={},
        headers=headers,
    )
    assert toggle_pin_2.status_code == 200
    assert toggle_pin_2.json()['is_pinned'] is False

    explicit_pin = json_request(
        'post',
        f'/api/v1/notes/{n1["id"]}/pin',
        payload={'is_pinned': True},
        headers=headers,
    )
    assert explicit_pin.status_code == 200
    assert explicit_pin.json()['is_pinned'] is True

    # Toggle archive e include_archived
    arch_res = api_client.post(
        f'/api/v1/notes/{n2["id"]}/archive',
        content_type='application/json',
        headers=headers,
    )
    assert arch_res.status_code == 200
    assert arch_res.json()['is_archived'] is True

    active_list = api_client.get('/api/v1/notes', headers=headers).json()
    assert [i['id'] for i in active_list['items']] == [n1['id'], n3['id']]
    assert active_list['summary'] == {
        'active_count': 2,
        'pinned_count': 1,
        'archived_count': 1,
    }

    with_arch = api_client.get(
        '/api/v1/notes?include_archived=true',
        headers=headers,
    ).json()
    assert len(with_arch['items']) == 3

    # Desarquivar explicitamente
    unarch_res = json_request(
        'post',
        f'/api/v1/notes/{n2["id"]}/archive',
        payload={'is_archived': False},
        headers=headers,
    )
    assert unarch_res.status_code == 200
    assert unarch_res.json()['is_archived'] is False

    # DELETE
    del_res = api_client.delete(
        f'/api/v1/notes/{n3["id"]}',
        headers=headers,
    )
    assert del_res.status_code == 204
    assert not FinancialNote.objects.filter(pk=n3['id']).exists()


@pytest.mark.django_db
def test_notes_protect_zero_n_plus_one_admin_and_seed_clear(
    api_client,
    default_profile,
    profile_headers,
) -> None:
    headers = profile_headers(default_profile)

    for idx in range(6):
        FinancialNote.objects.create(
            profile=default_profile,
            title=f'Nota {idx}',
            content=f'Conteúdo {idx}',
            is_pinned=(idx % 2 == 0),
        )

    with CaptureQueriesContext(connection) as ctx:
        res = api_client.get('/api/v1/notes', headers=headers)
    assert res.status_code == 200
    assert len(res.json()['items']) == 6
    assert len(ctx) <= 5

    sample = FinancialNote.objects.first()
    assert sample is not None
    assert str(sample) == sample.title
    assert 'profile' in FinancialNoteAdmin.list_select_related

    # PROTECT impede deletar Profile com notas existentes
    with pytest.raises(ProtectedError):
        default_profile.delete()

    # seed_demo --clear limpa Loan, LoanPayment e FinancialNote sem erro
    loan = Loan.objects.create(
        profile=default_profile,
        direction=LoanDirection.LENT,
        counterparty_name='Teste Seed Clear',
        principal_cents=50000,
        total_expected_cents=50000,
        start_date=date(2026, 6, 1),
    )
    LoanPayment.objects.create(
        loan=loan,
        amount_cents=10000,
        payment_date=date(2026, 6, 5),
    )
    call_command(
        'seed_demo',
        '--profile',
        default_profile.name,
        '--count',
        '0',
        '--clear',
    )
    assert not FinancialNote.objects.filter(profile=default_profile).exists()
    assert not Loan.objects.filter(profile=default_profile).exists()
    assert not LoanPayment.objects.filter(
        loan__profile=default_profile
    ).exists()
