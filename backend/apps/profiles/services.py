from core.exceptions import DomainError
from django.db import transaction
from django.utils import timezone

from apps.profiles.models import Profile
from apps.profiles.schemas import (
    ProfileIn,
    ProfilePatchIn,
    ProfilePreferencesOut,
    ProfilePreferencesPatchIn,
    resolve_profile_preferences,
)


def _get_profile_or_404(profile_id: int) -> Profile:
    profile = Profile.objects.filter(pk=profile_id).first()
    if profile is None:
        raise DomainError(
            detail='Perfil não encontrado.',
            code='PROFILE_NOT_FOUND',
            status_code=404,
        )
    return profile


def _clear_other_defaults(exclude_id: int | None = None) -> None:
    qs = Profile.objects.filter(is_default=True)
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    qs.update(is_default=False, updated_at=timezone.now())


@transaction.atomic
def ensure_default_profile() -> Profile:
    default_profile = (
        Profile.objects.filter(is_archived=False, is_default=True)
        .order_by('id')
        .first()
    )
    if default_profile is not None:
        _clear_other_defaults(exclude_id=default_profile.id)
        return default_profile

    first_active = (
        Profile.objects.filter(is_archived=False).order_by('id').first()
    )
    if first_active is not None:
        _clear_other_defaults(exclude_id=first_active.id)
        first_active.is_default = True
        first_active.save(update_fields=['is_default', 'updated_at'])
        return first_active

    existing_personal = Profile.objects.filter(name='Pessoal').first()
    if existing_personal is not None:
        _clear_other_defaults(exclude_id=existing_personal.id)
        existing_personal.is_archived = False
        existing_personal.is_default = True
        existing_personal.save(
            update_fields=['is_archived', 'is_default', 'updated_at']
        )
        return existing_personal

    _clear_other_defaults()
    return Profile.objects.create(
        name='Pessoal',
        icon='user',
        color='#2563EB',
        is_default=True,
        is_archived=False,
    )


def list_profiles(include_archived: bool = False) -> list[Profile]:
    qs = Profile.objects.all()
    if not include_archived:
        qs = qs.filter(is_archived=False)
    return list(qs.order_by('-is_default', 'name'))


@transaction.atomic
def create_profile(payload: ProfileIn) -> Profile:
    name = payload.name.strip()
    if not name:
        raise DomainError(
            detail='O nome do perfil é obrigatório.',
            code='INVALID_PROFILE_NAME',
            status_code=400,
        )

    if Profile.objects.filter(name__iexact=name).exists():
        raise DomainError(
            detail='Já existe um perfil com este nome.',
            code='DUPLICATE_PROFILE_NAME',
            status_code=409,
        )

    has_active_default = Profile.objects.filter(
        is_archived=False,
        is_default=True,
    ).exists()
    is_default = payload.is_default or not has_active_default

    if is_default:
        _clear_other_defaults()

    return Profile.objects.create(
        name=name,
        icon=payload.icon.strip() or 'user',
        color=payload.color.strip() or '#2563EB',
        is_default=is_default,
        is_archived=False,
    )


@transaction.atomic
def update_profile(profile_id: int, payload: ProfilePatchIn) -> Profile:
    profile = _get_profile_or_404(profile_id)
    data = payload.model_dump(exclude_unset=True)

    if 'name' in data:
        raw_name = data['name']
        name = raw_name.strip() if raw_name is not None else ''
        if not name:
            raise DomainError(
                detail='O nome do perfil é obrigatório.',
                code='INVALID_PROFILE_NAME',
                status_code=400,
            )
        duplicate = (
            Profile.objects.filter(name__iexact=name)
            .exclude(pk=profile.pk)
            .exists()
        )
        if duplicate:
            raise DomainError(
                detail='Já existe um perfil com este nome.',
                code='DUPLICATE_PROFILE_NAME',
                status_code=409,
            )
        profile.name = name

    if 'icon' in data and data['icon'] is not None:
        icon = data['icon'].strip()
        if not icon:
            raise DomainError(
                detail='O ícone do perfil não pode ser vazio.',
                code='INVALID_PROFILE_ICON',
                status_code=400,
            )
        profile.icon = icon

    if 'color' in data and data['color'] is not None:
        color = data['color'].strip()
        if not color:
            raise DomainError(
                detail='A cor do perfil não pode ser vazia.',
                code='INVALID_PROFILE_COLOR',
                status_code=400,
            )
        profile.color = color

    if 'is_default' in data and data['is_default'] is not None:
        if data['is_default']:
            if profile.is_archived:
                raise DomainError(
                    detail=(
                        'Não é possível definir um perfil arquivado '
                        'como padrão.'
                    ),
                    code='ARCHIVED_PROFILE_DEFAULT',
                    status_code=400,
                )
            _clear_other_defaults(exclude_id=profile.pk)
            profile.is_default = True
        elif profile.is_default:
            fallback = (
                Profile.objects.filter(is_archived=False)
                .exclude(pk=profile.pk)
                .order_by('id')
                .first()
            )
            if fallback is None:
                raise DomainError(
                    detail='É necessário manter ao menos um perfil padrão.',
                    code='LAST_DEFAULT_PROFILE',
                    status_code=400,
                )
            fallback.is_default = True
            fallback.save(update_fields=['is_default', 'updated_at'])
            profile.is_default = False

    profile.save()
    return profile


@transaction.atomic
def toggle_archive_profile(profile_id: int) -> Profile:
    profile = _get_profile_or_404(profile_id)

    if not profile.is_archived:
        active_count = Profile.objects.filter(is_archived=False).count()
        if active_count <= 1:
            raise DomainError(
                detail='Não é possível arquivar o último perfil ativo.',
                code='LAST_ACTIVE_PROFILE',
                status_code=400,
            )

        was_default = profile.is_default
        profile.is_archived = True
        profile.is_default = False
        profile.save(update_fields=['is_archived', 'is_default', 'updated_at'])

        if was_default:
            fallback = (
                Profile.objects.filter(is_archived=False)
                .exclude(pk=profile.pk)
                .order_by('id')
                .first()
            )
            if fallback is not None:
                fallback.is_default = True
                fallback.save(update_fields=['is_default', 'updated_at'])

        return profile

    profile.is_archived = False
    has_active_default = Profile.objects.filter(
        is_archived=False,
        is_default=True,
    ).exists()
    if not has_active_default:
        profile.is_default = True
    profile.save(update_fields=['is_archived', 'is_default', 'updated_at'])
    return profile


def get_profile_preferences(profile_id: int) -> ProfilePreferencesOut:
    raw = (
        Profile.objects.filter(pk=profile_id)
        .values_list('preferences_json', flat=True)
        .first()
    )
    return resolve_profile_preferences(raw)


@transaction.atomic
def update_profile_preferences(
    profile_id: int,
    payload: ProfilePreferencesPatchIn,
) -> ProfilePreferencesOut:
    profile = _get_profile_or_404(profile_id)
    current = resolve_profile_preferences(
        profile.preferences_json
    ).model_dump()
    patch_data = payload.model_dump(exclude_unset=True)

    if 'balance_config' in patch_data and payload.balance_config is not None:
        bc_patch = payload.balance_config.model_dump(exclude_unset=True)
        merged_bc = dict(current['balance_config'])
        for key, value in bc_patch.items():
            if value is not None:
                merged_bc[key] = value
        current['balance_config'] = merged_bc

    if (
        'privacy_mode_default' in patch_data
        and patch_data['privacy_mode_default'] is not None
    ):
        current['privacy_mode_default'] = patch_data['privacy_mode_default']

    if (
        'show_percentages_in_privacy' in patch_data
        and patch_data['show_percentages_in_privacy'] is not None
    ):
        current['show_percentages_in_privacy'] = patch_data[
            'show_percentages_in_privacy'
        ]

    if 'dashboard_layout' in patch_data:
        current['dashboard_layout'] = patch_data['dashboard_layout']

    validated = ProfilePreferencesOut.model_validate(current)
    profile.preferences_json = validated.model_dump()
    profile.save(update_fields=['preferences_json', 'updated_at'])
    return validated
