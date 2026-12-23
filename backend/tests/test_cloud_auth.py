from __future__ import annotations

import json
from io import StringIO

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import Client

from tests.conftest import TEST_USER_PASSWORD, TEST_USER_USERNAME

User = get_user_model()


@pytest.mark.django_db
def test_protected_routes_return_401_unauthorized_for_anonymous(
    anon_client: Client,
) -> None:
    protected_gets = (
        '/api/v1/profiles',
        '/api/v1/accounts',
        '/api/v1/transactions',
        '/api/v1/backups/info',
        '/api/v1/backups/local',
    )
    for path in protected_gets:
        resp = anon_client.get(path)
        assert resp.status_code == 401, f'Expected 401 on GET {path}'
        data = resp.json()
        assert data['code'] == 'UNAUTHORIZED'

    change_pw_resp = anon_client.post(
        '/api/v1/auth/change-password',
        data=json.dumps(
            {
                'current_password': 'old',
                'new_password': 'NewPassword123!',
            }
        ),
        content_type='application/json',
    )
    assert change_pw_resp.status_code == 401
    assert change_pw_resp.json()['code'] == 'UNAUTHORIZED'


@pytest.mark.django_db
def test_public_routes_return_200_for_anonymous(
    anon_client: Client,
) -> None:
    health_resp = anon_client.get('/api/v1/health')
    assert health_resp.status_code == 200
    assert health_resp.json()['status'] == 'ok'

    csrf_resp = anon_client.get('/api/v1/auth/csrf')
    assert csrf_resp.status_code == 200
    csrf_data = csrf_resp.json()
    assert csrf_data['csrf_token']
    assert 'csrftoken' in csrf_resp.cookies

    me_resp = anon_client.get('/api/v1/auth/me')
    assert me_resp.status_code == 200
    me_data = me_resp.json()
    assert me_data['authenticated'] is False
    assert me_data['auth_required'] is True
    assert me_data['user'] is None


@pytest.mark.django_db
def test_full_csrf_session_auth_lifecycle(
    csrf_client: Client,
    test_user,
    default_profile,
) -> None:
    # 1. Obtain CSRF cookie & token
    csrf_resp = csrf_client.get('/api/v1/auth/csrf')
    assert csrf_resp.status_code == 200
    csrf_token = csrf_resp.json()['csrf_token']
    assert csrf_token
    assert 'csrftoken' in csrf_client.cookies

    # 2. POST /auth/login without X-CSRFToken -> 403
    no_csrf_login = csrf_client.post(
        '/api/v1/auth/login',
        data=json.dumps(
            {
                'username': TEST_USER_USERNAME,
                'password': TEST_USER_PASSWORD,
            }
        ),
        content_type='application/json',
    )
    assert no_csrf_login.status_code == 403

    # 3. POST /auth/login with wrong password -> 401 INVALID_CREDENTIALS
    bad_login = csrf_client.post(
        '/api/v1/auth/login',
        data=json.dumps(
            {
                'username': TEST_USER_USERNAME,
                'password': 'WrongPassword999!',
            }
        ),
        content_type='application/json',
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert bad_login.status_code == 401
    assert bad_login.json()['code'] == 'INVALID_CREDENTIALS'
    assert 'sessionid' not in csrf_client.cookies

    # 4. POST /auth/login with valid credentials -> 200 + sessionid cookie
    ok_login = csrf_client.post(
        '/api/v1/auth/login',
        data=json.dumps(
            {
                'username': f'  {TEST_USER_USERNAME}  ',
                'password': TEST_USER_PASSWORD,
            }
        ),
        content_type='application/json',
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert ok_login.status_code == 200
    login_data = ok_login.json()
    assert login_data['authenticated'] is True
    assert login_data['auth_required'] is True
    assert login_data['user']['username'] == TEST_USER_USERNAME
    assert 'sessionid' in csrf_client.cookies

    # Django rotates CSRF token upon login; read updated cookie value.
    rotated_csrf = csrf_client.cookies['csrftoken'].value
    assert rotated_csrf

    # 5. Authenticated mutations WITHOUT X-CSRFToken -> 403
    no_csrf_profile = csrf_client.post(
        '/api/v1/profiles',
        data=json.dumps(
            {
                'name': 'Perfil Sem CSRF',
                'icon': 'wallet',
                'color': '#2563EB',
            }
        ),
        content_type='application/json',
    )
    assert no_csrf_profile.status_code == 403

    no_csrf_account = csrf_client.post(
        '/api/v1/accounts',
        data=json.dumps(
            {
                'name': 'Conta Sem CSRF',
                'account_type': 'checking',
                'initial_balance_cents': 0,
            }
        ),
        content_type='application/json',
        HTTP_X_PROFILE_ID=str(default_profile.id),
    )
    assert no_csrf_account.status_code == 403

    # 6. Authenticated mutations WITH HTTP_X_CSRFTOKEN -> 201
    ok_profile = csrf_client.post(
        '/api/v1/profiles',
        data=json.dumps(
            {
                'name': 'Perfil Com CSRF',
                'icon': 'wallet',
                'color': '#2563EB',
            }
        ),
        content_type='application/json',
        HTTP_X_CSRFTOKEN=rotated_csrf,
    )
    assert ok_profile.status_code == 201
    assert ok_profile.json()['name'] == 'Perfil Com CSRF'

    ok_account = csrf_client.post(
        '/api/v1/accounts',
        data=json.dumps(
            {
                'name': 'Conta Com CSRF',
                'account_type': 'checking',
                'initial_balance_cents': 10000,
            }
        ),
        content_type='application/json',
        HTTP_X_PROFILE_ID=str(default_profile.id),
        HTTP_X_CSRFTOKEN=rotated_csrf,
    )
    assert ok_account.status_code == 201
    assert ok_account.json()['name'] == 'Conta Com CSRF'

    # 7. Change password validations & session preservation
    no_csrf_pw = csrf_client.post(
        '/api/v1/auth/change-password',
        data=json.dumps(
            {
                'current_password': TEST_USER_PASSWORD,
                'new_password': 'BrandNewPassword123!',
            }
        ),
        content_type='application/json',
    )
    assert no_csrf_pw.status_code == 403

    wrong_current_pw = csrf_client.post(
        '/api/v1/auth/change-password',
        data=json.dumps(
            {
                'current_password': 'IncorrectOldPassword',
                'new_password': 'BrandNewPassword123!',
            }
        ),
        content_type='application/json',
        HTTP_X_CSRFTOKEN=rotated_csrf,
    )
    assert wrong_current_pw.status_code == 400
    assert wrong_current_pw.json()['code'] == 'INVALID_CURRENT_PASSWORD'

    weak_pw = csrf_client.post(
        '/api/v1/auth/change-password',
        data=json.dumps(
            {
                'current_password': TEST_USER_PASSWORD,
                'new_password': 'short7',
            }
        ),
        content_type='application/json',
        HTTP_X_CSRFTOKEN=rotated_csrf,
    )
    assert weak_pw.status_code == 400
    assert weak_pw.json()['code'] == 'WEAK_PASSWORD'

    new_password = 'BrandNewPassword123!'
    ok_pw = csrf_client.post(
        '/api/v1/auth/change-password',
        data=json.dumps(
            {
                'current_password': TEST_USER_PASSWORD,
                'new_password': new_password,
            }
        ),
        content_type='application/json',
        HTTP_X_CSRFTOKEN=rotated_csrf,
    )
    assert ok_pw.status_code == 200
    assert ok_pw.json() == {'status': 'ok'}

    # Session must stay active after change-password (update_session_auth_hash)
    test_user.refresh_from_db()
    assert test_user.check_password(new_password) is True

    me_after_pw = csrf_client.get('/api/v1/auth/me')
    assert me_after_pw.status_code == 200
    assert me_after_pw.json()['authenticated'] is True

    profiles_after_pw = csrf_client.get('/api/v1/profiles')
    assert profiles_after_pw.status_code == 200

    # 8. Logout requires CSRF and clears session
    no_csrf_logout = csrf_client.post('/api/v1/auth/logout')
    assert no_csrf_logout.status_code == 403

    current_csrf = csrf_client.cookies['csrftoken'].value
    ok_logout = csrf_client.post(
        '/api/v1/auth/logout',
        HTTP_X_CSRFTOKEN=current_csrf,
    )
    assert ok_logout.status_code == 204

    me_after_logout = csrf_client.get('/api/v1/auth/me')
    assert me_after_logout.status_code == 200
    assert me_after_logout.json()['authenticated'] is False
    assert me_after_logout.json()['user'] is None

    profiles_after_logout = csrf_client.get('/api/v1/profiles')
    assert profiles_after_logout.status_code == 401
    assert profiles_after_logout.json()['code'] == 'UNAUTHORIZED'


@pytest.mark.django_db
def test_auth_required_false_bypass(
    settings,
    anon_client: Client,
) -> None:
    settings.AUTH_REQUIRED = False

    me_resp = anon_client.get('/api/v1/auth/me')
    assert me_resp.status_code == 200
    assert me_resp.json()['auth_required'] is False
    assert me_resp.json()['authenticated'] is False

    profiles_resp = anon_client.get('/api/v1/profiles')
    assert profiles_resp.status_code == 200


@pytest.mark.django_db
def test_ensure_admin_command_idempotency_and_options(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1. Silent no-op when env vars are empty
    monkeypatch.setenv('ADMIN_USERNAME', '')
    monkeypatch.setenv('ADMIN_PASSWORD', '')
    monkeypatch.setenv('ADMIN_EMAIL', '')

    initial_count = User.objects.count()
    out_empty = StringIO()
    call_command('ensure_admin', stdout=out_empty)
    assert User.objects.count() == initial_count
    assert out_empty.getvalue() == ''

    # 2. First call creates superuser from env vars
    monkeypatch.setenv('ADMIN_USERNAME', 'cloudadmin')
    monkeypatch.setenv('ADMIN_PASSWORD', 'InitialPass123!')
    monkeypatch.setenv('ADMIN_EMAIL', 'admin@cloud.local')

    out_create = StringIO()
    call_command('ensure_admin', stdout=out_create)
    assert 'criado com sucesso' in out_create.getvalue()

    admin_user = User.objects.get(username='cloudadmin')
    assert admin_user.is_superuser is True
    assert admin_user.is_staff is True
    assert admin_user.email == 'admin@cloud.local'
    assert admin_user.check_password('InitialPass123!') is True

    # 3. Second call without --update-password does NOT duplicate or overwrite
    monkeypatch.setenv('ADMIN_PASSWORD', 'DifferentPass456!')
    out_noop = StringIO()
    call_command('ensure_admin', stdout=out_noop)
    assert User.objects.filter(username='cloudadmin').count() == 1
    assert out_noop.getvalue() == ''

    admin_user.refresh_from_db()
    assert admin_user.check_password('InitialPass123!') is True
    assert admin_user.check_password('DifferentPass456!') is False

    # 4. Call WITH --update-password updates password and email
    out_update = StringIO()
    call_command(
        'ensure_admin',
        '--username',
        'cloudadmin',
        '--password',
        'UpdatedPass789!',
        '--email',
        'newadmin@cloud.local',
        '--update-password',
        stdout=out_update,
    )
    assert 'atualizada' in out_update.getvalue()
    assert User.objects.filter(username='cloudadmin').count() == 1

    admin_user.refresh_from_db()
    assert admin_user.check_password('UpdatedPass789!') is True
    assert admin_user.email == 'newadmin@cloud.local'
