import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Avatar } from '../common/Avatar';
import { Gibbon } from '../mascot/Gibbon';
import { refreshChats, leaveGroup, selectChat, blockOpponent, unblockOpponent, clearDirectChatMessages } from '../../services/chatSync';
import { renameContact, createContact } from '../../services/api/contacts';
import { useChatMembers } from '../../hooks/useChatMembers';
import { useAuthStore } from '../../store/authStore';
import { lastActivityOf, unreadCountOf, unreadNotificationsOf, useChatStore, type ChatActivity } from '../../store/chatStore';
import { useUiStore } from '../../store/uiStore';
import { contactsToken, useContactNames, useContactsStore } from '../../store/contactsStore';
import { chatTitle, formatListTime, opponentOf } from '../../utils/format';
import type { ChatSummary, UserStatus } from '../../types/api';
import { describeError } from './ContactsDialog';

function ChatAvatar({
  userId,
  mediaId,
  name,
  size,
  status = null,
  chatId,
}: {
  userId: number | null;
  mediaId: string | null | undefined;
  name: string;
  size: number;
  status?: UserStatus | null;
  chatId?: string | undefined;
}) {
  return (
    <Avatar
      name={name}
      size={size}
      status={status}
      avatarMediaId={mediaId ?? null}
      {...(userId !== null ? { userId } : {})}
      {...(chatId !== undefined ? { chatId } : {})}
    />
  );
}

type SidebarTab = 'chats' | 'blocked';

function parseActivityMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function ChatList() {
  const contactNames = useContactNames();
  const myIdForTitle = useAuthStore((state) => state.user?.id ?? null);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const chats = useChatStore((state) => state.chats);
  const chatsStatus = useChatStore((state) => state.chatsStatus);
  const chatsError = useChatStore((state) => state.chatsError);
  const timelineByChat = useChatStore((state) => state.timelineByChat);
  const activeChatId = useChatStore((state) => state.activeChatId);
  const presence = useChatStore((state) => state.presence);
  const notificationsSocket = useChatStore((state) => state.socketStatus.notifications);
  const blockedUserIds = useChatStore((state) => state.blockedUserIds);
  const setNewChatOpen = useUiStore((state) => state.setNewChatOpen);
  const setNewGroupOpen = useUiStore((state) => state.setNewGroupOpen);
  const setContactsOpen = useUiStore((state) => state.setContactsOpen);
  const setProfileOpen = useUiStore((state) => state.setProfileOpen);
  const user = useAuthStore((state) => state.user);
  const [query, setQuery] = useState('');
  const [chatMenu, setChatMenu] = useState(false);
  const [tab, setTab] = useState<SidebarTab>('chats');

  const blockedChats = useMemo(
    () =>
      chats.filter((chat) => {
        if (chat.type !== 'direct') return false;
        const opponent = opponentOf(chat, myId ?? -1);
        return opponent !== null && blockedUserIds.includes(opponent.id);
      }),
    [chats, myId, blockedUserIds],
  );

  // Фиксируем время последнего события по каждому чату и поднимаем чат вверх
  // только когда появляется новое событие (увеличивается activityMs), а не при клике.
  const [activityOrderMs, setActivityOrderMs] = useState<Record<string, number>>({});

  useEffect(() => {
    setActivityOrderMs((prev) => {
      let changed = false;
      const next = { ...prev };

      for (const chat of chats) {
        const last = lastActivityOf(timelineByChat[chat.id]);
        const currentMs = parseActivityMs(last?.at);
        const knownMs = next[chat.id] ?? 0;

        if (currentMs > knownMs) {
          next[chat.id] = currentMs;
          changed = true;
        } else if (!(chat.id in next)) {
          next[chat.id] = currentMs;
          changed = true;
        }
      }

      return changed ? next : prev;
    });
  }, [chats, timelineByChat]);

  const rows = useMemo(() => {
    const normalized = query.trim().toLowerCase();

    return chats
      .map((chat) => {
        const last = lastActivityOf(timelineByChat[chat.id]);
        const orderMs = activityOrderMs[chat.id] ?? parseActivityMs(last?.at);
        return {
          chat,
          last,
          orderMs,
          unread:
            chat.id === activeChatId || !user
              ? 0
              : unreadCountOf(timelineByChat[chat.id], user.id) +
                unreadNotificationsOf(timelineByChat[chat.id]).length,
        };
      })
      .filter(({ chat }) =>
        normalized === '' ||
        chatTitle(chat, contactNames, myIdForTitle)
          .toLowerCase()
          .includes(normalized),
      )
      .sort((a, b) => {
        if (b.orderMs !== a.orderMs) return b.orderMs - a.orderMs;
        return String(b.chat.id).localeCompare(String(a.chat.id));
      });
  }, [
    chats,
    timelineByChat,
    activityOrderMs,
    activeChatId,
    query,
    contactNames,
    myIdForTitle,
    user,
  ]);

  // «idle»/«connecting» — нормальное установление связи, пугать баннером не нужно.
  const connectionLost =
    notificationsSocket === 'reconnecting' ||
    notificationsSocket === 'offline' ||
    notificationsSocket === 'auth_failed';

  return (
    <aside className="sidebar glass">
      <header className="sidebar__header">
        <div className="sidebar__brand">
          <Gibbon size={44} />
          <div>
            <h2>GibbonChat</h2>
            <span className="muted sidebar__subtitle">Ваши диалоги</span>
          </div>
        </div>
        <div className="sidebar__actions">
          <button
            type="button"
            className="sidebar__profile"
            onClick={() => setProfileOpen(true)}
            aria-label="Профиль и настройки"
            title="Профиль и настройки"
          >
            <ChatAvatar userId={user?.id ?? null} mediaId={null} name={user?.name ?? '?'} size={36} />
          </button>
        </div>
      </header>

      <div className="sidebar__tabs">
        <button
          type="button"
          className={`sidebar__tab${tab === 'chats' ? ' sidebar__tab--active' : ''}`}
          onClick={() => setTab('chats')}
        >
          Чаты
        </button>
        <button
          type="button"
          className={`sidebar__tab${tab === 'blocked' ? ' sidebar__tab--active' : ''}`}
          onClick={() => setTab('blocked')}
        >
          Заблокированные{blockedChats.length > 0 ? ` (${blockedChats.length})` : ''}
        </button>
      </div>

      {tab === 'chats' && (
        <>
          <div className="sidebar__create">
            <button type="button" className="btn-ghost sidebar__create-btn" onClick={() => { setChatMenu(false); setContactsOpen(true); }}>
              + Создать контакт
            </button>
            <div className="sidebar__create-wrap">
              <button
                type="button"
                className="btn-primary sidebar__create-btn"
                aria-expanded={chatMenu}
                onClick={() => setChatMenu((v) => !v)}
              >
                + Создать чат
              </button>
              {chatMenu && (
                <div className="glass sidebar__menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => { setChatMenu(false); setNewChatOpen(true); }}>
                    Личный чат
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setChatMenu(false); setNewGroupOpen(true); }}>
                    Группа
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="sidebar__search">
            <input
              className="field"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Поиск по диалогам"
              aria-label="Поиск по диалогам"
            />
          </div>

          <AnimatePresence>
            {connectionLost && (
              <motion.div
                className="connection-banner"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
              >
                <span className="connection-dot" /> Соединение восстанавливается...
              </motion.div>
            )}
          </AnimatePresence>

          <div className="chat-list" role="listbox" aria-label="Список диалогов">
            {chatsStatus === 'loading' && chats.length === 0 && <p className="muted list-note">Загружаем диалоги...</p>}
            {chatsStatus === 'error' && (
              <div className="list-note">
                <p className="error-text">{chatsError}</p>
                <button type="button" className="btn-ghost" onClick={() => void refreshChats()}>
                  Повторить
                </button>
              </div>
            )}
            {chatsStatus === 'ready' && chats.length === 0 && (
              <div className="list-note">
                <p className="muted">Пока нет диалогов. Начните первый разговор.</p>
              </div>
            )}
            {chats.length > 0 && rows.length === 0 && <p className="muted list-note">Ничего не найдено</p>}
            {rows.map(({ chat, last, unread }, index) => (
              <ChatListItem
                key={chat.id}
                chat={chat}
                last={last}
                index={index}
                active={chat.id === activeChatId}
                unread={unread}
                online={myId === null ? null : presenceOf(chat, myId, presence)}
                onSelect={() => selectChat(chat.id)}
              />
            ))}
          </div>
        </>
      )}

      {tab === 'blocked' && (
        <div className="chat-list" role="listbox" aria-label="Заблокированные пользователи">
          {blockedChats.length === 0 && (
            <div className="list-note">
              <p className="muted">Нет заблокированных пользователей.</p>
            </div>
          )}
          {blockedChats.map((chat, index) => {
            const opponent = opponentOf(chat, myId ?? -1);
            if (!opponent) return null;
            const title = chatTitle(chat, contactNames, myIdForTitle);
            return (
              <BlockedListItem
                key={chat.id}
                chat={chat}
                opponentId={opponent.id}
                opponentName={opponent.name}
                title={title}
                index={index}
                online={myId === null ? null : presenceOf(chat, myId, presence)}
                onSelect={() => selectChat(chat.id)}
              />
            );
          })}
        </div>
      )}
    </aside>
  );
}

function presenceOf(chat: ChatSummary, myId: number, presence: Record<number, UserStatus>): UserStatus | null {
  const opponent = opponentOf(chat, myId);
  return opponent ? (presence[opponent.id] ?? null) : null;
}

function compactSnippet(text: string, maxLen = 64): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return 'Вложение';
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen).trimEnd()}…` : normalized;
}

function previewOf(chat: ChatSummary, last: ChatActivity | undefined, myId: number | null): string {
  if (!last) return chat.type === 'group' ? `${chat.members.length} участников` : 'Нет сообщений';
  if (last.kind === 'notice') return compactSnippet(last.notice.text);
  if (last.kind === 'message') {
    const mine = last.message.sender_id === myId;
    const text = compactSnippet(last.message.content);
    if (mine) return `Вы: ${text}`;
    if (chat.type === 'group') {
      const sender = chat.members.find((member) => member.id === last.message.sender_id)?.name ?? 'Участник';
      return `${sender}: ${text}`;
    }
    return text;
  }
  const who =
    last.userId === myId
      ? 'Вы'
      : (chat.members.find((member) => member.id === last.userId)?.name ?? 'Участник');
  const snippet = compactSnippet(last.message.content, 36);
  return `${who}: ${last.emoji} на «${snippet}»`;
}

interface ChatListItemProps {
  chat: ChatSummary;
  last: ChatActivity | undefined;
  index: number;
  active: boolean;
  unread: number;
  online: UserStatus | null;
  onSelect: () => void;
}

function ChatListItem({ chat, last, index, active, unread, online, onSelect }: ChatListItemProps) {
  const contactNames = useContactNames();
  const myIdForTitle = useAuthStore((state) => state.user?.id ?? null);
  const title = chatTitle(chat, contactNames, myIdForTitle);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const [renaming, setRenaming] = useState(false);
  const opponent = myId === null ? null : opponentOf(chat, myId);
  const preview = previewOf(chat, last, myId);

  if (renaming && opponent) {
    return (
      <div className="chat-row">
        <ChatRenameForm contactUserId={opponent.id} initialName={title} onDone={() => setRenaming(false)} />
      </div>
    );
  }

  return (
    <div className="chat-row">
      <motion.button
        type="button"
        role="option"
        aria-selected={active}
        className={`chat-item${active ? ' chat-item--active' : ''}`}
        onClick={onSelect}
        initial={{ opacity: 0, x: -10 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: Math.min(index * 0.03, 0.3), duration: 0.35 }}
        whileTap={{ scale: 0.99 }}
      >
        <ChatAvatar
          userId={opponent?.id ?? null}
          mediaId={opponent?.avatar_media_id}
          name={title}
          size={44}
          status={chat.type === 'direct' ? online : null}
          {...(chat.type === 'group' ? { chatId: chat.id } : {})}
        />
        <span className="chat-item__body">
          <span className="chat-item__top">
            <span className="chat-item__title">{title}</span>
            {last && <span className="chat-item__time">{formatListTime(last.at)}</span>}
          </span>
          <span className="chat-item__bottom">
            <span className="chat-item__preview muted" title={preview}>
              {preview}
            </span>
            {unread > 0 && <span className="unread-badge">{unread > 99 ? '99+' : unread}</span>}
          </span>
        </span>
      </motion.button>
      <ChatActionsMenu chat={chat} title={title} className="chat-row__menu" onRename={() => setRenaming(true)} />
    </div>
  );
}

interface BlockedListItemProps {
  chat: ChatSummary;
  opponentId: number;
  opponentName: string;
  title: string;
  index: number;
  online: UserStatus | null;
  onSelect: () => void;
}

function BlockedListItem({ chat, opponentId, opponentName, title, index, online, onSelect }: BlockedListItemProps) {
  const [busy, setBusy] = useState(false);

  const handleUnblock = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (busy) return;
    if (!window.confirm(`Разблокировать «${title}»?`)) return;
    setBusy(true);
    void unblockOpponent({ id: opponentId, username: chat.opponent?.username ?? opponentName }).finally(() => setBusy(false));
  };

  return (
    <motion.div
      className="chat-row blocked-row"
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.3), duration: 0.35 }}
    >
      <button
        type="button"
        className="chat-item"
        onClick={onSelect}
        aria-label={`Открыть чат с ${title}`}
      >
        <ChatAvatar userId={opponentId} mediaId={chat.members.find((member) => member.id === opponentId)?.avatar_media_id} name={title} size={44} status={online} />
        <span className="chat-item__body">
          <span className="chat-item__top">
            <span className="chat-item__title">{title}</span>
            <span className="blocked-badge">Заблокирован</span>
          </span>
          <span className="chat-item__bottom">
            <span className="chat-item__preview muted">Чат недоступен</span>
          </span>
        </span>
      </button>
      <button
        type="button"
        className="btn-primary blocked-row__unblock"
        disabled={busy}
        onClick={handleUnblock}
      >
        {busy ? '...' : 'Разблокировать'}
      </button>
    </motion.div>
  );
}

interface ChatRenameFormProps {
  contactUserId: number;
  initialName: string;
  onDone: () => void;
}

export function ChatRenameForm({ contactUserId, initialName, onDone }: ChatRenameFormProps) {
  const load = useContactsStore((state) => state.load);
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 16) {
      setError('Имя — от 1 до 16 символов.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await renameContact(contactsToken(), contactUserId, trimmed);
      await load();
      onDone();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="chat-rename" onSubmit={handleSubmit} noValidate>
      <input
        className="field"
        value={name}
        maxLength={16}
        autoFocus
        aria-label="Новое имя контакта"
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onDone();
        }}
      />
      <div className="chat-rename__actions">
        <button type="button" className="btn-ghost" onClick={onDone} disabled={busy}>
          Отмена
        </button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Сохраняем…' : 'Сохранить'}
        </button>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
    </form>
  );
}

interface ChatActionsMenuProps {
  chat: ChatSummary;
  title: string;
  className?: string;
  onRename: () => void;
}

/** The "⋮" chat actions menu, shared by the chat list rows and the open chat header. */
export function ChatActionsMenu({ chat, title, className, onRename }: ChatActionsMenuProps) {
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const [menuOpen, setMenuOpen] = useState(false);
  const opponent = myId === null ? null : opponentOf(chat, myId);
  const rolesVersion = useChatStore((state) => state.memberRolesVersion[chat.id] ?? 0);
  const groupMembers = useChatMembers(chat.type === 'group' ? chat.id : null, String(rolesVersion));
  const myRole = groupMembers.members?.find((member) => member.id === myId)?.role ?? null;
  const isBlocked = useChatStore((state) => (opponent ? state.blockedUserIds.includes(opponent.id) : false));
  const isContact = useContactsStore((state) => opponent !== null && state.contacts.some((contact) => contact.contactUserId === opponent.id));
  const canRename = chat.type === 'direct' && opponent !== null && isContact;
  const canAddContact = chat.type === 'direct' && opponent !== null && !isContact;
  const canBlock = chat.type === 'direct' && opponent !== null && !isBlocked;
  const canUnblock = chat.type === 'direct' && opponent !== null && isBlocked;
  const canClear = chat.type === 'direct' && opponent !== null;
  const canLeave = chat.type === 'group' && myRole !== null && myRole !== 'OWNER';

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  if (!(canRename || canAddContact || canLeave || canUnblock || canClear || canBlock)) return null;

  const handleAddContact = () => {
    if (!opponent) return;
    const username = opponent.username.startsWith('*') ? opponent.username : `*${opponent.username}`;
    void createContact(contactsToken(), { username })
      .then(() => useContactsStore.getState().load())
      .catch(() => {
        useChatStore.getState().setNotice('Не удалось добавить контакт. Попробуйте ещё раз.');
      });
  };

  const handleBlock = () => {
    if (!opponent) return;
    if (!window.confirm(`Заблокировать «${title}»? Вы не сможете писать друг другу.`)) return;
    void blockOpponent(opponent).catch(() => {
      useChatStore.getState().setNotice('Не удалось заблокировать пользователя. Попробуйте ещё раз.');
    });
  };

  const handleUnblock = () => {
    if (!opponent) return;
    if (!window.confirm(`Разблокировать «${title}»?`)) return;
    void unblockOpponent(opponent).catch(() => {
      useChatStore.getState().setNotice('Не удалось разблокировать пользователя. Попробуйте ещё раз.');
    });
  };

  const handleLeave = () => {
    if (!window.confirm(`Покинуть группу «${title}»?`)) return;
    void leaveGroup(chat.id);
  };

  const handleClear = () => {
    if (!window.confirm(`Очистить чат с «${title}»? Все сообщения будут удалены.`)) return;
    void clearDirectChatMessages(chat.id);
  };

  const run = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  return (
    <div className={className}>
      <button
        type="button"
        className="chat-row__action"
        aria-label="Действия с чатом"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="Действия"
        onClick={(event) => {
          event.stopPropagation();
          setMenuOpen((open) => !open);
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>
      {menuOpen &&
        createPortal(
          <div className="chat-menu-overlay" onClick={() => setMenuOpen(false)}>
            <div className="glass chat-menu" role="menu" aria-label="Действия с чатом" onClick={(event) => event.stopPropagation()}>
              {canAddContact && (
                <button type="button" role="menuitem" onClick={run(handleAddContact)}>
                  Добавить в контакты
                </button>
              )}
              {canRename && (
                <button type="button" role="menuitem" onClick={run(onRename)}>
                  Переименовать
                </button>
              )}
              {canClear && (
                <button type="button" role="menuitem" onClick={run(handleClear)}>
                  Очистить чат
                </button>
              )}
              {canBlock && (
                <button type="button" role="menuitem" className="chat-menu__danger" onClick={run(handleBlock)}>
                  Заблокировать
                </button>
              )}
              {canUnblock && (
                <button type="button" role="menuitem" onClick={run(handleUnblock)}>
                  Разблокировать
                </button>
              )}
              {canLeave && (
                <button type="button" role="menuitem" className="chat-menu__danger" onClick={run(handleLeave)}>
                  Покинуть группу
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}