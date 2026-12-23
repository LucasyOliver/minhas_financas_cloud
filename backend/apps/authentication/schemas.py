from ninja import Schema


class UserOut(Schema):
    id: int
    username: str
    email: str
    first_name: str
    last_name: str


class AuthMeOut(Schema):
    authenticated: bool
    auth_required: bool
    user: UserOut | None = None


class CsrfOut(Schema):
    csrf_token: str


class LoginIn(Schema):
    username: str
    password: str


class ChangePasswordIn(Schema):
    current_password: str
    new_password: str


class StatusOut(Schema):
    status: str
