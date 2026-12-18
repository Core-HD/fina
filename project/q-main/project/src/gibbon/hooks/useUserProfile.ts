import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import { fetchUserProfile, type UserProfile } from '../services/api/profile';

export function useUserProfile(username: string): { profile: UserProfile | null; error: string | null } {
  const token = useAuthStore((state) => state.token);
  const [state, setState] = useState<{ profile: UserProfile | null; error: string | null }>({
    profile: null,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    setState({ profile: null, error: null });
    fetchUserProfile(username, token)
      .then((profile) => {
        if (!cancelled) setState({ profile, error: null });
      })
      .catch(() => {
        if (!cancelled) setState({ profile: null, error: 'Не удалось загрузить профиль' });
      });
    return () => {
      cancelled = true;
    };
  }, [username, token]);

  // Перезагрузка при событиях user_profile_updated / user_avatar_updated
  // (счётчик в сторе), чтобы панель показывала актуальные данные.
  const userId = state.profile?.user_id ?? null;
  const version = useChatStore((s) => (userId !== null ? s.profileVersion[userId] ?? 0 : 0));
  const [lastVersion, setLastVersion] = useState(version);
  useEffect(() => {
    if (version === lastVersion) return;
    setLastVersion(version);
    let cancelled = false;
    fetchUserProfile(username, token)
      .then((profile) => {
        if (!cancelled) setState({ profile, error: null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [version, lastVersion, username, token]);

  return state;
}
