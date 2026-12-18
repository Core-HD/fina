import { apiRequest } from './client';

export interface MyProfile {
  bio: string;
  birthday: string | null;
  email: string;
  name: string;
  username: string;
  avatar_media_id?: string | null;
}

export type ProfileField = 'bio' | 'birthday' | 'name' | 'username' | 'avatar' | 'email';

export interface UserProfile {
  name: string;
  username: string;
  bio: string | null;
  birthday: string | null;
  email: string | null;
  avatar_media_id: string | null;
  user_id: number | null;
  /** Viewer-specific visibility, computed client-side from privacy settings. */
  showEmail?: boolean;
  showBio?: boolean;
  showBirthday?: boolean;
}

function toUserProfile(payload: unknown): UserProfile {
  if (typeof payload !== 'object' || payload === null) throw new Error('INVALID_PROFILE');
  const record = payload as Record<string, unknown>;
  if (typeof record['name'] !== 'string' || typeof record['username'] !== 'string') throw new Error('INVALID_PROFILE');
  return {
    name: record['name'],
    username: record['username'],
    bio: typeof record['bio'] === 'string' ? record['bio'] : null,
    birthday: typeof record['birthday'] === 'string' ? record['birthday'] : null,
    email: typeof record['email'] === 'string' ? record['email'] : null,
    avatar_media_id: typeof record['avatar_media_id'] === 'string' ? record['avatar_media_id'] : null,
    user_id: typeof record['user_id'] === 'number' ? record['user_id'] : null,
  };
}

export async function fetchUserProfile(username: string, token: string | null): Promise<UserProfile> {
  const payload = await apiRequest(`/api/v1/profile/${encodeURIComponent(username)}`, { token });
  return toUserProfile(payload);
}

export async function fetchMyProfile(token: string | null): Promise<MyProfile> {
  return (await apiRequest('/api/v1/profile/me', { token })) as MyProfile;
}

export async function updateProfileField(
  field: ProfileField,
  value: string | null,
  token: string | null,
): Promise<void> {
  let path = '/api/v1/users/me';
  let method: 'PATCH' | 'PUT' = 'PATCH';

  if (field === 'bio' || field === 'birthday') {
    path = '/api/v1/profile/edit';
  } else if (field === 'username' || field === 'name') {
    path = '/api/v1/settings/privacy-update';
  } else if (field === 'avatar') {
    path = '/api/v1/media/avatar';
    method = 'PUT';
  }

  await apiRequest(path, {
    method,
    body: { [field]: value },
    token,
  });
}

