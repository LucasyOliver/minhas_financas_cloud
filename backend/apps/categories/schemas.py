from typing import Literal

from ninja import Schema
from pydantic import Field

CategoryType = Literal['expense', 'income']
CategoryDateReference = Literal['due', 'transaction', 'effective']


class CategoryIn(Schema):
    name: str
    type: CategoryType
    parent_id: int | None = None
    icon: str = 'tag'
    color: str = '#64748B'


class CategoryPatchIn(Schema):
    name: str | None = None
    icon: str | None = None
    color: str | None = None


class CategoryArchiveIn(Schema):
    is_archived: bool | None = None


class CategoryOut(Schema):
    id: int
    parent_id: int | None
    name: str
    type: CategoryType
    icon: str
    color: str
    is_archived: bool
    monthly_total_cents: int | None = None
    subcategories: list['CategoryOut'] = Field(default_factory=list)


CategoryOut.model_rebuild()


class TagIn(Schema):
    name: str
    color: str = '#64748B'


class TagPatchIn(Schema):
    name: str | None = None
    color: str | None = None
    is_archived: bool | None = None


class TagArchiveIn(Schema):
    is_archived: bool | None = None


class TagOut(Schema):
    id: int
    name: str
    color: str
    is_archived: bool
    usage_count: int = 0
