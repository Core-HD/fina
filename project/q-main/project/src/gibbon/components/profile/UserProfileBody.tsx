import { Fragment, useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Avatar } from '../common/Avatar';
import { useUserProfile } from '../../hooks/useUserProfile';
import { fetchUserProfile } from '../../services/api/profile';
import type { UserProfile } from '../../services/api/profile';
import type { UserStatus } from '../../types/api';
import { getAvatarUrl } from '../../services/api/media';
import { useAuthStore } from '../../store/authStore';
import { useChatStore } from '../../store/chatStore';
import { useContactsStore } from '../../store/contactsStore';
import { canViewField } from '../../utils/privacy';

interface DetailRow {
  label: string;
  value: string;
}

function formatBirthday(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
}

function profileRows(profile: UserProfile): DetailRow[] {
  const rows: DetailRow[] = [];

  if (profile.showEmail && profile.email) {
    rows.push({ label: 'Email', value: profile.email });
  }

  if (profile.showBio && profile.bio) {
    rows.push({ label: 'О себе', value: profile.bio });
  }

  if (profile.showBirthday && profile.birthday) {
    rows.push({
      label: 'День рождения',
      value: formatBirthday(profile.birthday),
    });
  }

  return rows;
}

interface UserProfileBodyProps {
  username: string;
  fallbackName: string;
  status?: UserStatus | null;
}

const avatarViewerBackdrop: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 10000,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'rgba(0, 0, 0, 0.82)',
  backdropFilter: 'blur(8px)',
};

const avatarViewerImage: CSSProperties = {
  display: 'block',
  maxWidth: 'min(90vw, 700px)',
  maxHeight: '85vh',
  objectFit: 'contain',
  borderRadius: 16,
  boxShadow: '0 12px 60px rgba(0, 0, 0, 0.45)',
};

const avatarViewerClose: CSSProperties = {
  position: 'absolute',
  top: 20,
  right: 24,
  width: 42,
  height: 42,
  border: 'none',
  borderRadius: '50%',
  background: 'rgba(255,255,255,0.16)',
  color: '#fff',
  fontSize: 28,
  lineHeight: 1,
  cursor: 'pointer',
};

export function UserProfileBody({
  username,
  fallbackName,
  status = null,
}: UserProfileBodyProps) {
  const { profile, error } = useUserProfile(username);

  const token = useAuthStore((state) => state.token);
  const myId = useAuthStore((state) => state.user?.id ?? null);

  const realtimeProfile = useChatStore((state) =>
    profile?.user_id != null
      ? state.userProfiles[profile.user_id]
      : undefined,
  );

  const profileVersion = useChatStore((state) =>
    profile?.user_id != null
      ? state.profileVersion[profile.user_id] ?? 0
      : 0,
  );

  const isContact = useContactsStore((state) =>
    profile?.user_id != null
      ? state.contacts.some((c) => c.contactUserId === profile.user_id)
      : false,
  );

  const mergedProfile: UserProfile | null = profile
    ? {
        ...profile,
        name: realtimeProfile?.name ?? profile.name,
        username: realtimeProfile?.username ?? profile.username,
        bio: realtimeProfile?.bio !== undefined ? realtimeProfile.bio : profile.bio,
        birthday: realtimeProfile?.birthday !== undefined ? realtimeProfile.birthday : profile.birthday,
        avatar_media_id:
          realtimeProfile?.avatar_media_id !== undefined
            ? realtimeProfile.avatar_media_id
            : profile.avatar_media_id,
      }
    : null;
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false);

  const name = mergedProfile?.name || fallbackName;
  const displayUsername = mergedProfile?.username || username;

  // Настройки «Кто видит …» из событий профиля: владелец видит всё,
  // остальные — согласно значениям nobody / only_contacts / everyone.
  const isSelf = mergedProfile?.user_id != null && mergedProfile.user_id === myId;
  const showEmail = canViewField(realtimeProfile?.is_email_hidden, isSelf, isContact);
  const showBio = canViewField(realtimeProfile?.is_bio_hidden, isSelf, isContact);
  const showBirthday = canViewField(realtimeProfile?.is_birthday_hidden, isSelf, isContact);

  const rows = mergedProfile ? profileRows({ ...mergedProfile, showEmail, showBio, showBirthday }) : [];

  const hasRealtimeAvatarUrl =
    realtimeProfile != null &&
    Object.prototype.hasOwnProperty.call(
      realtimeProfile,
      'avatar_url',
    );

  const avatarHiddenByPrivacy = !canViewField(realtimeProfile?.is_avatar_hidden, isSelf, isContact);

  const displayedAvatarUrl = avatarHiddenByPrivacy
    ? null
    : hasRealtimeAvatarUrl
      ? realtimeProfile.avatar_url ?? null
      : avatarUrl;

  useEffect(() => {
    let active = true;

    setAvatarUrl(null);

    if (
      mergedProfile?.avatar_media_id &&
      mergedProfile.avatar_media_id !== '__mine__'
    ) {
      fetchUserProfile(displayUsername, token)
        .then(async (fullProfile) => {
          if (!active) return;

          const id = fullProfile.user_id;

          if (!Number.isSafeInteger(id) || id === null || id <= 0) return;

          const url = await getAvatarUrl(id, token);

          if (active) {
            setAvatarUrl(url);
          }
        })
        .catch(() => {
          if (active) setAvatarUrl(null);
        });
    } else if (mergedProfile?.avatar_media_id && myId !== null) {
      getAvatarUrl(myId, token)
        .then((url) => {
          if (active) setAvatarUrl(url);
        })
        .catch(() => {
          if (active) setAvatarUrl(null);
        });
    }

    return () => {
      active = false;
    };
  }, [myId, mergedProfile?.avatar_media_id, token, displayUsername, profileVersion]);

  useEffect(() => {
    if (!avatarPreviewOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAvatarPreviewOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [avatarPreviewOpen]);

  return (
    <>
      <div className="profile-dialog__hero">
        <button
          type="button"
          onClick={() => setAvatarPreviewOpen(true)}
          aria-label="Открыть аватар"
          title="Увеличить аватар"
          style={{
            display: 'inline-flex',
            padding: 0,
            border: 0,
            borderRadius: '50%',
            background: 'transparent',
            cursor: 'pointer',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              borderRadius: '50%',
              transition: 'transform 180ms ease',
            }}
            onMouseEnter={(event) => {
              event.currentTarget.style.transform = 'scale(1.07)';
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.transform = 'scale(1)';
            }}
          >
            <Avatar
              name={name}
              size={72}
              status={status}
              imageUrl={displayedAvatarUrl}
              avatarMediaId={mergedProfile?.avatar_media_id ?? null}
              {...(mergedProfile?.user_id != null ? { userId: mergedProfile.user_id } : {})}
            />
          </span>
        </button>

        <h3>{name}</h3>
        <span className="muted">@{displayUsername}</span>
      </div>

      {error && <p className="field-error">{error}</p>}

      {!mergedProfile && !error && (
        <p className="muted">Загрузка...</p>
      )}

      {rows.length > 0 && (
        <dl className="profile-dialog__details">
          {rows.map((row) => (
            <Fragment key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </Fragment>
          ))}
        </dl>
      )}

      {avatarPreviewOpen && (
        <div
          style={avatarViewerBackdrop}
          onClick={() => setAvatarPreviewOpen(false)}
          role="presentation"
        >
          <button
            type="button"
            style={avatarViewerClose}
            onClick={() => setAvatarPreviewOpen(false)}
            aria-label="Закрыть просмотр аватара"
          >
            ×
          </button>

          <div
            onClick={(event) => event.stopPropagation()}
            role="presentation"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {displayedAvatarUrl && (
              <img
                src={displayedAvatarUrl}
                alt={`Аватар ${name}`}
                style={avatarViewerImage}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}