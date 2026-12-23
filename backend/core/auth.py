from typing import Any

from django.conf import settings
from django.http import HttpRequest
from ninja.security import SessionAuth


class CloudSessionAuth(SessionAuth):
    """Autenticação por sessão Django com bypass via AUTH_REQUIRED."""

    def __call__(self, request: HttpRequest) -> Any | None:
        if not settings.AUTH_REQUIRED:
            return True
        if not request.user.is_authenticated:
            return None
        return super().__call__(request)
