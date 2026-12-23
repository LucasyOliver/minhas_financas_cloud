from django.http import HttpRequest

from core.exceptions import DomainError


def resolve_profile_id(
    request: HttpRequest,
    profile_id: int | None = None,
) -> int:
    from apps.profiles.models import Profile

    if profile_id is not None:
        exists = Profile.objects.filter(
            id=profile_id,
            is_archived=False,
        ).exists()
        if not exists:
            raise DomainError(
                detail='Perfil informado não encontrado ou arquivado.',
                code='PROFILE_NOT_FOUND',
                status_code=404,
            )
        return profile_id

    header_val = request.headers.get('X-Profile-Id')
    if header_val:
        try:
            parsed = int(header_val)
        except ValueError as exc:
            raise DomainError(
                detail='Cabeçalho X-Profile-Id inválido.',
                code='INVALID_PROFILE_HEADER',
                status_code=400,
            ) from exc
        exists = Profile.objects.filter(
            id=parsed,
            is_archived=False,
        ).exists()
        if not exists:
            raise DomainError(
                detail='Perfil informado não encontrado ou arquivado.',
                code='PROFILE_NOT_FOUND',
                status_code=404,
            )
        return parsed

    default_profile = (
        Profile.objects.filter(is_archived=False)
        .order_by('-is_default', 'id')
        .first()
    )
    if default_profile is None:
        raise DomainError(
            detail='Nenhum perfil ativo encontrado.',
            code='NO_ACTIVE_PROFILE',
            status_code=404,
        )
    return default_profile.id
