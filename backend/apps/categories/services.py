from core.exceptions import DomainError
from django.db import transaction
from django.db.models import Count
from django.utils import timezone

from apps.categories.models import Category, Tag
from apps.categories.schemas import (
    CategoryIn,
    CategoryOut,
    CategoryPatchIn,
    TagIn,
    TagOut,
    TagPatchIn,
)


def _serialize_category(
    category: Category,
    subcategories: list[CategoryOut] | None = None,
) -> CategoryOut:
    return CategoryOut(
        id=category.id,
        parent_id=category.parent_id,
        name=category.name,
        type=category.type,
        icon=category.icon,
        color=category.color,
        is_archived=category.is_archived,
        subcategories=subcategories if subcategories is not None else [],
    )


def _load_subcategories(
    profile_id: int,
    parent_id: int,
) -> list[CategoryOut]:
    children = Category.objects.filter(
        profile_id=profile_id,
        parent_id=parent_id,
    ).order_by('name', 'id')
    return [_serialize_category(child) for child in children]


def _validate_non_empty_name(
    raw_name: str,
    max_length: int,
    entity_label: str,
    code: str,
) -> str:
    cleaned = raw_name.strip()
    if not cleaned:
        raise DomainError(
            detail=f'O nome da {entity_label} é obrigatório.',
            code=code,
            status_code=400,
        )
    if len(cleaned) > max_length:
        raise DomainError(
            detail=(
                f'O nome da {entity_label} deve ter no máximo '
                f'{max_length} caracteres.'
            ),
            code=code,
            status_code=400,
        )
    return cleaned


def list_categories_tree(
    profile_id: int,
    category_type: str | None = None,
    include_archived: bool = False,
) -> list[CategoryOut]:
    queryset = Category.objects.filter(profile_id=profile_id)
    if category_type is not None:
        queryset = queryset.filter(type=category_type)
    if not include_archived:
        queryset = queryset.filter(is_archived=False)

    categories = list(queryset.order_by('name', 'id'))
    children_by_parent: dict[int, list[CategoryOut]] = {}
    roots: list[Category] = []

    for cat in categories:
        if cat.parent_id is None:
            roots.append(cat)
        else:
            children_by_parent.setdefault(cat.parent_id, []).append(
                _serialize_category(cat)
            )

    return [
        _serialize_category(
            root,
            subcategories=children_by_parent.get(root.id, []),
        )
        for root in roots
    ]


def create_category(profile_id: int, payload: CategoryIn) -> CategoryOut:
    name = _validate_non_empty_name(
        payload.name,
        max_length=80,
        entity_label='categoria',
        code='INVALID_CATEGORY_NAME',
    )

    parent: Category | None = None
    if payload.parent_id is not None:
        parent = Category.objects.filter(
            id=payload.parent_id,
            profile_id=profile_id,
        ).first()
        if parent is None:
            raise DomainError(
                detail='Categoria pai não encontrada neste perfil.',
                code='PARENT_CATEGORY_NOT_FOUND',
                status_code=404,
            )
        if parent.parent_id is not None:
            raise DomainError(
                detail=(
                    'Não é permitido criar subcategoria de outra '
                    'subcategoria (hierarquia máxima de 2 níveis).'
                ),
                code='MAX_CATEGORY_DEPTH',
                status_code=400,
            )
        if parent.type != payload.type:
            raise DomainError(
                detail=(
                    'A subcategoria deve possuir o mesmo tipo '
                    'da categoria pai.'
                ),
                code='CATEGORY_TYPE_MISMATCH',
                status_code=400,
            )
        if parent.is_archived:
            raise DomainError(
                detail=(
                    'Não é possível criar subcategoria em uma categoria '
                    'pai arquivada.'
                ),
                code='PARENT_CATEGORY_ARCHIVED',
                status_code=400,
            )
        duplicate_exists = Category.objects.filter(
            profile_id=profile_id,
            parent_id=parent.id,
            name=name,
        ).exists()
    else:
        duplicate_exists = Category.objects.filter(
            profile_id=profile_id,
            parent__isnull=True,
            type=payload.type,
            name=name,
        ).exists()

    if duplicate_exists:
        raise DomainError(
            detail='Já existe uma categoria com este nome neste nível.',
            code='DUPLICATE_CATEGORY',
            status_code=409,
        )

    category = Category.objects.create(
        profile_id=profile_id,
        parent=parent,
        name=name,
        type=payload.type,
        icon=payload.icon.strip() or 'tag',
        color=payload.color.strip() or '#64748B',
    )
    return _serialize_category(category)


def update_category(
    profile_id: int,
    category_id: int,
    payload: CategoryPatchIn,
) -> CategoryOut:
    category = Category.objects.filter(
        id=category_id,
        profile_id=profile_id,
    ).first()
    if category is None:
        raise DomainError(
            detail='Categoria não encontrada.',
            code='CATEGORY_NOT_FOUND',
            status_code=404,
        )

    update_fields: list[str] = []

    if payload.name is not None:
        name = _validate_non_empty_name(
            payload.name,
            max_length=80,
            entity_label='categoria',
            code='INVALID_CATEGORY_NAME',
        )
        if category.parent_id is None:
            duplicate_exists = (
                Category.objects.filter(
                    profile_id=profile_id,
                    parent__isnull=True,
                    type=category.type,
                    name=name,
                )
                .exclude(id=category.id)
                .exists()
            )
        else:
            duplicate_exists = (
                Category.objects.filter(
                    profile_id=profile_id,
                    parent_id=category.parent_id,
                    name=name,
                )
                .exclude(id=category.id)
                .exists()
            )
        if duplicate_exists:
            raise DomainError(
                detail='Já existe uma categoria com este nome neste nível.',
                code='DUPLICATE_CATEGORY',
                status_code=409,
            )
        category.name = name
        update_fields.append('name')

    if payload.icon is not None:
        category.icon = payload.icon.strip() or 'tag'
        update_fields.append('icon')

    if payload.color is not None:
        category.color = payload.color.strip() or '#64748B'
        update_fields.append('color')

    if update_fields:
        update_fields.append('updated_at')
        category.save(update_fields=update_fields)

    subcategories = (
        _load_subcategories(profile_id, category.id)
        if category.parent_id is None
        else []
    )
    return _serialize_category(category, subcategories=subcategories)


@transaction.atomic
def archive_category(
    profile_id: int,
    category_id: int,
    is_archived: bool | None = None,
) -> CategoryOut:
    category = (
        Category.objects.select_related('parent')
        .filter(id=category_id, profile_id=profile_id)
        .first()
    )
    if category is None:
        raise DomainError(
            detail='Categoria não encontrada.',
            code='CATEGORY_NOT_FOUND',
            status_code=404,
        )

    target_archived = (
        (not category.is_archived) if is_archived is None else is_archived
    )

    if not target_archived and category.parent is not None:
        if category.parent.is_archived:
            raise DomainError(
                detail=(
                    'Desarquive a categoria pai antes de desarquivar '
                    'esta subcategoria.'
                ),
                code='PARENT_CATEGORY_ARCHIVED',
                status_code=400,
            )

    category.is_archived = target_archived
    category.save(update_fields=['is_archived', 'updated_at'])

    if target_archived and category.parent_id is None:
        Category.objects.filter(
            profile_id=profile_id,
            parent_id=category.id,
            is_archived=False,
        ).update(is_archived=True, updated_at=timezone.now())

    subcategories = (
        _load_subcategories(profile_id, category.id)
        if category.parent_id is None
        else []
    )
    return _serialize_category(category, subcategories=subcategories)


def delete_category(profile_id: int, category_id: int) -> None:
    category = Category.objects.filter(
        id=category_id,
        profile_id=profile_id,
    ).first()
    if category is None:
        raise DomainError(
            detail='Categoria não encontrada.',
            code='CATEGORY_NOT_FOUND',
            status_code=404,
        )
    category.delete()


def _tag_has_transactions_relation() -> bool:
    return any(
        field.name == 'transactions' for field in Tag._meta.get_fields()
    )


def _serialize_tag(tag: Tag, usage_count: int = 0) -> TagOut:
    return TagOut(
        id=tag.id,
        name=tag.name,
        color=tag.color,
        is_archived=tag.is_archived,
        usage_count=usage_count,
    )


def list_tags(
    profile_id: int,
    include_archived: bool = False,
) -> list[TagOut]:
    queryset = Tag.objects.filter(profile_id=profile_id)
    if not include_archived:
        queryset = queryset.filter(is_archived=False)

    has_transactions = _tag_has_transactions_relation()
    if has_transactions:
        queryset = queryset.annotate(
            usage_count=Count('transactions', distinct=True)
        )

    tags = queryset.order_by('name', 'id')
    return [
        _serialize_tag(
            tag,
            usage_count=getattr(tag, 'usage_count', 0)
            if has_transactions
            else 0,
        )
        for tag in tags
    ]


def create_tag(profile_id: int, payload: TagIn) -> TagOut:
    name = _validate_non_empty_name(
        payload.name,
        max_length=60,
        entity_label='tag',
        code='INVALID_TAG_NAME',
    )
    if Tag.objects.filter(profile_id=profile_id, name=name).exists():
        raise DomainError(
            detail='Já existe uma tag com este nome neste perfil.',
            code='DUPLICATE_TAG',
            status_code=409,
        )

    tag = Tag.objects.create(
        profile_id=profile_id,
        name=name,
        color=payload.color.strip() or '#64748B',
    )
    return _serialize_tag(tag, usage_count=0)


def update_tag(
    profile_id: int,
    tag_id: int,
    payload: TagPatchIn,
) -> TagOut:
    queryset = Tag.objects.filter(id=tag_id, profile_id=profile_id)
    has_transactions = _tag_has_transactions_relation()
    if has_transactions:
        queryset = queryset.annotate(
            usage_count=Count('transactions', distinct=True)
        )
    tag = queryset.first()
    if tag is None:
        raise DomainError(
            detail='Tag não encontrada.',
            code='TAG_NOT_FOUND',
            status_code=404,
        )

    update_fields: list[str] = []

    if payload.name is not None:
        name = _validate_non_empty_name(
            payload.name,
            max_length=60,
            entity_label='tag',
            code='INVALID_TAG_NAME',
        )
        duplicate_exists = (
            Tag.objects.filter(profile_id=profile_id, name=name)
            .exclude(id=tag.id)
            .exists()
        )
        if duplicate_exists:
            raise DomainError(
                detail='Já existe uma tag com este nome neste perfil.',
                code='DUPLICATE_TAG',
                status_code=409,
            )
        tag.name = name
        update_fields.append('name')

    if payload.color is not None:
        tag.color = payload.color.strip() or '#64748B'
        update_fields.append('color')

    if payload.is_archived is not None:
        tag.is_archived = payload.is_archived
        update_fields.append('is_archived')

    if update_fields:
        update_fields.append('updated_at')
        tag.save(update_fields=update_fields)

    usage_count = getattr(tag, 'usage_count', 0) if has_transactions else 0
    return _serialize_tag(tag, usage_count=usage_count)


def delete_tag(profile_id: int, tag_id: int) -> None:
    tag = Tag.objects.filter(id=tag_id, profile_id=profile_id).first()
    if tag is None:
        raise DomainError(
            detail='Tag não encontrada.',
            code='TAG_NOT_FOUND',
            status_code=404,
        )
    tag.delete()
