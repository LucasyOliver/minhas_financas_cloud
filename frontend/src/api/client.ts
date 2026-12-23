import { ApiError, type ApiErrorPayload } from '@/types/common';

const ACTIVE_PROFILE_STORAGE_KEY = 'mf_active_profile_id';

export function getStoredProfileId(): number | null {
  const raw = window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function setStoredProfileId(profileId: number | null): void {
  if (profileId === null) {
    window.localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
  } else {
    window.localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, String(profileId));
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  params?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  profileId?: number | null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { params, body, profileId, headers: customHeaders, ...rest } = options;

  const url = new URL(`/api/v1${path}`, window.location.origin);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const headers = new Headers(customHeaders);
  if (body !== undefined && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const resolvedProfileId = profileId ?? getStoredProfileId();
  if (resolvedProfileId !== null) {
    headers.set('X-Profile-Id', String(resolvedProfileId));
  }

  const response = await fetch(url.pathname + url.search, {
    ...rest,
    headers,
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const payload: ApiErrorPayload =
      typeof data === 'object' && data !== null && 'detail' in data
        ? (data as ApiErrorPayload)
        : {
            code: 'HTTP_ERROR',
            detail: typeof data === 'string' && data ? data : `Erro HTTP ${response.status}`,
          };
    throw new ApiError(response.status, payload.code ?? 'HTTP_ERROR', payload.detail, payload);
  }

  return data as T;
}
