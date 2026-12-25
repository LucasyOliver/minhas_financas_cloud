from core.exceptions import DomainError
from django.db import transaction

from apps.notes.models import FinancialNote
from apps.notes.schemas import (
    NoteArchiveIn,
    NoteCreateIn,
    NoteOut,
    NotePatchIn,
    NotePinIn,
    NotesListOut,
    NotesSummaryOut,
)


def _serialize_note(note: FinancialNote) -> NoteOut:
    return NoteOut(
        id=note.id,
        title=note.title,
        content=note.content,
        color=note.color,
        is_pinned=note.is_pinned,
        reminder_date=note.reminder_date,
        is_archived=note.is_archived,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


def _get_note_or_404(profile_id: int, note_id: int) -> FinancialNote:
    note = FinancialNote.objects.filter(
        pk=note_id,
        profile_id=profile_id,
    ).first()
    if note is None:
        raise DomainError(
            detail='Nota financeira não encontrada.',
            code='NOTE_NOT_FOUND',
            status_code=404,
        )
    return note


def _validate_title(raw_title: str | None) -> str:
    cleaned = raw_title.strip() if raw_title is not None else ''
    if not cleaned:
        raise DomainError(
            detail='O título da nota é obrigatório.',
            code='INVALID_NOTE_TITLE',
            status_code=400,
        )
    if len(cleaned) > 140:
        raise DomainError(
            detail='O título da nota deve ter no máximo 140 caracteres.',
            code='INVALID_NOTE_TITLE',
            status_code=400,
        )
    return cleaned


def _validate_color(
    raw_color: str | None,
    *,
    default: str = '#3B82F6',
) -> str:
    cleaned = raw_color.strip() if raw_color is not None else ''
    if not cleaned:
        return default
    if len(cleaned) > 20:
        raise DomainError(
            detail='A cor da nota deve ter no máximo 20 caracteres.',
            code='INVALID_NOTE_COLOR',
            status_code=400,
        )
    return cleaned


def list_notes(
    profile_id: int,
    include_archived: bool = False,
    only_pinned: bool = False,
    search: str | None = None,
) -> NotesListOut:
    all_notes = list(
        FinancialNote.objects.filter(profile_id=profile_id).order_by(
            '-is_pinned',
            '-updated_at',
            '-id',
        )
    )

    active_count = 0
    pinned_count = 0
    archived_count = 0

    for note in all_notes:
        if note.is_archived:
            archived_count += 1
        else:
            active_count += 1
            if note.is_pinned:
                pinned_count += 1

    summary = NotesSummaryOut(
        active_count=active_count,
        pinned_count=pinned_count,
        archived_count=archived_count,
    )

    filtered = all_notes
    if not include_archived:
        filtered = [note for note in filtered if not note.is_archived]

    if only_pinned:
        filtered = [note for note in filtered if note.is_pinned]

    cleaned_search = (search or '').strip().lower()
    if cleaned_search:
        filtered = [
            note
            for note in filtered
            if cleaned_search in note.title.lower()
            or cleaned_search in note.content.lower()
        ]

    return NotesListOut(
        items=[_serialize_note(note) for note in filtered],
        summary=summary,
    )


@transaction.atomic
def create_note(profile_id: int, payload: NoteCreateIn) -> NoteOut:
    title = _validate_title(payload.title)
    color = _validate_color(payload.color)
    content = '' if payload.content is None else payload.content

    note = FinancialNote.objects.create(
        profile_id=profile_id,
        title=title,
        content=content,
        color=color,
        is_pinned=bool(payload.is_pinned),
        reminder_date=payload.reminder_date,
        is_archived=False,
    )
    return _serialize_note(note)


def get_note_detail(profile_id: int, note_id: int) -> NoteOut:
    return _serialize_note(_get_note_or_404(profile_id, note_id))


@transaction.atomic
def update_note(
    profile_id: int,
    note_id: int,
    payload: NotePatchIn,
) -> NoteOut:
    note = _get_note_or_404(profile_id, note_id)
    data = payload.model_dump(exclude_unset=True)

    if 'title' in data:
        note.title = _validate_title(data['title'])

    if 'content' in data:
        note.content = '' if data['content'] is None else data['content']

    if 'color' in data and data['color'] is not None:
        raw_color = data['color'].strip()
        if not raw_color:
            raise DomainError(
                detail='A cor da nota não pode ser vazia.',
                code='INVALID_NOTE_COLOR',
                status_code=400,
            )
        note.color = _validate_color(raw_color)

    if 'is_pinned' in data and data['is_pinned'] is not None:
        note.is_pinned = bool(data['is_pinned'])

    if payload.clear_reminder_date:
        note.reminder_date = None
    elif 'reminder_date' in data:
        note.reminder_date = data['reminder_date']

    if 'is_archived' in data and data['is_archived'] is not None:
        note.is_archived = bool(data['is_archived'])

    note.save()
    return _serialize_note(note)


@transaction.atomic
def delete_note(profile_id: int, note_id: int) -> None:
    note = _get_note_or_404(profile_id, note_id)
    note.delete()


@transaction.atomic
def pin_note(
    profile_id: int,
    note_id: int,
    payload: NotePinIn | None = None,
) -> NoteOut:
    note = _get_note_or_404(profile_id, note_id)
    if payload is None or payload.is_pinned is None:
        note.is_pinned = not note.is_pinned
    else:
        note.is_pinned = bool(payload.is_pinned)
    note.save(update_fields=['is_pinned', 'updated_at'])
    return _serialize_note(note)


@transaction.atomic
def archive_note(
    profile_id: int,
    note_id: int,
    payload: NoteArchiveIn | None = None,
) -> NoteOut:
    note = _get_note_or_404(profile_id, note_id)
    if payload is None or payload.is_archived is None:
        note.is_archived = not note.is_archived
    else:
        note.is_archived = bool(payload.is_archived)
    note.save(update_fields=['is_archived', 'updated_at'])
    return _serialize_note(note)
