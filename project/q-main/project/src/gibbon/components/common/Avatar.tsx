import { useEffect, useState } from 'react';
import { fetchMediaPreview, getAvatarUrl, getChatAvatarUrl } from '../../services/api/media';
import { useAuthStore } from '../../store/authStore';
import { useChatStore } from '../../store/chatStore';
import { useContactsStore } from '../../store/contactsStore';
import { canViewField } from '../../utils/privacy';
import { initialsOf } from '../../utils/format';
import type { UserStatus } from '../../types/api';

interface AvatarProps {
  name: string;
  size?: number;
  status?: UserStatus | null;
  imageUrl?: string | null;
  avatarMediaId?: string | null;
  userId?: number | undefined;
  chatId?: string | undefined;
}

const hues = [
  '#19c982',
  '#b9f77c',
  '#0e8a5b',
  '#7fd6b0',
  '#d9e86b',
  '#4fb89a',
];

const urlCache = new Map<string, string | null>();

function hueFor(name: string): string {
  const sum = [...name].reduce(
    (total, char) => total + char.charCodeAt(0),
    0,
  );

  return hues[sum % hues.length] ?? hues[0]!;
}

export function Avatar({
  name,
  size = 40,
  status = null,
  imageUrl = null,
  avatarMediaId = null,
  userId,
  chatId,
}: AvatarProps) {
  const token = useAuthStore((state) => state.token);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const isContact = useContactsStore((state) =>
    userId !== undefined ? state.contacts.some((c) => c.contactUserId === userId) : false,
  );

  const realtimeProfile = useChatStore((state) =>
    userId !== undefined ? state.userProfiles[userId] : undefined,
  );

  // Настройка «Кто видит аватар» из user_avatar_updated / user_profile_updated.
  const avatarHidden =
    userId !== undefined &&
    !canViewField(realtimeProfile?.is_avatar_hidden, userId === myId, isContact);

  // Увеличивается при chat_avatar_updated / chat_avatar_deleted: заставляет
  // перезапросить подписанную ссылку (старая живёт ~5 минут).
  const chatAvatarVersion = useChatStore((state) =>
    chatId !== undefined ? state.chatAvatarVersion[chatId] ?? 0 : 0,
  );
  const chatAvatarVersionKey = `${chatId ?? ''}:${chatAvatarVersion}`;

  const hasRealtimeAvatarUrl =
    realtimeProfile != null &&
    Object.prototype.hasOwnProperty.call(
      realtimeProfile,
      'avatar_url',
    );

  const hasRealtimeMediaId =
    realtimeProfile != null &&
    Object.prototype.hasOwnProperty.call(
      realtimeProfile,
      'avatar_media_id',
    );

  // Для групп ссылка всегда берётся из GET /api/v1/media/{chat_id}/avatar:
  // подписанные S3-ссылки живут ~5 минут, хранить их в состоянии нельзя.
  const effectiveImageUrl =
    avatarHidden
      ? null
      : chatId !== undefined
        ? imageUrl
        : hasRealtimeAvatarUrl
          ? realtimeProfile?.avatar_url ?? null
          : imageUrl;

  const effectiveMediaId =
    !avatarHidden && userId !== undefined && hasRealtimeMediaId
      ? realtimeProfile?.avatar_media_id ?? null
      : avatarMediaId;

  const cacheKey = effectiveMediaId
    ? `media:${effectiveMediaId}`
    : userId !== undefined
      ? `user:${userId}:${token ?? ''}`
      : chatId !== undefined
        ? `chat:${chatId}:${token ?? ''}`
        : null;

  // Ссылки на аватары групп подписаны и живут ~5 минут, поэтому кэшировать
  // их бессрочно нельзя — при отрисовке запрашивается свежая ссылка.
  const [chatAvatarUrl, setChatAvatarUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    if (chatId === undefined || effectiveImageUrl !== null || avatarHidden) {
      setChatAvatarUrl(null);
      return;
    }

    const tokenForChat = token ?? useAuthStore.getState().token;

    async function load() {
      try {
        const url = await getChatAvatarUrl(chatId!, tokenForChat);
        if (active) setChatAvatarUrl(url);
      } catch {
        if (active) setChatAvatarUrl(null);
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [chatId, effectiveImageUrl, avatarHidden, token, chatAvatarVersionKey]);

  const [loaded, setLoaded] = useState<{
    key: string;
    url: string | null;
  } | null>(null);

  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    setBrokenUrl(null);

    if (effectiveImageUrl || avatarHidden || !cacheKey || chatId !== undefined) {
      setLoaded(null);

      return () => {
        active = false;
      };
    }

    if (urlCache.has(cacheKey)) {
      setLoaded({
        key: cacheKey,
        url: urlCache.get(cacheKey) ?? null,
      });

      return () => {
        active = false;
      };
    }

    setLoaded(null);

    async function load() {
      try {
        const url = effectiveMediaId
          ? await fetchMediaPreview(effectiveMediaId)
          : userId !== undefined
            ? await getAvatarUrl(userId, token)
            : null;

        urlCache.set(cacheKey!, url);

        if (active) {
          setLoaded({ key: cacheKey!, url });
        }
      } catch {
        urlCache.set(cacheKey!, null);

        if (active) {
          setLoaded({ key: cacheKey!, url: null });
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [
    effectiveImageUrl,
    effectiveMediaId,
    avatarHidden,
    cacheKey,
    userId,
    token,
  ]);

  const color = hueFor(name);

  const currentUrl =
    effectiveImageUrl ??
    (chatId !== undefined
      ? chatAvatarUrl
      : loaded?.key === cacheKey
        ? loaded.url
        : null);

  const displayUrl =
    currentUrl && brokenUrl !== currentUrl
      ? currentUrl
      : null;

  return (
    <span
      className="avatar"
      style={{ width: size, height: size }}
    >
      <span
        className="avatar__circle"
        style={{
          background: `linear-gradient(135deg, ${color}, #0a2016)`,
          fontSize: size * 0.36,
        }}
      >
        {displayUrl ? (
          <img
            key={displayUrl}
            className="avatar__photo"
            src={displayUrl}
            alt={name}
            loading="lazy"
            onError={() => setBrokenUrl(displayUrl)}
          />
        ) : (
          initialsOf(name)
        )}
      </span>

      {status && (
        <span
          className={`avatar__status avatar__status--${status}`}
          aria-label={status === 'online' ? 'В сети' : 'Не в сети'}
        />
      )}
    </span>
  );
}