from typing import Any

from ninja import Schema


class ErrorOut(Schema):
    code: str
    detail: str
    errors: list[dict[str, Any]] | None = None


class DomainError(Exception):
    def __init__(
        self,
        detail: str,
        code: str = 'DOMAIN_ERROR',
        status_code: int = 400,
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code
        self.status_code = status_code
