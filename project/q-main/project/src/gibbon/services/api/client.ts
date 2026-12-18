import { API_BASE_URL } from '../../config';
import { refreshAccessToken } from './session';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly reason: string | null;

  constructor(status: number, code: string, reason: string | null = null) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.reason = reason;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  rawBody?: BodyInit;
  form?: Record<string, string>;
  token?: string | null;
  credentials?: 'include';
  skipRefresh?: boolean;
}

function extractCode(payload: unknown, status: number): string {
  if (typeof payload === 'object' && payload !== null && 'detail' in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === 'string') return detail;
    if (typeof detail === 'object' && detail !== null && 'code' in detail) {
      const code = (detail as { code: unknown }).code;
      if (typeof code === 'string') return code;
    }
  }
  return status === 422 ? 'VALIDATION_ERROR' : 'UNKNOWN_ERROR';
}

function extractReason(payload: unknown): string | null {
  if (typeof payload === 'object' && payload !== null && 'detail' in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === 'object' && detail !== null && 'reason' in detail) {
      const reason = (detail as { reason: unknown }).reason;
      if (typeof reason === 'string') return reason;
    }
  }
  return null;
}

export async function apiRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;
  let rawBody: BodyInit | undefined;
  let formBody: string | undefined;

  if (options.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    formBody = new URLSearchParams(options.form).toString();
  } else if (options.rawBody !== undefined) {
    rawBody = options.rawBody;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const requestBody = formBody ?? rawBody ?? body;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      ...(requestBody !== undefined ? { body: requestBody } : {}),
      credentials: options.credentials ?? 'same-origin',
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }
  const status = response.status;
  if (status === 401 && options.token && !options.skipRefresh) {
    const fresh = await refreshAccessToken();
    if (!fresh) throw new ApiError(401, 'SESSION_EXPIRED');
    return apiRequest(path, { ...options, token: fresh, skipRefresh: true });
  }
  const payload = parseJsonSafely(await response.text());

  if (status < 200 || status >= 300) {
    throw new ApiError(status, extractCode(payload, status), extractReason(payload));
  }
  return payload;
}

function parseJsonSafely(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
