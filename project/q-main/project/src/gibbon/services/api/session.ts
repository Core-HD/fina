import { API_BASE_URL, TOKEN_STORAGE_KEY } from '../../config';

type AccessTokenListener = (token: string | null) => void;

const listeners = new Set<AccessTokenListener>();
let refreshInFlight: Promise<string | null> | null = null;

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function storeToken(token: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function subscribeAccessToken(listener: AccessTokenListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function refreshAccessToken(): Promise<string | null> {
  refreshInFlight ??= performRefresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function performRefresh(): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return null;
  }

  const token = response.ok ? await readAccessToken(response) : null;
  if (token === null) {
    clearStoredToken();
    listeners.forEach((listener) => listener(null));
    return null;
  }
  storeToken(token);
  listeners.forEach((listener) => listener(token));
  return token;
}

async function readAccessToken(response: Response): Promise<string | null> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload === 'object' && payload !== null && 'access_token' in payload) {
      const token = payload.access_token;
      if (typeof token === 'string' && token.length > 0) return token;
    }
  } catch {
    return null;
  }
  return null;
}
