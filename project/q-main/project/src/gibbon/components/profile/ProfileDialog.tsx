import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Avatar } from '../common/Avatar';
import { useAuthStore } from '../../store/authStore';
import { useChatStore } from '../../store/chatStore';
import type { UserProfilePatch } from '../../types/api';
import { useUiStore } from '../../store/uiStore';
import { ApiError } from '../../services/api/client';
import {
  fetchMyProfile,
  updateProfileField,
  type MyProfile,
  type ProfileField,
} from '../../services/api/profile';
import { PrivacySettingsPanel } from './PrivacySettingsPanel';
import {
  getAvatarUrl,
  removeAvatar,
  uploadAvatar,
} from '../../services/api/media';

type ProfileTab = 'profile' | 'settings';

const PROFILE_TABS: { value: ProfileTab; label: string }[] = [
  { value: 'profile', label: 'Профиль' },
  { value: 'settings', label: 'Настройки' },
];

const CLEARABLE_FIELDS: ProfileField[] = ['bio', 'birthday'];

const FIELD_LABELS: Record<ProfileField, string> = {
  name: 'Имя',
  username: 'Username',
  bio: 'О себе',
  birthday: 'День рождения',
};

function EditableRow({
  field,
  value,
  onSave,
}: {
  field: ProfileField;
  value: string | null;
  onSave: (field: ProfileField, value: string | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setDraft(value ?? '');
    setError(null);
    setEditing(true);
  };

  const persist = async (next: string | null) => {
    setSaving(true);
    setError(null);

    try {
      await onSave(field, next);
      setEditing(false);
    } catch (e) {
      setError(
        e instanceof ApiError
          ? `Ошибка: ${e.code}`
          : 'Не удалось сохранить',
      );
    } finally {
      setSaving(false);
    }
  };

  const save = () =>
    persist(field === 'birthday' && draft === '' ? null : draft);

  const clear = () => persist(field === 'birthday' ? null : '');

  return (
    <>
      <dt>{FIELD_LABELS[field]}</dt>
      <dd>
        {editing ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {field === 'bio' ? (
              <textarea
                className="field"
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            ) : (
              <input
                className="field"
                type={field === 'birthday' ? 'date' : 'text'}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            )}

            {error && <span className="field-error">{error}</span>}

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void save()}
                disabled={saving}
              >
                {saving ? 'Сохраняем...' : 'Сохранить'}
              </button>

              <button
                type="button"
                className="btn-ghost"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                Отмена
              </button>
            </div>
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>
                {value ? value : <span className="muted">не указано</span>}
              </span>

              <div style={{ display: 'flex', gap: 6 }}>
                {CLEARABLE_FIELDS.includes(field) && value && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => void clear()}
                    disabled={saving}
                  >
                    Очистить
                  </button>
                )}

                <button
                  type="button"
                  className="btn-ghost"
                  onClick={start}
                  disabled={saving}
                >
                  Изменить
                </button>
              </div>
            </div>

            {error && <span className="field-error">{error}</span>}
          </div>
        )}
      </dd>
    </>
  );
}

export function ProfileDialog() {
  const open = useUiStore((state) => state.profileOpen);
  const setOpen = useUiStore((state) => state.setProfileOpen);

  const token = useAuthStore((state) => state.token);
  const signOut = useAuthStore((state) => state.signOut);

  const [signingOut, setSigningOut] = useState(false);
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<ProfileTab>('profile');

  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false);

  const avatarInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    setLoadError(null);

    fetchMyProfile(token)
      .then(async (p) => {
        if (cancelled) return;

        setProfile(p);

        const userId = useAuthStore.getState().user?.id;

        const url =
          p.avatar_media_id && userId
            ? await getAvatarUrl(userId, token)
            : null;

        if (!cancelled) {
          setAvatarUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('Не удалось загрузить профиль');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, token]);

  useEffect(() => {
    if (!avatarPreviewOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAvatarPreviewOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [avatarPreviewOpen]);

  const close = () => {
    setAvatarPreviewOpen(false);
    setTab('profile');
    setOpen(false);
  };

  const handleSignOut = async () => {
    setSigningOut(true);

    try {
      await signOut();
      close();
    } finally {
      setSigningOut(false);
    }
  };

  const handleSave = async (
    field: ProfileField,
    value: string | null,
  ) => {
    await updateProfileField(field, value, token);

    const nextValue = value ?? (field === 'bio' ? '' : null);

    setProfile((p) =>
      p
        ? {
            ...p,
            [field]: nextValue,
          }
        : p,
    );

    const userId = useAuthStore.getState().user?.id;

    if (userId != null) {
      const patch: UserProfilePatch = {};

      switch (field) {
        case 'name':
          patch.name = nextValue ?? '';
          break;
        case 'username':
          patch.username = nextValue ?? '';
          break;
        case 'bio':
          patch.bio = nextValue;
          break;
        case 'birthday':
          patch.birthday = nextValue;
          break;
      }

      useChatStore.getState().applyUserProfile(userId, patch);
    }
  };

  const handleAvatar = async (file: File | undefined) => {
    if (!file || !token) return;

    setAvatarBusy(true);
    setAvatarNotice(null);

    try {
      await uploadAvatar(file, token);

      const freshProfile = await fetchMyProfile(token);
      setProfile(freshProfile);

      const userId = useAuthStore.getState().user?.id;

      const url =
        userId != null
          ? await getAvatarUrl(userId, token)
          : null;

      setAvatarUrl(url);

      if (userId != null) {
        useChatStore.getState().applyUserProfile(userId, {
          avatar_media_id: freshProfile.avatar_media_id ?? null,
          avatar_url: url,
        });
      }
    } catch (error) {
      setAvatarNotice(
        error instanceof Error && error.message === 'INVALID_AVATAR'
          ? 'Выберите изображение до 10 МБ.'
          : 'Не удалось сохранить аватар. Проверьте подключение к хранилищу.',
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!token) return;

    setAvatarBusy(true);

    try {
      await removeAvatar(token);

      setAvatarUrl(null);
      setAvatarPreviewOpen(false);

      setProfile((current) =>
        current
          ? { ...current, avatar_media_id: null }
          : current,
      );

      const userId = useAuthStore.getState().user?.id;

      if (userId != null) {
        useChatStore.getState().applyUserProfile(userId, {
          avatar_media_id: null,
          avatar_url: null,
        });
      }

      setAvatarNotice('Аватар удалён.');
    } catch {
      setAvatarNotice('Не удалось удалить аватар.');
    } finally {
      setAvatarBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="own-profile"
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
        >
          <motion.div
            className="glass modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Мой профиль"
            onClick={(event) => event.stopPropagation()}
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{
              duration: 0.35,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            <div className="profile-tabs" role="tablist">
              {PROFILE_TABS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.value}
                  className={`profile-tab${
                    tab === item.value ? ' profile-tab--active' : ''
                  }`}
                  onClick={() => setTab(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === 'profile' && (
              <>
                {loadError && (
                  <p className="field-error">{loadError}</p>
                )}

                {!profile && !loadError && (
                  <p className="muted">Загрузка...</p>
                )}

                {profile && (
                  <>
                    <div className="profile-dialog__hero">
                      <button
                        type="button"
                        className="profile-avatar-preview-trigger"
                        onClick={() => {
                          if (avatarUrl) {
                            setAvatarPreviewOpen(true);
                          }
                        }}
                        disabled={!avatarUrl}
                        aria-label="Увеличить аватар"
                        title={
                          avatarUrl
                            ? 'Открыть фотографию'
                            : 'Фото отсутствует'
                        }
                      >
                        <Avatar
                          name={profile.name || '?'}
                          size={72}
                          imageUrl={avatarUrl}
                        />
                      </button>

                      <h3>{profile.name}</h3>
                      <span className="muted">
                        @{profile.username}
                      </span>
                    </div>

                    <input
                      ref={avatarInput}
                      className="visually-hidden"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={(event) => {
                        void handleAvatar(
                          event.currentTarget.files?.[0],
                        );
                        event.currentTarget.value = '';
                      }}
                    />

                    <div className="profile-avatar-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={avatarBusy}
                        onClick={() => avatarInput.current?.click()}
                      >
                        {avatarBusy
                          ? 'Загрузка...'
                          : 'Установить аватар'}
                      </button>

                      {profile.avatar_media_id && (
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={avatarBusy}
                          onClick={() => void handleRemoveAvatar()}
                        >
                          Удалить
                        </button>
                      )}
                    </div>

                    {avatarNotice && (
                      <p className="muted" role="status">
                        {avatarNotice}
                      </p>
                    )}

                    <dl className="profile-dialog__details">
                      <dt>Email</dt>
                      <dd>{profile.email}</dd>

                      <EditableRow
                        field="name"
                        value={profile.name}
                        onSave={handleSave}
                      />

                      <EditableRow
                        field="username"
                        value={profile.username}
                        onSave={handleSave}
                      />

                      <EditableRow
                        field="bio"
                        value={profile.bio}
                        onSave={handleSave}
                      />

                      <EditableRow
                        field="birthday"
                        value={profile.birthday}
                        onSave={handleSave}
                      />
                    </dl>
                  </>
                )}
              </>
            )}

            {tab === 'settings' && (
              <PrivacySettingsPanel token={token} />
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={close}
              >
                Закрыть
              </button>

              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
              >
                {signingOut
                  ? 'Выходим...'
                  : 'Выйти из аккаунта'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}

      {avatarPreviewOpen && avatarUrl && (
        <motion.div
          key="avatar-preview"
          className="avatar-preview-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setAvatarPreviewOpen(false)}
        >
          <motion.div
            className="avatar-preview-content"
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.85, opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Просмотр фотографии профиля"
          >
            <button
              type="button"
              className="avatar-preview-close"
              onClick={() => setAvatarPreviewOpen(false)}
              aria-label="Закрыть фотографию"
            >
              ×
            </button>

            <img
              src={avatarUrl}
              alt={profile?.name || 'Аватар'}
              className="avatar-preview-image"
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}