from datetime import date, datetime

from ninja import Schema


class NoteCreateIn(Schema):
    title: str
    content: str = ''
    color: str = '#3B82F6'
    is_pinned: bool = False
    reminder_date: date | None = None


class NotePatchIn(Schema):
    title: str | None = None
    content: str | None = None
    color: str | None = None
    is_pinned: bool | None = None
    reminder_date: date | None = None
    clear_reminder_date: bool = False
    is_archived: bool | None = None


class NotePinIn(Schema):
    is_pinned: bool | None = None


class NoteArchiveIn(Schema):
    is_archived: bool | None = None


class NoteOut(Schema):
    id: int
    title: str
    content: str
    color: str
    is_pinned: bool
    reminder_date: date | None
    is_archived: bool
    created_at: datetime
    updated_at: datetime


class NotesSummaryOut(Schema):
    active_count: int
    pinned_count: int
    archived_count: int


class NotesListOut(Schema):
    items: list[NoteOut]
    summary: NotesSummaryOut
