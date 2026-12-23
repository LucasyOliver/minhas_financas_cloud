from datetime import datetime

from ninja import Schema
from pydantic import Field


class ProfileIn(Schema):
    name: str = Field(..., min_length=1, max_length=80)
    icon: str = Field(default='user', min_length=1, max_length=40)
    color: str = Field(default='#2563EB', min_length=1, max_length=20)
    is_default: bool = False


class ProfilePatchIn(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    icon: str | None = Field(default=None, min_length=1, max_length=40)
    color: str | None = Field(default=None, min_length=1, max_length=20)
    is_default: bool | None = None


class ProfileOut(Schema):
    id: int
    name: str
    icon: str
    color: str
    is_default: bool
    is_archived: bool
    created_at: datetime
