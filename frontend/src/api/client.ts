import { ApiError, type ApiErrorPayload } from '@/types/common';

const ACTIVE_PROFILE_STORAGE_KEY = 'mf_active_profile_id';
const MUTABLE_HTTP_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function getCsrfToken(): string | null {
  if (typeof document === 'undefined' || !document.cookie) {
    return null;
  }
  const cookieEntry = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('csrftoken='));
  if (!cookieEntry) {
    return null;
  }
  const rawValue = cookieEntry.slice('csrftoken='.length);
  return rawValue ? decodeURIComponent(rawValue) : null;
}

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

  const method = (rest.method ?? 'GET').toUpperCase();
  if (MUTABLE_HTTP_METHODS.has(method) && !headers.has('X-CSRFToken')) {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      headers.set('X-CSRFToken', csrfToken);
    }
  }

  const resolvedProfileId = profileId ?? getStoredProfileId();
  if (resolvedProfileId !== null) {
    headers.set('X-Profile-Id', String(resolvedProfileId));
  }

  const response = await fetch(url.pathname + url.search, {
    ...rest,
    credentials: 'same-origin',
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
    const isAuthRoute = path === '/auth' || path.startsWith('/auth/');
    if (response.status === 401 && !isAuthRoute) {
      window.dispatchEvent(new CustomEvent('mf:unauthorized'));
    }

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
