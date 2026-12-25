from core.context import resolve_profile_id
from django.http import HttpRequest
from ninja import Router, Status

from apps.notes import services
from apps.notes.schemas import (
    NoteArchiveIn,
    NoteCreateIn,
    NoteOut,
    NotePatchIn,
    NotePinIn,
    NotesListOut,
)

router = Router(tags=['Notes'])


@router.get('', response=NotesListOut)
def list_notes(
    request: HttpRequest,
    include_archived: bool = False,
    only_pinned: bool = False,
    search: str | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.list_notes(
        profile_id=resolved_profile_id,
        include_archived=include_archived,
        only_pinned=only_pinned,
        search=search,
    )


@router.post('', response={201: NoteOut})
def create_note(
    request: HttpRequest,
    payload: NoteCreateIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    note = services.create_note(
        profile_id=resolved_profile_id,
        payload=payload,
    )
    return Status(201, note)


@router.get('/{note_id}', response=NoteOut)
def get_note_detail(
    request: HttpRequest,
    note_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.get_note_detail(
        profile_id=resolved_profile_id,
        note_id=note_id,
    )


@router.patch('/{note_id}', response=NoteOut)
def update_note(
    request: HttpRequest,
    note_id: int,
    payload: NotePatchIn,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.update_note(
        profile_id=resolved_profile_id,
        note_id=note_id,
        payload=payload,
    )


@router.delete('/{note_id}', response={204: None})
def delete_note(
    request: HttpRequest,
    note_id: int,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    services.delete_note(
        profile_id=resolved_profile_id,
        note_id=note_id,
    )
    return Status(204, None)


@router.post('/{note_id}/pin', response=NoteOut)
def pin_note(
    request: HttpRequest,
    note_id: int,
    payload: NotePinIn | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.pin_note(
        profile_id=resolved_profile_id,
        note_id=note_id,
        payload=payload,
    )


@router.post('/{note_id}/archive', response=NoteOut)
def archive_note(
    request: HttpRequest,
    note_id: int,
    payload: NoteArchiveIn | None = None,
    profile_id: int | None = None,
):
    resolved_profile_id = resolve_profile_id(request, profile_id=profile_id)
    return services.archive_note(
        profile_id=resolved_profile_id,
        note_id=note_id,
        payload=payload,
    )
