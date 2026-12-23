from core.exceptions import DomainError
from django.conf import settings
from django.contrib.auth import (
    authenticate,
    login,
    logout,
    update_session_auth_hash,
)
from django.http import HttpRequest
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from ninja import Router, Status
from ninja.decorators import decorate_view

from apps.authentication.schemas import (
    AuthMeOut,
    ChangePasswordIn,
    CsrfOut,
    LoginIn,
    StatusOut,
    UserOut,
)

router = Router(tags=['Auth'])


def _build_auth_me(request: HttpRequest) -> AuthMeOut:
    user = request.user
    if user.is_authenticated:
        return AuthMeOut(
            authenticated=True,
            auth_required=settings.AUTH_REQUIRED,
            user=UserOut(
                id=user.id,
                username=user.get_username(),
                email=getattr(user, 'email', '') or '',
                first_name=getattr(user, 'first_name', '') or '',
                last_name=getattr(user, 'last_name', '') or '',
            ),
        )
    return AuthMeOut(
        authenticated=False,
        auth_required=settings.AUTH_REQUIRED,
        user=None,
    )


@router.get('/csrf', response=CsrfOut, auth=None)
@decorate_view(ensure_csrf_cookie)
def get_csrf_token(request: HttpRequest) -> CsrfOut:
    return CsrfOut(csrf_token=get_token(request))


@router.get('/me', response=AuthMeOut, auth=None)
@decorate_view(ensure_csrf_cookie)
def get_auth_me(request: HttpRequest) -> AuthMeOut:
    get_token(request)
    return _build_auth_me(request)


@router.post('/login', response=AuthMeOut, auth=None)
@decorate_view(csrf_protect)
def login_view(request: HttpRequest, payload: LoginIn) -> AuthMeOut:
    username = payload.username.strip()
    user = authenticate(
        request,
        username=username,
        password=payload.password,
    )
    if user is None or not user.is_active:
        raise DomainError(
            'Usuário ou senha inválidos.',
            code='INVALID_CREDENTIALS',
            status_code=401,
        )

    login(request, user)
    return _build_auth_me(request)


@router.post('/logout', response={204: None}, auth=None)
@decorate_view(csrf_protect)
def logout_view(request: HttpRequest) -> Status[None]:
    logout(request)
    return Status(204, None)


@router.post('/change-password', response=StatusOut)
def change_password_view(
    request: HttpRequest,
    payload: ChangePasswordIn,
) -> StatusOut:
    user = request.user
    if not user.is_authenticated:
        raise DomainError(
            'Faça login para continuar.',
            code='UNAUTHORIZED',
            status_code=401,
        )

    if not user.check_password(payload.current_password):
        raise DomainError(
            'Senha atual incorreta.',
            code='INVALID_CURRENT_PASSWORD',
            status_code=400,
        )

    if len(payload.new_password) < 8:
        raise DomainError(
            'A nova senha deve ter pelo menos 8 caracteres.',
            code='WEAK_PASSWORD',
            status_code=400,
        )

    user.set_password(payload.new_password)
    user.save(update_fields=['password'])
    update_session_auth_hash(request, user)
    return StatusOut(status='ok')
