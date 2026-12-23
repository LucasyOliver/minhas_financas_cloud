import json
from collections.abc import Callable
from typing import Any

import pytest
from apps.profiles.models import Profile
from django.contrib.auth import get_user_model
from django.test import Client

TEST_USER_USERNAME = 'cloud_test_user'
TEST_USER_PASSWORD = 'TestPassword123!'
TEST_USER_EMAIL = 'cloud_test@example.com'


def ensure_client_authenticated(client: Client):
    """Garante usuário de teste no banco ativo e autentica o client."""
    user_model = get_user_model()
    user, created = user_model.objects.get_or_create(
        username=TEST_USER_USERNAME,
        defaults={
            'email': TEST_USER_EMAIL,
            'is_staff': True,
            'is_superuser': True,
        },
    )
    if created:
        user.set_password(TEST_USER_PASSWORD)
        user.save(update_fields=['password'])
    client.force_login(user)
    return user


@pytest.fixture
def test_user(db):
    user_model = get_user_model()
    user, created = user_model.objects.get_or_create(
        username=TEST_USER_USERNAME,
        defaults={
            'email': TEST_USER_EMAIL,
            'is_staff': True,
            'is_superuser': True,
        },
    )
    if created:
        user.set_password(TEST_USER_PASSWORD)
        user.save(update_fields=['password'])
    return user


@pytest.fixture
def api_client(db, test_user) -> Client:
    client = Client()
    client.force_login(test_user)
    return client


@pytest.fixture
def anon_client() -> Client:
    return Client()


@pytest.fixture
def csrf_client() -> Client:
    return Client(enforce_csrf_checks=True)


@pytest.fixture
def default_profile(db) -> Profile:
    return Profile.objects.get(name='Pessoal')


@pytest.fixture
def company_profile(db) -> Profile:
    return Profile.objects.create(
        name='Empresa',
        icon='briefcase',
        color='#10B981',
        is_default=False,
        is_archived=False,
    )


@pytest.fixture
def profile_headers() -> Callable[[int | Profile], dict[str, str]]:
    def _build(profile: int | Profile) -> dict[str, str]:
        profile_id = profile.id if isinstance(profile, Profile) else profile
        return {'X-Profile-Id': str(profile_id)}

    return _build


@pytest.fixture
def json_request(api_client: Client):
    def _request(
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ):
        req_fn = getattr(api_client, method.lower())
        kwargs: dict[str, Any] = {}
        if headers is not None:
            kwargs['headers'] = headers
        if payload is not None:
            kwargs['data'] = json.dumps(payload)
            kwargs['content_type'] = 'application/json'
        return req_fn(path, **kwargs)

    return _request
