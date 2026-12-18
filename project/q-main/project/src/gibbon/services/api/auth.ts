import type { UserRead } from '../../types/api';
import { apiRequest } from './client';
import { parseUser } from './parsers';

export interface RegisterInput {
  email: string;
  password: string;
  username: string;
  name: string;
}

export async function login(email: string, password: string): Promise<string> {
  const payload = await apiRequest('/api/v1/auth/login', {
    method: 'POST',
    form: { username: email, password },
    credentials: 'include',
  });
  if (typeof payload !== 'object' || payload === null || !('access_token' in payload)) {
    throw new Error('Unexpected login response');
  }
  const token = (payload as { access_token: unknown }).access_token;
  if (typeof token !== 'string') throw new Error('Unexpected login response');
  return token;
}

export async function register(input: RegisterInput): Promise<UserRead> {
  const payload = await apiRequest('/api/v1/auth/register', { method: 'POST', body: input });
  return parseUser(payload);
}

export async function requestVerifyToken(email: string): Promise<void> {
  await apiRequest('/api/v1/auth/request-verify-token', { method: 'POST', body: { email } });
}

export async function verifyAccount(token: string): Promise<void> {
  await apiRequest('/api/v1/auth/verify', { method: 'POST', body: { token } });
}

export async function fetchCurrentUser(token: string): Promise<UserRead> {
  const payload = await apiRequest('/api/v1/users/me', { token });
  return parseUser(payload);
}

export async function logout(token: string): Promise<void> {
  await apiRequest('/api/v1/auth/logout', { method: 'POST', token, credentials: 'include', skipRefresh: true });
}
