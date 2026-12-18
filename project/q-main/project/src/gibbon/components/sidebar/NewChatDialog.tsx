import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { UserRoundPlus } from 'lucide-react';
import { createChatWith, createSelfChat, selectChat } from '../../services/chatSync';
import { ApiError } from '../../services/api/client';
import { useUiStore } from '../../store/uiStore';
import { ContactPicker } from './ContactPicker';
import type { Contact } from '../../services/api/contacts';

function describeCreateError(error: unknown): string {
  if (error instanceof ApiError && error.status === 404) return 'Пользователь с таким логином не найден.';
  if (error instanceof ApiError && error.status === 0) return 'Нет связи с сервером. Попробуйте позже.';
  return 'Не удалось создать чат. Попробуйте ещё раз.';
}

function describeSelfChatError(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) return 'Нет связи с сервером. Попробуйте позже.';
  return 'Не удалось создать чат с собой. Попробуйте ещё раз.';
}

export function NewChatDialog() {
  const open = useUiStore((state) => state.newChatOpen);
  const setOpen = useUiStore((state) => state.setNewChatOpen);
  const [selected, setSelected] = useState<Contact | null>(null);
  const [username, setUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [creatingSelf, setCreatingSelf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setOpen(false);
    setError(null);
    setSelected(null);
    setUsername('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = username.trim().replace(/^\*/, '');
    if (!selected && !trimmed) {
      setError('Выберите контакт или введите логин.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const chatId = await createChatWith(selected?.username ?? trimmed);
      close();
      selectChat(chatId);
    } catch (caught) {
      setError(describeCreateError(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSelfChat = async () => {
    setCreatingSelf(true);
    setError(null);
    try {
      const chatId = await createSelfChat();
      close();
      selectChat(chatId);
    } catch (caught) {
      setError(describeSelfChatError(caught));
    } finally {
      setCreatingSelf(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
        >
          <motion.form
            className="glass modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Новый чат"
            onClick={(event) => event.stopPropagation()}
            onSubmit={handleSubmit}
            noValidate
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <h3>Новый диалог</h3>
            <p className="muted">Выберите контакт или введите логин собеседника — добавлять его в контакты не нужно.</p>
            <div className="sidebar__search" style={{ margin: '0 0 10px' }}>
              <input
                className="field"
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Логин, например *kiru"
                aria-label="Логин собеседника"
                autoComplete="off"
              />
            </div>
            <ContactPicker
              isSelected={(c) => selected?.contactUserId === c.contactUserId}
              onToggle={(c) => {
                setSelected(c);
                setUsername('');
              }}
            />
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={close}>
                Отмена
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={creatingSelf}
                onClick={() => void handleCreateSelfChat()}
                title="Личное хранилище заметок"
              >
                <UserRoundPlus size={16} />
                {creatingSelf ? 'Создаём...' : 'Чат с собой'}
              </button>
              <button type="submit" className="btn-primary" disabled={submitting || (!selected && !username.trim())}>
                {submitting ? 'Создаём...' : 'Начать диалог'}
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
