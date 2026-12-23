export interface AuthUserOut {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
}

export interface AuthMeOut {
  authenticated: boolean;
  auth_required: boolean;
  user: AuthUserOut | null;
}

export interface CsrfTokenOut {
  csrf_token: string;
}

export interface LoginIn {
  username: string;
  password: string;
}

export interface ChangePasswordIn {
  current_password: string;
  new_password: string;
}

export interface ChangePasswordOut {
  status: string;
}
