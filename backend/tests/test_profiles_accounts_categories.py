import sqlite3
from pathlib import Path
from types import SimpleNamespace

import pytest
from apps.accounts.models import Account
from apps.categories.models import Category, Tag
from apps.categories.seed import (
    DEFAULT_CATEGORIES,
    seed_default_categories_for_profile,
)
from apps.profiles.models import Profile
from apps.profiles.services import ensure_default_profile
from core.db_signals import configure_sqlite_pragmas
from django.core.exceptions import ValidationError
from django.db import connection
from django.test.utils import CaptureQueriesContext

# ---------------------------------------------------------------------------
# 1. Health & SQLite Pragmas
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_health_endpoint_and_sqlite_pragmas(api_client, default_profile):
    # Arrange / Act
    response = api_client.get('/api/v1/health')

    with connection.cursor() as cursor:
        cursor.execute('PRAGMA foreign_keys;')
        fk_pragma = cursor.fetchone()[0]
        cursor.execute('PRAGMA journal_mode;')
        journal_mode = str(cursor.fetchone()[0]).lower()

    # Assert
    assert response.status_code == 200
    body = response.json()
    assert body['status'] == 'ok'
    assert body['foreign_keys'] is True
    assert body['db_journal_mode'] in ('wal', 'memory')
    assert body['default_profile_id'] == default_profile.id
    assert body['app_version'] == '0.1.0'
    assert fk_pragma == 1
    assert journal_mode in ('wal', 'memory')


def test_configure_sqlite_pragmas_enables_wal_on_file_db(tmp_path: Path):
    # Arrange
    db_file = tmp_path / 'test.sqlite3'
    raw_conn = sqlite3.connect(db_file)

    class _CursorCtx:
        def __init__(self, conn: sqlite3.Connection) -> None:
            self._cursor = conn.cursor()

        def __enter__(self) -> sqlite3.Cursor:
            return self._cursor

        def __exit__(self, exc_type, exc, tb) -> None:
            self._cursor.close()

    fake_connection = SimpleNamespace(
        vendor='sqlite',
        cursor=lambda: _CursorCtx(raw_conn),
    )

    try:
        # Act
        configure_sqlite_pragmas(sender=None, connection=fake_connection)
        cur = raw_conn.cursor()
        cur.execute('PRAGMA journal_mode;')
        journal_mode = str(cur.fetchone()[0]).lower()
        cur.execute('PRAGMA foreign_keys;')
        foreign_keys = cur.fetchone()[0]
        cur.execute('PRAGMA synchronous;')
        synchronous = cur.fetchone()[0]
        cur.execute('PRAGMA busy_timeout;')
        busy_timeout = cur.fetchone()[0]

        # Assert
        assert journal_mode == 'wal'
        assert foreign_keys == 1
        assert synchronous == 1  # NORMAL
        assert busy_timeout == 5000
    finally:
        raw_conn.close()


def test_configure_sqlite_pragmas_ignores_non_sqlite_vendor():
    # Arrange
    called = False

    def _unexpected_cursor():
        nonlocal called
        called = True
        raise AssertionError('cursor should not be called for non-sqlite')

    fake_connection = SimpleNamespace(
        vendor='postgresql',
        cursor=_unexpected_cursor,
    )

    # Act
    configure_sqlite_pragmas(sender=None, connection=fake_connection)

    # Assert
    assert called is False


# ---------------------------------------------------------------------------
# 2. Profiles (/api/v1/profiles)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_profiles_seed_and_crud_flow(api_client, json_request):
    # Arrange: migration seed already created "Pessoal"
    list_res = api_client.get('/api/v1/profiles')
    assert list_res.status_code == 200
    initial_profiles = list_res.json()
    assert len(initial_profiles) == 1
    personal = initial_profiles[0]
    assert personal['name'] == 'Pessoal'
    assert personal['is_default'] is True
    assert personal['is_archived'] is False

    # Act: create second profile "Empresa" as default
    create_res = json_request(
        'post',
        '/api/v1/profiles',
        payload={
            'name': 'Empresa',
            'icon': 'building',
            'color': '#10B981',
            'is_default': True,
        },
    )

    # Assert: "Empresa" is default and "Pessoal" was unmarked
    assert create_res.status_code == 201
    company = create_res.json()
    assert company['name'] == 'Empresa'
    assert company['is_default'] is True
    assert Profile.objects.get(pk=personal['id']).is_default is False
    assert str(Profile.objects.get(pk=company['id'])) == 'Empresa'

    # Act: update name, color and icon
    patch_res = json_request(
        'patch',
        f'/api/v1/profiles/{company["id"]}',
        payload={
            'name': 'Empresa LTDA',
            'icon': 'briefcase',
            'color': '#059669',
        },
    )

    # Assert
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated['name'] == 'Empresa LTDA'
    assert updated['icon'] == 'briefcase'
    assert updated['color'] == '#059669'

    # Act: unset default on "Empresa LTDA" promotes fallback "Pessoal"
    unset_default_res = json_request(
        'patch',
        f'/api/v1/profiles/{company["id"]}',
        payload={'is_default': False},
    )
    assert unset_default_res.status_code == 200
    assert unset_default_res.json()['is_default'] is False
    assert Profile.objects.get(pk=personal['id']).is_default is True

    # Act: archive "Empresa LTDA"
    archive_res = api_client.post(f'/api/v1/profiles/{company["id"]}/archive')
    assert archive_res.status_code == 200
    assert archive_res.json()['is_archived'] is True

    # Assert: hidden by default, shown with include_archived=true
    active_list = api_client.get('/api/v1/profiles').json()
    assert [p['id'] for p in active_list] == [personal['id']]
    all_list = api_client.get('/api/v1/profiles?include_archived=true').json()
    assert len(all_list) == 2

    # Act: trying to set archived profile as default fails
    archived_default_res = json_request(
        'patch',
        f'/api/v1/profiles/{company["id"]}',
        payload={'is_default': True},
    )
    assert archived_default_res.status_code == 400
    assert archived_default_res.json()['code'] == 'ARCHIVED_PROFILE_DEFAULT'

    # Act: unarchive "Empresa LTDA"
    unarchive_res = api_client.post(
        f'/api/v1/profiles/{company["id"]}/archive'
    )
    assert unarchive_res.status_code == 200
    assert unarchive_res.json()['is_archived'] is False


@pytest.mark.django_db
def test_profiles_archive_last_active_returns_400(api_client, default_profile):
    # Arrange: only default_profile is active
    # Act
    response = api_client.post(
        f'/api/v1/profiles/{default_profile.id}/archive'
    )

    # Assert
    assert response.status_code == 400
    body = response.json()
    assert body['code'] == 'LAST_ACTIVE_PROFILE'


@pytest.mark.django_db
def test_profiles_archive_default_promotes_remaining_profile(
    api_client,
    default_profile,
    company_profile,
):
    # Arrange: default_profile is default, company_profile is active
    # Act
    response = api_client.post(
        f'/api/v1/profiles/{default_profile.id}/archive'
    )

    # Assert
    assert response.status_code == 200
    assert response.json()['is_archived'] is True
    assert response.json()['is_default'] is False
    company_profile.refresh_from_db()
    assert company_profile.is_default is True


@pytest.mark.django_db
def test_profiles_duplicate_name_and_validation_errors(
    api_client,
    json_request,
    default_profile,
    company_profile,
):
    # Arrange / Act: duplicate name on POST (case-insensitive)
    dup_create = json_request(
        'post',
        '/api/v1/profiles',
        payload={'name': 'pessoal'},
    )
    # Assert
    assert dup_create.status_code == 409
    assert dup_create.json()['code'] == 'DUPLICATE_PROFILE_NAME'

    # Act: duplicate name on PATCH
    dup_patch = json_request(
        'patch',
        f'/api/v1/profiles/{company_profile.id}',
        payload={'name': 'Pessoal'},
    )
    assert dup_patch.status_code == 409
    assert dup_patch.json()['code'] == 'DUPLICATE_PROFILE_NAME'

    # Act: whitespace-only name on POST / PATCH
    blank_create = json_request(
        'post',
        '/api/v1/profiles',
        payload={'name': '   '},
    )
    assert blank_create.status_code == 400
    assert blank_create.json()['code'] == 'INVALID_PROFILE_NAME'

    blank_icon = json_request(
        'patch',
        f'/api/v1/profiles/{company_profile.id}',
        payload={'icon': '   '},
    )
    assert blank_icon.status_code == 400
    assert blank_icon.json()['code'] == 'INVALID_PROFILE_ICON'

    blank_color = json_request(
        'patch',
        f'/api/v1/profiles/{company_profile.id}',
        payload={'color': '   '},
    )
    assert blank_color.status_code == 400
    assert blank_color.json()['code'] == 'INVALID_PROFILE_COLOR'

    # Act: non-existent profile returns 404
    not_found = api_client.post('/api/v1/profiles/999999/archive')
    assert not_found.status_code == 404
    assert not_found.json()['code'] == 'PROFILE_NOT_FOUND'


@pytest.mark.django_db
def test_ensure_default_profile_service_fallbacks():
    # Arrange: existing default returns itself
    seeded = ensure_default_profile()
    assert seeded.name == 'Pessoal'
    assert seeded.is_default is True

    # Act: archive "Pessoal" directly and ensure_default_profile restores it
    Profile.objects.filter(pk=seeded.id).update(
        is_archived=True,
        is_default=False,
    )
    restored = ensure_default_profile()
    assert restored.id == seeded.id
    assert restored.is_archived is False
    assert restored.is_default is True

    # Act: promote first active when none is marked default
    Profile.objects.filter(pk=seeded.id).update(is_default=False)
    promoted = ensure_default_profile()
    assert promoted.id == seeded.id
    assert promoted.is_default is True


@pytest.mark.django_db
def test_profile_context_resolution_headers_and_query_param(
    api_client,
    default_profile,
    company_profile,
):
    # Arrange: invalid header value
    bad_header = api_client.get(
        '/api/v1/accounts',
        headers={'X-Profile-Id': 'invalid'},
    )
    assert bad_header.status_code == 400
    assert bad_header.json()['code'] == 'INVALID_PROFILE_HEADER'

    # Act: non-existent header profile
    missing_header = api_client.get(
        '/api/v1/accounts',
        headers={'X-Profile-Id': '999999'},
    )
    assert missing_header.status_code == 404
    assert missing_header.json()['code'] == 'PROFILE_NOT_FOUND'

    # Act: query param profile_id works and rejects missing profile
    ok_param = api_client.get(
        f'/api/v1/accounts?profile_id={company_profile.id}'
    )
    assert ok_param.status_code == 200

    missing_param = api_client.get('/api/v1/accounts?profile_id=999999')
    assert missing_param.status_code == 404
    assert missing_param.json()['code'] == 'PROFILE_NOT_FOUND'


# ---------------------------------------------------------------------------
# 3. Accounts (/api/v1/accounts)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_accounts_crud_negative_balance_and_include_in_balance_totals(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)

    # Act: create 3 accounts (positive included, excluded, and negative)
    acc1_res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': 'Conta Nubank',
            'account_type': 'checking',
            'institution': 'Nubank',
            'icon': 'landmark',
            'color': '#7C3AED',
            'initial_balance_cents': 100000,
            'include_in_balance': True,
            'is_default': True,
        },
        headers=headers,
    )
    acc2_res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': 'Reserva CDB',
            'account_type': 'investment',
            'institution': 'Inter',
            'initial_balance_cents': 50000,
            'include_in_balance': False,
            'is_default': False,
        },
        headers=headers,
    )

    # Assert: creation 201 and totals with include_in_balance split
    assert acc1_res.status_code == 201
    assert acc2_res.status_code == 201
    acc1 = acc1_res.json()
    acc2 = acc2_res.json()
    assert acc1['current_balance_cents'] == 100000
    assert acc1['opening_balance_cents'] == 100000
    assert acc1['projected_balance_cents'] == 100000
    assert str(Account.objects.get(pk=acc1['id'])) == 'Conta Nubank'

    list_res = api_client.get('/api/v1/accounts', headers=headers)
    assert list_res.status_code == 200
    list_body = list_res.json()
    assert len(list_body['items']) == 2
    assert list_body['totals']['current_balance_cents'] == 100000
    assert list_body['totals']['projected_balance_cents'] == 100000
    assert list_body['totals']['all_accounts_balance_cents'] == 150000

    # Act: create account with negative initial balance (-79462)
    neg_res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': 'Cheque Especial',
            'account_type': 'checking',
            'institution': 'Itaú',
            'initial_balance_cents': -79462,
            'include_in_balance': True,
            'is_default': False,
        },
        headers=headers,
    )
    assert neg_res.status_code == 201
    neg_acc = neg_res.json()
    assert neg_acc['initial_balance_cents'] == -79462
    assert neg_acc['current_balance_cents'] == -79462

    # Act: GET single account detail
    detail_res = api_client.get(
        f'/api/v1/accounts/{neg_acc["id"]}?year=2026&month=1',
        headers=headers,
    )
    assert detail_res.status_code == 200
    assert detail_res.json()['initial_balance_cents'] == -79462

    # Act: PATCH account (name, balance, include_in_balance, is_default)
    patch_res = json_request(
        'patch',
        f'/api/v1/accounts/{neg_acc["id"]}',
        payload={
            'name': 'Conta Itaú',
            'account_type': 'savings',
            'institution': 'Itaú Unibanco',
            'icon': 'wallet',
            'color': '#F97316',
            'initial_balance_cents': -50000,
            'include_in_balance': True,
            'is_default': True,
        },
        headers=headers,
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched['name'] == 'Conta Itaú'
    assert patched['initial_balance_cents'] == -50000
    assert patched['is_default'] is True

    # Assert: previous default account was unmarked in same profile
    assert Account.objects.get(pk=acc1['id']).is_default is False

    # Act: search by name and by institution
    search_name = api_client.get(
        '/api/v1/accounts?search=Nubank',
        headers=headers,
    ).json()
    assert [item['id'] for item in search_name['items']] == [acc1['id']]

    search_inst = api_client.get(
        '/api/v1/accounts?search=Inter',
        headers=headers,
    ).json()
    assert [item['id'] for item in search_inst['items']] == [acc2['id']]

    # Act: archive account (unmarks is_default)
    archive_res = api_client.post(
        f'/api/v1/accounts/{neg_acc["id"]}/archive',
        headers=headers,
    )
    assert archive_res.status_code == 200
    assert archive_res.json()['is_archived'] is True
    assert archive_res.json()['is_default'] is False

    # Assert: archived hidden unless include_archived=true
    active_ids = [
        item['id']
        for item in api_client.get('/api/v1/accounts', headers=headers).json()[
            'items'
        ]
    ]
    assert neg_acc['id'] not in active_ids

    all_ids = [
        item['id']
        for item in api_client.get(
            '/api/v1/accounts?include_archived=true',
            headers=headers,
        ).json()['items']
    ]
    assert neg_acc['id'] in all_ids


@pytest.mark.django_db
def test_accounts_default_flag_and_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    personal_headers = profile_headers(default_profile)
    company_headers = profile_headers(company_profile)

    # Act: create default account in personal profile
    p1 = json_request(
        'post',
        '/api/v1/accounts',
        payload={'name': 'Carteira', 'is_default': True},
        headers=personal_headers,
    ).json()
    p2 = json_request(
        'post',
        '/api/v1/accounts',
        payload={'name': 'Conta Principal', 'is_default': True},
        headers=personal_headers,
    ).json()

    # Create account with same name in company profile
    c1_res = json_request(
        'post',
        '/api/v1/accounts',
        payload={
            'name': 'Conta Principal',
            'initial_balance_cents': 250000,
            'is_default': True,
        },
        headers=company_headers,
    )

    # Assert: p1 unmarked, p2 default in personal, c1 created in company
    assert c1_res.status_code == 201
    c1 = c1_res.json()
    assert Account.objects.get(pk=p1['id']).is_default is False
    assert Account.objects.get(pk=p2['id']).is_default is True
    assert Account.objects.get(pk=c1['id']).is_default is True

    # Assert: strict isolation in list and detail endpoints
    personal_list = api_client.get(
        '/api/v1/accounts',
        headers=personal_headers,
    ).json()
    personal_ids = [item['id'] for item in personal_list['items']]
    assert c1['id'] not in personal_ids
    assert set(personal_ids) == {p1['id'], p2['id']}

    cross_get = api_client.get(
        f'/api/v1/accounts/{c1["id"]}',
        headers=personal_headers,
    )
    assert cross_get.status_code == 404
    assert cross_get.json()['code'] == 'ACCOUNT_NOT_FOUND'

    cross_patch = json_request(
        'patch',
        f'/api/v1/accounts/{c1["id"]}',
        payload={'name': 'Invasão'},
        headers=personal_headers,
    )
    assert cross_patch.status_code == 404

    cross_archive = api_client.post(
        f'/api/v1/accounts/{c1["id"]}/archive',
        headers=personal_headers,
    )
    assert cross_archive.status_code == 404


@pytest.mark.django_db
def test_accounts_validation_and_error_cases(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    created = json_request(
        'post',
        '/api/v1/accounts',
        payload={'name': 'Conta A'},
        headers=headers,
    ).json()
    other = json_request(
        'post',
        '/api/v1/accounts',
        payload={'name': 'Conta B'},
        headers=headers,
    ).json()

    # Act / Assert: duplicate name returns 409
    dup_create = json_request(
        'post',
        '/api/v1/accounts',
        payload={'name': 'conta a'},
        headers=headers,
    )
    assert dup_create.status_code == 409
    assert dup_create.json()['code'] == 'DUPLICATE_ACCOUNT_NAME'

    dup_patch = json_request(
        'patch',
        f'/api/v1/accounts/{other["id"]}',
        payload={'name': 'Conta A'},
        headers=headers,
    )
    assert dup_patch.status_code == 409

    # Act / Assert: invalid period returns 400
    invalid_period = api_client.get(
        '/api/v1/accounts?year=1999&month=13',
        headers=headers,
    )
    assert invalid_period.status_code == 400
    assert invalid_period.json()['code'] == 'INVALID_PERIOD'

    # Act / Assert: whitespace name / icon / color return 400
    blank_name = json_request(
        'post',
        '/api/v1/accounts',
        payload={'name': '   '},
        headers=headers,
    )
    assert blank_name.status_code == 400
    assert blank_name.json()['code'] == 'INVALID_ACCOUNT_NAME'

    blank_icon = json_request(
        'patch',
        f'/api/v1/accounts/{created["id"]}',
        payload={'icon': '  '},
        headers=headers,
    )
    assert blank_icon.status_code == 400
    assert blank_icon.json()['code'] == 'INVALID_ACCOUNT_ICON'

    blank_color = json_request(
        'patch',
        f'/api/v1/accounts/{created["id"]}',
        payload={'color': '  '},
        headers=headers,
    )
    assert blank_color.status_code == 400
    assert blank_color.json()['code'] == 'INVALID_ACCOUNT_COLOR'

    # Act / Assert: setting archived account as default returns 400
    api_client.post(
        f'/api/v1/accounts/{created["id"]}/archive',
        headers=headers,
    )
    archived_default = json_request(
        'patch',
        f'/api/v1/accounts/{created["id"]}',
        payload={'is_default': True},
        headers=headers,
    )
    assert archived_default.status_code == 400
    assert archived_default.json()['code'] == 'ARCHIVED_ACCOUNT_DEFAULT'


# ---------------------------------------------------------------------------
# 4. Categories & Subcategories (/api/v1/categories)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_categories_seed_tree_and_no_n_plus_one(
    api_client,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)
    expected_roots = len(DEFAULT_CATEGORIES)

    # Act: fetch full tree while counting SQL queries
    with CaptureQueriesContext(connection) as queries:
        response = api_client.get('/api/v1/categories', headers=headers)

    # Assert: seeded BR categories in structured tree with O(1) queries
    assert response.status_code == 200
    tree = response.json()
    assert len(tree) == expected_roots
    # 1 query to validate profile header + 1 query to fetch all categories
    # (+ 2 fixed queries from Django session/user authentication middleware)
    domain_queries = [
        q
        for q in queries
        if 'django_session' not in q['sql'] and 'auth_user' not in q['sql']
    ]
    assert len(domain_queries) <= 2
    assert len(queries) <= 4

    by_name_type = {(c['name'], c['type']): c for c in tree}
    assert ('Alimentação', 'expense') in by_name_type
    food_subs = {
        sub['name']
        for sub in by_name_type[('Alimentação', 'expense')]['subcategories']
    }
    assert food_subs == {'Mercado', 'Delivery', 'Restaurante'}
    assert ('Salário', 'income') in by_name_type

    # Act: filter by type
    income_res = api_client.get(
        '/api/v1/categories?type=income',
        headers=headers,
    )
    assert income_res.status_code == 200
    income_tree = income_res.json()
    assert len(income_tree) > 0
    assert all(cat['type'] == 'income' for cat in income_tree)

    # Act: verify idempotent seed helper on same profile
    seeded_again = seed_default_categories_for_profile(default_profile.id)
    assert (
        len(seeded_again)
        == Category.objects.filter(profile=default_profile).count()
    )


@pytest.mark.django_db
def test_categories_hierarchy_depth_type_cascade_archive_and_protected_delete(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)

    # Act: create root category + child subcategory
    root_res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Assinaturas',
            'type': 'expense',
            'icon': 'repeat',
            'color': '#2563EB',
        },
        headers=headers,
    )
    assert root_res.status_code == 201
    root = root_res.json()
    assert root['parent_id'] is None
    assert str(Category.objects.get(pk=root['id'])) == 'Assinaturas'

    sub_res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Streaming',
            'type': 'expense',
            'parent_id': root['id'],
            'icon': 'tv',
            'color': '#1D4ED8',
        },
        headers=headers,
    )
    assert sub_res.status_code == 201
    sub = sub_res.json()
    assert sub['parent_id'] == root['id']

    # Assert: tree contains root with subcategory and query count stays O(1)
    with CaptureQueriesContext(connection) as queries:
        tree_res = api_client.get(
            '/api/v1/categories?type=expense',
            headers=headers,
        )
    assert tree_res.status_code == 200
    domain_queries = [
        q
        for q in queries
        if 'django_session' not in q['sql'] and 'auth_user' not in q['sql']
    ]
    assert len(domain_queries) <= 2
    assert len(queries) <= 4
    root_node = next(c for c in tree_res.json() if c['id'] == root['id'])
    assert [s['id'] for s in root_node['subcategories']] == [sub['id']]

    # Act / Assert: level 3 subcategory returns 400 MAX_CATEGORY_DEPTH
    depth_res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Netflix 4K',
            'type': 'expense',
            'parent_id': sub['id'],
        },
        headers=headers,
    )
    assert depth_res.status_code == 400
    assert depth_res.json()['code'] == 'MAX_CATEGORY_DEPTH'

    # Act / Assert: mismatched type returns 400 CATEGORY_TYPE_MISMATCH
    mismatch_res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Reembolso Streaming',
            'type': 'income',
            'parent_id': root['id'],
        },
        headers=headers,
    )
    assert mismatch_res.status_code == 400
    assert mismatch_res.json()['code'] == 'CATEGORY_TYPE_MISMATCH'

    # Act / Assert: PATCH category & duplicate name returns 409
    patch_res = json_request(
        'patch',
        f'/api/v1/categories/{sub["id"]}',
        payload={'name': 'Streaming Vídeo', 'color': '#3B82F6'},
        headers=headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()['name'] == 'Streaming Vídeo'

    dup_sub = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Streaming Vídeo',
            'type': 'expense',
            'parent_id': root['id'],
        },
        headers=headers,
    )
    assert dup_sub.status_code == 409
    assert dup_sub.json()['code'] == 'DUPLICATE_CATEGORY'

    # Act: archive parent cascades to subcategories
    archive_parent = api_client.post(
        f'/api/v1/categories/{root["id"]}/archive',
        content_type='application/json',
        headers=headers,
    )
    assert archive_parent.status_code == 200
    archived_payload = archive_parent.json()
    assert archived_payload['is_archived'] is True
    assert archived_payload['subcategories'][0]['is_archived'] is True

    # Act / Assert: creating subcategory under archived parent returns 400
    sub_on_archived = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Música',
            'type': 'expense',
            'parent_id': root['id'],
        },
        headers=headers,
    )
    assert sub_on_archived.status_code == 400
    assert sub_on_archived.json()['code'] == 'PARENT_CATEGORY_ARCHIVED'

    # Act / Assert: unarchiving child while parent is archived returns 400
    unarchive_sub_fail = api_client.post(
        f'/api/v1/categories/{sub["id"]}/archive',
        content_type='application/json',
        headers=headers,
    )
    assert unarchive_sub_fail.status_code == 400
    assert unarchive_sub_fail.json()['code'] == 'PARENT_CATEGORY_ARCHIVED'

    # Act: unarchive parent explicitly, then unarchive child
    unarchive_parent = json_request(
        'post',
        f'/api/v1/categories/{root["id"]}/archive',
        payload={'is_archived': False},
        headers=headers,
    )
    assert unarchive_parent.status_code == 200
    assert unarchive_parent.json()['is_archived'] is False

    unarchive_sub_ok = api_client.post(
        f'/api/v1/categories/{sub["id"]}/archive',
        content_type='application/json',
        headers=headers,
    )
    assert unarchive_sub_ok.status_code == 200
    assert unarchive_sub_ok.json()['is_archived'] is False

    # Act / Assert: DELETE parent with child returns 409 PROTECTED_DELETE
    del_parent_fail = api_client.delete(
        f'/api/v1/categories/{root["id"]}',
        headers=headers,
    )
    assert del_parent_fail.status_code == 409
    assert del_parent_fail.json()['code'] == 'PROTECTED_DELETE'

    # Act / Assert: DELETE leaf returns 204, then parent returns 204
    del_sub_ok = api_client.delete(
        f'/api/v1/categories/{sub["id"]}',
        headers=headers,
    )
    assert del_sub_ok.status_code == 204
    assert not Category.objects.filter(pk=sub['id']).exists()

    del_parent_ok = api_client.delete(
        f'/api/v1/categories/{root["id"]}',
        headers=headers,
    )
    assert del_parent_ok.status_code == 204
    assert not Category.objects.filter(pk=root['id']).exists()


@pytest.mark.django_db
def test_categories_profile_isolation_and_model_clean(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    personal_headers = profile_headers(default_profile)
    company_headers = profile_headers(company_profile)

    # Act: create root category in company profile
    company_cat = json_request(
        'post',
        '/api/v1/categories',
        payload={'name': 'Impostos PJ', 'type': 'expense'},
        headers=company_headers,
    ).json()

    # Assert: company profile only sees its own categories (not Pessoal's seed)
    company_tree = api_client.get(
        '/api/v1/categories',
        headers=company_headers,
    ).json()
    assert [c['id'] for c in company_tree] == [company_cat['id']]

    # Assert: personal profile cannot see, edit, archive, delete, or attach to
    # company's category
    personal_ids = {
        c['id']
        for c in api_client.get(
            '/api/v1/categories',
            headers=personal_headers,
        ).json()
    }
    assert company_cat['id'] not in personal_ids

    cross_sub = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'DAS',
            'type': 'expense',
            'parent_id': company_cat['id'],
        },
        headers=personal_headers,
    )
    assert cross_sub.status_code == 404
    assert cross_sub.json()['code'] == 'PARENT_CATEGORY_NOT_FOUND'

    assert (
        json_request(
            'patch',
            f'/api/v1/categories/{company_cat["id"]}',
            payload={'name': 'Alterada'},
            headers=personal_headers,
        ).status_code
        == 404
    )
    assert (
        api_client.post(
            f'/api/v1/categories/{company_cat["id"]}/archive',
            content_type='application/json',
            headers=personal_headers,
        ).status_code
        == 404
    )
    assert (
        api_client.delete(
            f'/api/v1/categories/{company_cat["id"]}',
            headers=personal_headers,
        ).status_code
        == 404
    )

    # Model-level clean() invariants
    parent_obj = Category.objects.get(pk=company_cat['id'])
    child_obj = Category.objects.create(
        profile=company_profile,
        parent=parent_obj,
        name='ISS',
        type='expense',
    )

    self_parent = Category(
        id=parent_obj.id,
        profile=company_profile,
        parent=parent_obj,
        name='Self',
        type='expense',
    )
    with pytest.raises(ValidationError):
        self_parent.clean()

    level3 = Category(
        profile=company_profile,
        parent=child_obj,
        name='Level 3',
        type='expense',
    )
    with pytest.raises(ValidationError):
        level3.clean()

    cross_profile_child = Category(
        profile=default_profile,
        parent=parent_obj,
        name='Cross',
        type='expense',
    )
    with pytest.raises(ValidationError):
        cross_profile_child.clean()

    wrong_type_child = Category(
        profile=company_profile,
        parent=parent_obj,
        name='Wrong Type',
        type='income',
    )
    with pytest.raises(ValidationError):
        wrong_type_child.clean()


@pytest.mark.django_db
def test_categories_and_subcategories_persist_and_return_emojis(
    api_client,
    json_request,
    default_profile,
    profile_headers,
):
    # Arrange
    headers = profile_headers(default_profile)

    # Act: create root category and subcategory with emojis
    root_res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Lanches',
            'type': 'expense',
            'icon': '🍔',
            'color': '#F97316',
        },
        headers=headers,
    )
    assert root_res.status_code == 201
    root = root_res.json()
    assert root['icon'] == '🍔'

    sub_res = json_request(
        'post',
        '/api/v1/categories',
        payload={
            'name': 'Cafeteria',
            'type': 'expense',
            'parent_id': root['id'],
            'icon': '☕',
            'color': '#F59E0B',
        },
        headers=headers,
    )
    assert sub_res.status_code == 201
    sub = sub_res.json()
    assert sub['icon'] == '☕'

    # Assert: tree listing returns exact emojis
    tree_res = api_client.get(
        '/api/v1/categories?type=expense',
        headers=headers,
    )
    assert tree_res.status_code == 200
    root_node = next(c for c in tree_res.json() if c['id'] == root['id'])
    assert root_node['icon'] == '🍔'
    assert root_node['subcategories'][0]['icon'] == '☕'

    # Act: update emojis via PATCH on root and subcategory
    patch_root = json_request(
        'patch',
        f'/api/v1/categories/{root["id"]}',
        payload={'icon': '🍕'},
        headers=headers,
    )
    patch_sub = json_request(
        'patch',
        f'/api/v1/categories/{sub["id"]}',
        payload={'icon': '🍰'},
        headers=headers,
    )

    # Assert: updated emojis returned by API and persisted in DB
    assert patch_root.status_code == 200
    assert patch_root.json()['icon'] == '🍕'
    assert patch_sub.status_code == 200
    assert patch_sub.json()['icon'] == '🍰'
    assert Category.objects.get(pk=root['id']).icon == '🍕'
    assert Category.objects.get(pk=sub['id']).icon == '🍰'


# ---------------------------------------------------------------------------
# 5. Tags (/api/v1/tags)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_tags_crud_duplicate_and_profile_isolation(
    api_client,
    json_request,
    default_profile,
    company_profile,
    profile_headers,
):
    # Arrange
    personal_headers = profile_headers(default_profile)
    company_headers = profile_headers(company_profile)

    # Act: create tag in personal profile
    create_res = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': 'Viagem', 'color': '#0EA5E9'},
        headers=personal_headers,
    )

    # Assert
    assert create_res.status_code == 201
    tag = create_res.json()
    assert tag['name'] == 'Viagem'
    assert tag['color'] == '#0EA5E9'
    assert tag['is_archived'] is False
    assert tag['usage_count'] == 0
    assert str(Tag.objects.get(pk=tag['id'])) == 'Viagem'

    # Act / Assert: duplicate name in same profile returns 409
    dup_res = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': 'Viagem'},
        headers=personal_headers,
    )
    assert dup_res.status_code == 409
    assert dup_res.json()['code'] == 'DUPLICATE_TAG'

    # Act: same tag name in another profile is allowed and isolated
    company_tag_res = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': 'Viagem', 'color': '#22C55E'},
        headers=company_headers,
    )
    assert company_tag_res.status_code == 201
    company_tag = company_tag_res.json()

    personal_list = api_client.get(
        '/api/v1/tags',
        headers=personal_headers,
    ).json()
    assert [t['id'] for t in personal_list] == [tag['id']]

    company_list = api_client.get(
        '/api/v1/tags',
        headers=company_headers,
    ).json()
    assert [t['id'] for t in company_list] == [company_tag['id']]

    # Act / Assert: cross-profile PATCH and DELETE return 404
    assert (
        json_request(
            'patch',
            f'/api/v1/tags/{company_tag["id"]}',
            payload={'name': 'Outro'},
            headers=personal_headers,
        ).status_code
        == 404
    )
    assert (
        api_client.delete(
            f'/api/v1/tags/{company_tag["id"]}',
            headers=personal_headers,
        ).status_code
        == 404
    )

    # Act: create second tag and verify PATCH + duplicate PATCH + archive
    second_tag = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': 'Trabalho'},
        headers=personal_headers,
    ).json()

    dup_patch = json_request(
        'patch',
        f'/api/v1/tags/{second_tag["id"]}',
        payload={'name': 'Viagem'},
        headers=personal_headers,
    )
    assert dup_patch.status_code == 409
    assert dup_patch.json()['code'] == 'DUPLICATE_TAG'

    patch_res = json_request(
        'patch',
        f'/api/v1/tags/{tag["id"]}',
        payload={'name': 'Férias', 'color': '#F59E0B', 'is_archived': True},
        headers=personal_headers,
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched['name'] == 'Férias'
    assert patched['color'] == '#F59E0B'
    assert patched['is_archived'] is True

    # Assert: archived tag excluded by default, included when requested
    active_tags = api_client.get(
        '/api/v1/tags',
        headers=personal_headers,
    ).json()
    assert [t['id'] for t in active_tags] == [second_tag['id']]

    all_tags = api_client.get(
        '/api/v1/tags?include_archived=true',
        headers=personal_headers,
    ).json()
    assert {t['id'] for t in all_tags} == {tag['id'], second_tag['id']}

    # Act: blank name returns 400
    blank_tag = json_request(
        'post',
        '/api/v1/tags',
        payload={'name': '   '},
        headers=personal_headers,
    )
    assert blank_tag.status_code == 400
    assert blank_tag.json()['code'] == 'INVALID_TAG_NAME'

    # Act / Assert: DELETE returns 204 and removes tag
    del_res = api_client.delete(
        f'/api/v1/tags/{tag["id"]}',
        headers=personal_headers,
    )
    assert del_res.status_code == 204
    assert not Tag.objects.filter(pk=tag['id']).exists()
