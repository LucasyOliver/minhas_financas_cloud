from apps.accounts.api import router as accounts_router
from apps.authentication.api import router as auth_router
from apps.backups.api import router as backups_router
from apps.budgets.api import router as budgets_router
from apps.cards.api import router as cards_router
from apps.categories.api import categories_router, tags_router
from apps.goals.api import router as goals_router
from apps.loans.api import router as loans_router
from apps.market.api import router as market_router
from apps.notes.api import router as notes_router
from apps.profiles.api import router as profiles_router
from apps.reports.api import (
    analytics_router,
    dashboard_router,
    reports_router,
)
from apps.transactions.api import router as transactions_router
from django.conf import settings
from django.db import IntegrityError, connection
from django.db.models.deletion import ProtectedError
from django.http import Http404
from ninja import NinjaAPI, Schema
from ninja.errors import AuthenticationError

from core.auth import CloudSessionAuth
from core.exceptions import DomainError, ErrorOut

api = NinjaAPI(
    title='Minhas Finanças Cloud API',
    version=settings.APP_VERSION,
    urls_namespace='api-v1',
    auth=CloudSessionAuth(),
)

api.add_router('/auth', auth_router)
api.add_router('/profiles', profiles_router)
api.add_router('/accounts', accounts_router)
api.add_router('/categories', categories_router)
api.add_router('/tags', tags_router)
api.add_router('/transactions', transactions_router)
api.add_router('/cards', cards_router)
api.add_router('/budgets', budgets_router)
api.add_router('/goals', goals_router)
api.add_router('/loans', loans_router)
api.add_router('/notes', notes_router)
api.add_router('/dashboard', dashboard_router)
api.add_router('/analytics', analytics_router)
api.add_router('/reports', reports_router)
api.add_router('/backups', backups_router)
api.add_router('/market', market_router)


@api.exception_handler(AuthenticationError)
def handle_authentication_error(request, exc: AuthenticationError):
    payload = ErrorOut(
        code='UNAUTHORIZED',
        detail='Faça login para continuar.',
    )
    return api.create_response(request, payload.model_dump(), status=401)


@api.exception_handler(DomainError)
def handle_domain_error(request, exc: DomainError):
    payload = ErrorOut(code=exc.code, detail=exc.detail)
    return api.create_response(
        request,
        payload.model_dump(),
        status=exc.status_code,
    )


@api.exception_handler(ProtectedError)
def handle_protected_error(request, exc: ProtectedError):
    payload = ErrorOut(
        code='PROTECTED_DELETE',
        detail=(
            'Não é possível excluir este registro pois existem dados '
            'vinculados a ele.'
        ),
    )
    return api.create_response(request, payload.model_dump(), status=409)


@api.exception_handler(IntegrityError)
def handle_integrity_error(request, exc: IntegrityError):
    payload = ErrorOut(
        code='INTEGRITY_ERROR',
        detail='Conflito de integridade ou registro duplicado.',
    )
    return api.create_response(request, payload.model_dump(), status=409)


@api.exception_handler(Http404)
def handle_not_found(request, exc: Http404):
    payload = ErrorOut(
        code='NOT_FOUND',
        detail=str(exc) or 'Recurso não encontrado.',
    )
    return api.create_response(request, payload.model_dump(), status=404)


class HealthOut(Schema):
    status: str
    db_journal_mode: str
    foreign_keys: bool
    default_profile_id: int | None
    app_version: str


@api.get('/health', response=HealthOut, tags=['Health'], auth=None)
def health_check(request):
    if connection.vendor == 'sqlite':
        with connection.cursor() as cursor:
            cursor.execute('PRAGMA journal_mode;')
            journal_mode = str(cursor.fetchone()[0]).lower()
            cursor.execute('PRAGMA foreign_keys;')
            foreign_keys = bool(cursor.fetchone()[0])
    else:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1;')
            cursor.fetchone()
        journal_mode = connection.vendor
        foreign_keys = True

    default_profile_id: int | None = None
    try:
        from apps.profiles.models import Profile

        default_profile = (
            Profile.objects.filter(is_archived=False)
            .order_by('-is_default', 'id')
            .first()
        )
        if default_profile:
            default_profile_id = default_profile.id
    except Exception:
        default_profile_id = None

    return HealthOut(
        status='ok',
        db_journal_mode=journal_mode,
        foreign_keys=foreign_keys,
        default_profile_id=default_profile_id,
        app_version=settings.APP_VERSION,
    )
