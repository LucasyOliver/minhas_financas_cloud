from core.context import resolve_profile_id
from django.http import HttpRequest
from ninja import Router

from apps.categories.schemas import (
    CategoryArchiveIn,
    CategoryDateReference,
    CategoryIn,
    CategoryOut,
    CategoryPatchIn,
    CategoryType,
    TagArchiveIn,
    TagIn,
    TagOut,
    TagPatchIn,
)
from apps.categories.services import (
    archive_category,
    archive_tag,
    create_category,
    create_tag,
    delete_category,
    delete_tag,
    list_categories_tree,
    list_tags,
    update_category,
    update_tag,
)

categories_router = Router(tags=['Categories'])
tags_router = Router(tags=['Tags'])


@categories_router.get('', response=list[CategoryOut])
def get_categories(
    request: HttpRequest,
    type: CategoryType | None = None,
    include_archived: bool = False,
    year: int | None = None,
    month: int | None = None,
    include_pending: bool = True,
    date_reference: CategoryDateReference = 'due',
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    return list_categories_tree(
        profile_id=resolved_profile_id,
        category_type=type,
        include_archived=include_archived,
        year=year,
        month=month,
        include_pending=include_pending,
        date_reference=date_reference,
    )


@categories_router.post('', response={201: CategoryOut})
def post_category(
    request: HttpRequest,
    payload: CategoryIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    return 201, create_category(resolved_profile_id, payload)


@categories_router.patch('/{category_id}', response=CategoryOut)
def patch_category(
    request: HttpRequest,
    category_id: int,
    payload: CategoryPatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    return update_category(resolved_profile_id, category_id, payload)


@categories_router.post('/{category_id}/archive', response=CategoryOut)
def post_archive_category(
    request: HttpRequest,
    category_id: int,
    payload: CategoryArchiveIn | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    target_archived = payload.is_archived if payload is not None else None
    return archive_category(
        resolved_profile_id,
        category_id,
        is_archived=target_archived,
    )


@categories_router.delete('/{category_id}', response={204: None})
def remove_category(
    request: HttpRequest,
    category_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    delete_category(resolved_profile_id, category_id)
    return 204, None


@tags_router.get('', response=list[TagOut])
def get_tags(
    request: HttpRequest,
    include_archived: bool = False,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    return list_tags(
        profile_id=resolved_profile_id,
        include_archived=include_archived,
    )


@tags_router.post('', response={201: TagOut})
def post_tag(
    request: HttpRequest,
    payload: TagIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    return 201, create_tag(resolved_profile_id, payload)


@tags_router.patch('/{tag_id}', response=TagOut)
def patch_tag(
    request: HttpRequest,
    tag_id: int,
    payload: TagPatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    return update_tag(resolved_profile_id, tag_id, payload)


@tags_router.post('/{tag_id}/archive', response=TagOut)
def post_archive_tag(
    request: HttpRequest,
    tag_id: int,
    payload: TagArchiveIn | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    target_archived = payload.is_archived if payload is not None else None
    return archive_tag(
        resolved_profile_id,
        tag_id,
        is_archived=target_archived,
    )


@tags_router.delete('/{tag_id}', response={204: None})
def remove_tag(
    request: HttpRequest,
    tag_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id)
    delete_tag(resolved_profile_id, tag_id)
    return 204, None
