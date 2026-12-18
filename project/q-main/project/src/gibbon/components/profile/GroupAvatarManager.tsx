import { useEffect, useRef, useState } from 'react';
import { Loader2, Trash2, Upload } from 'lucide-react';

import { Avatar } from '../common/Avatar';
import { getChatAvatarUrl, uploadMediaFile } from '../../services/api/media';
import { removeGroupAvatar, setGroupAvatarFromMedia } from '../../services/chatSync';
import { useAuthStore } from '../../store/authStore';

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // matches the backend's image limit in the media service

interface GroupAvatarManagerProps {
  chatId: string;
  /** Version counter from the store: bumped on avatar events, refetches the signed URL. */
  avatarVersion: number;
}

/**
 * "Аватар группы" block inside the group management panel:
 * preview, set (via the existing media upload service) and delete with confirmation.
 */
export function GroupAvatarManager({ chatId, avatarVersion }: GroupAvatarManagerProps) {
  const [busy, setBusy] = useState<'uploading' | 'setting' | 'deleting' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Подписанная ссылка живёт ~5 минут, поэтому запрашиваем её заново
  // при каждом изменении версии (событие из сокета, загрузка, удаление).
  useEffect(() => {
    let active = true;
    const token = useAuthStore.getState().token;
    getChatAvatarUrl(chatId, token)
      .then((url) => {
        if (active) setAvatarUrl(url);
      })
      .catch(() => {
        if (active) setAvatarUrl(null);
      });
    return () => {
      active = false;
    };
  }, [chatId, avatarVersion]);

  const blocked = busy !== null;

  const resetFeedback = () => {
    setError(null);
    setSuccess(null);
  };

  const handlePickFile = () => {
    if (blocked) return;
    resetFeedback();
    fileInputRef.current?.click();
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow re-picking the same file after a failure
    if (!file) return;

    resetFeedback();

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Поддерживаются только изображения PNG, JPG и WebP.');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError('Файл слишком большой. Максимальный размер — 10 МБ.');
      return;
    }

    setBusy('uploading');
    try {
      const mediaId = await uploadMediaFile(file, 'avatar');
      setBusy('setting');
      await setGroupAvatarFromMedia(chatId, mediaId);
      setSuccess('Аватар группы обновлён.');
    } catch {
      setError('Не удалось установить аватар. Попробуйте ещё раз.');
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    setConfirmingDelete(false);
    resetFeedback();
    setBusy('deleting');
    try {
      await removeGroupAvatar(chatId);
      setSuccess('Аватар группы удалён.');
    } catch {
      setError('Не удалось удалить аватар. Попробуйте ещё раз.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="info-panel__section group-avatar" aria-label="Аватар группы">
      <h4>Аватар группы</h4>

      <div className="group-avatar__preview">
        {busy === 'uploading' || busy === 'setting' ? (
          <span className="group-avatar__spinner" role="status" aria-label="Обновляем аватар">
            <Loader2 size={30} className="spin" />
          </span>
        ) : (
          <Avatar name="Группа" size={88} chatId={chatId} />
        )}
      </div>

      <div className="group-avatar__actions">
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(',')}
          hidden
          onChange={(event) => void handleFile(event)}
        />
        <button type="button" className="btn-primary" disabled={blocked} onClick={handlePickFile}>
          {busy === 'uploading' || busy === 'setting' ? 'Загружаем...' : 'Установить аватар'}
        </button>

        {avatarUrl && (
          confirmingDelete ? (
            <div className="group-avatar__confirm">
              <p>Точно удалить аватар группы?</p>
              <div className="modal-actions">
                <button type="button" className="btn-ghost" disabled={blocked} onClick={() => setConfirmingDelete(false)}>
                  Отмена
                </button>
                <button type="button" className="btn-danger" disabled={blocked} onClick={() => void handleDelete()}>
                  {busy === 'deleting' ? 'Удаляем...' : 'Удалить'}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn-danger group-avatar__delete" disabled={blocked} onClick={() => setConfirmingDelete(true)}>
              <Trash2 size={16} />
              Удалить аватар
            </button>
          )
        )}
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}
      {success && <p className="muted" role="status">{success}</p>}

      <p className="muted group-avatar__hint">
        <Upload size={13} /> PNG, JPG или WebP до 10 МБ
      </p>
    </section>
  );
}