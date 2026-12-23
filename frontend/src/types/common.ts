export interface ApiErrorPayload {
  code: string;
  detail: string;
  errors?: Array<Record<string, unknown>> | null;
}

export class ApiError extends Error {
  status: number;
  code: string;
  payload?: ApiErrorPayload;

  constructor(status: number, code: string, detail: string, payload?: ApiErrorPayload) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export interface HealthOut {
  status: string;
  db_journal_mode: string;
  foreign_keys: boolean;
  default_profile_id: number | null;
  app_version: string;
}
