import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  File as FileIcon,
  Play,
  X,
  Image as ImageIcon,
  Video,
  Loader2,
  Download,
} from 'lucide-react';

import { Avatar } from '../common/Avatar';
import { UserProfileBody } from './UserProfileBody';
import { GroupManagePanel } from './GroupManagePanel';

import { useChatMembers } from '../../hooks/useChatMembers';
import { useChatDescription } from '../../hooks/useChatDescription';

import { useAuthStore } from '../../store/authStore';
import { useChatStore } from '../../store/chatStore';
import { useUiStore } from '../../store/uiStore';
import { useContactNames } from '../../store/contactsStore';

import { chatTitle, opponentOf } from '../../utils/format';
import { isPhoneBrowser } from '../../utils/device';

import type {
  ChatRole,
  UserStatus,
} from '../../types/api';

import { getAvatarUrl } from '../../services/api/media';
import { apiRequest } from '../../services/api/client';

type PanelTab = 'members' | 'manage';
type MediaType = 'photo' | 'video' | 'file';

interface ChatMediaItem {
  id: string;
  message_id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  created_at: string;

  // Миниатюра изображения или видео.
  preview_url: string | null;

  // Ссылка для скачивания файла (Content-Disposition: attachment).
  file_url: string;

  // Ссылка для просмотра оригинала (Content-Disposition: inline).
  // Для документов может отсутствовать.
  view_url?: string | null;
}

interface ChatMediaResponse {
  items: ChatMediaItem[];
  next_cursor: string | null;
  has_more: boolean;
}

interface MediaViewerState {
  attachment: ChatMediaItem;
  url: string;
}

const ROLE_LABELS: Partial<Record<ChatRole, string>> = {
  OWNER: 'Владелец',
  ADMIN: 'Админ',
};

const MANAGER_ROLES: readonly ChatRole[] = ['OWNER', 'ADMIN'];

const galleryGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: 8,
};

const galleryItemStyle: React.CSSProperties = {
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  aspectRatio: '1 / 1',
  minWidth: 0,
  padding: 0,
  overflow: 'hidden',
  border: 'none',
  borderRadius: 10,
  background: 'rgba(128, 128, 128, 0.14)',
  cursor: 'pointer',
};

const viewerBackdropStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 10001,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'rgba(0, 0, 0, 0.88)',
  backdropFilter: 'blur(8px)',
};

const viewerCloseStyle: React.CSSProperties = {
  position: 'absolute',
  top: 18,
  right: 22,
  zIndex: 2,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 42,
  height: 42,
  border: 'none',
  borderRadius: '50%',
  background: 'rgba(255,255,255,0.16)',
  color: '#fff',
  cursor: 'pointer',
};

const viewerContentStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 12,
  maxWidth: '94vw',
};

const viewerMediaStyle: React.CSSProperties = {
  display: 'block',
  maxWidth: '90vw',
  maxHeight: '82vh',
  objectFit: 'contain',
  borderRadius: 12,
};

const viewerFilenameStyle: React.CSSProperties = {
  maxWidth: '90vw',
  overflow: 'hidden',
  color: '#fff',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 13,
};

const centerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  gap: 8,
  padding: 24,
};

const retryButtonStyle: React.CSSProperties = {
  padding: '7px 12px',
  border: '1px solid var(--border-color, rgba(128,128,128,0.3))',
  borderRadius: 8,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
};

const thumbnailStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'cover',
};

const playOverlayStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#fff',
  background: 'rgba(0,0,0,0.2)',
};

const fileItemStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  minWidth: 0,
  padding: 10,
  border: '1px solid var(--border-color, rgba(128,128,128,0.2))',
  borderRadius: 10,
  background: 'transparent',
  color: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
};

const fileIconStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  width: 38,
  height: 38,
  borderRadius: 8,
  background: 'rgba(128,128,128,0.14)',
};

const fileInfoStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minWidth: 0,
  gap: 3,
};

const fileNameStyle: React.CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 13,
};

function VideoThumbnail({ item }: { item: ChatMediaItem }) {
  // Сервер отдаёт превью не для всех видео: если его нет, кадр берётся
  // из самого видео (первый попавшийся момент после загрузки метаданных).
  const [frameUrl, setFrameUrl] = useState<string | null>(item.preview_url);
  const [failed, setFailed] = useState(false);

  const captureFrame = useCallback((video: HTMLVideoElement) => {
    try {
      const canvas = document.createElement('canvas');
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) {
        setFailed(true);
        return;
      }
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')?.drawImage(video, 0, 0);
      setFrameUrl(canvas.toDataURL('image/jpeg', 0.7));
    } catch {
      setFailed(true);
    }
  }, []);

  if (frameUrl) {
    return (
      <img
        src={frameUrl}
        alt={item.filename}
        loading="lazy"
        style={thumbnailStyle}
      />
    );
  }

  if (failed || !item.view_url) {
    return <Video size={28} />;
  }

  return (
    <video
      src={item.view_url}
      muted
      preload="metadata"
      style={thumbnailStyle}
      onLoadedData={(event) => captureFrame(event.currentTarget)}
      onError={() => setFailed(true)}
    />
  );
}

export function RightPanel() {
  const contactNames = useContactNames();

  const myIdForTitle = useAuthStore(
    (state) => state.user?.id ?? null,
  );

  const open = useUiStore(
    (state) => state.rightPanelOpen,
  );

  const chat = useChatStore(
    (state) =>
      state.chats.find(
        (item) => item.id === state.activeChatId,
      ) ?? null,
  );

  const presence = useChatStore(
    (state) => state.presence,
  );

  const myId = useAuthStore(
    (state) => state.user?.id ?? null,
  );

  const setMemberProfile = useUiStore(
    (state) => state.setMemberProfile,
  );

  const setRightPanelOpen = useUiStore(
    (state) => state.setRightPanelOpen,
  );

  const phone = isPhoneBrowser();

  const [tab, setTab] = useState<PanelTab>('members');

  const groupChatId =
    open && chat?.type === 'group' ? chat.id : null;

  const rolesVersion = useChatStore(
    (state) =>
      chat ? state.memberRolesVersion[chat.id] ?? 0 : 0,
  );

  const bumpMemberRoles = useChatStore(
    (state) => state.bumpMemberRoles,
  );

  const roles = useChatMembers(
    groupChatId,
    `${
      chat?.members.map((member) => member.id).join(',') ?? ''
    }:${rolesVersion}`,
  );

  const description = useChatDescription(groupChatId);

  if (!chat || myId === null) return null;

  const opponent = opponentOf(chat, myId);
  const title = chatTitle(chat, contactNames, myIdForTitle);

  const roleByUser = new Map(
    (roles.members ?? []).map((member) => [
      member.id,
      member.role,
    ]),
  );

  const myRole = roleByUser.get(myId);

  const canManage =
    myRole !== undefined && MANAGER_ROLES.includes(myRole);

  const activeTab: PanelTab = canManage ? tab : 'members';

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          key="info-panel"
          className="info-panel glass"
          initial={{ width: 0, opacity: 0 }}
          animate={{
            width: 'var(--info-width)',
            opacity: 1,
          }}
          exit={{ width: 0, opacity: 0 }}
          transition={{
            duration: 0.35,
            ease: [0.22, 1, 0.36, 1],
          }}
          aria-label="Информация о чате"
        >
          <div className="info-panel__inner">
            {phone && (
              <button
                type="button"
                className="phone-back"
                onClick={() => setRightPanelOpen(false)}
                aria-label="Назад к чату"
              >
                <ArrowLeft size={22} />
              </button>
            )}

            {chat.type === 'group' ? (
              <>
                <div className="info-panel__hero">
                  <Avatar name={title} size={72} chatId={chat.id} />
                  <h3>{title}</h3>
                  <span className="muted">
                    Групповой чат
                  </span>
                </div>

                {canManage && (
                  <div
                    className="info-panel__tabs"
                    role="tablist"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'members'}
                      className="info-panel__tab"
                      onClick={() => setTab('members')}
                    >
                      Участники
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'manage'}
                      className="info-panel__tab"
                      onClick={() => setTab('manage')}
                    >
                      Управление
                    </button>
                  </div>
                )}

                {activeTab === 'members' ? (
                  <>
                    <section className="info-panel__section">
                      <h4>Описание</h4>

                      {description.loading ? (
                        <p className="muted">
                          Загружаем описание...
                        </p>
                      ) : description.failed ? (
                        <p className="muted">
                          Не удалось загрузить описание
                        </p>
                      ) : description.description?.trim() ? (
                        <p className="info-panel__description">
                          {description.description}
                        </p>
                      ) : (
                        <p className="muted">
                          Описание не добавлено
                        </p>
                      )}
                    </section>

                    <section className="info-panel__section">
                      <h4>Участники</h4>

                      {roles.failed && (
                        <p className="muted">
                          Не удалось загрузить роли участников
                        </p>
                      )}

                      <ul className="info-panel__members">
                        {chat.members
                          .filter(
                            (member) => member.id !== myId,
                          )
                          .map((member) => {
                            const roleLabel =
                              ROLE_LABELS[
                                roleByUser.get(member.id) ?? 'USER'
                              ];

                            return (
                              <li key={member.id}>
                                <button
                                  type="button"
                                  className="info-panel__member"
                                  onClick={() =>
                                    setMemberProfile(member)
                                  }
                                >
                                  <MemberAvatar
                                    member={member}
                                    status={
                                      presence[member.id] ?? null
                                    }
                                  />

                                  <div>
                                    <span className="info-panel__member-name">
                                      {member.name}

                                      {roleLabel && (
                                        <span className="role-badge">
                                          {roleLabel}
                                        </span>
                                      )}
                                    </span>

                                    <span className="muted">
                                      @{member.username}
                                    </span>
                                  </div>
                                </button>
                              </li>
                            );
                          })}
                      </ul>
                    </section>
                  </>
                ) : (
                  <GroupManagePanel
                    key={chat.id}
                    chatId={chat.id}
                    currentTitle={chat.title ?? title}
                    members={roles.members ?? []}
                    onMembersChanged={() =>
                      bumpMemberRoles(chat.id)
                    }
                  />
                )}
              </>
            ) : (
              opponent && (
                <section className="info-panel__section">
                  <UserProfileBody
                    username={opponent.username}
                    fallbackName={title}
                    status={presence[opponent.id] ?? null}
                  />
                </section>
              )
            )}

            <section className="info-panel__section">
              <ChatMediaGallery
                key={chat.id}
                chatId={chat.id}
              />
            </section>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function MemberAvatar({
  member,
  status,
}: {
  member: {
    id: number;
    name: string;
    avatar_media_id?: string | null;
  };
  status: UserStatus | null;
}) {
  const token = useAuthStore((state) => state.token);

  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    setUrl(null);

    if (member.avatar_media_id) {
      getAvatarUrl(member.id, token)
        .then((value) => {
          if (active) setUrl(value);
        })
        .catch(() => {
          if (active) setUrl(null);
        });
    }

    return () => {
      active = false;
    };
  }, [member.avatar_media_id, member.id, token]);

  return (
    <Avatar
      name={member.name}
      size={32}
      status={status}
      imageUrl={url}
    />
  );
}

function ChatMediaGallery({ chatId }: { chatId: string }) {
  const token = useAuthStore((state) => state.token);

  const [mediaType, setMediaType] = useState<MediaType>('photo');
  const [items, setItems] = useState<ChatMediaItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [viewer, setViewer] = useState<MediaViewerState | null>(null);

  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);
  const requestVersionRef = useRef(0);

  const tabs: {
    id: MediaType;
    label: string;
    icon: typeof ImageIcon;
  }[] = [
    { id: 'photo', label: 'Фото', icon: ImageIcon },
    { id: 'video', label: 'Видео', icon: Video },
    { id: 'file', label: 'Файлы', icon: FileIcon },
  ];

  // Первая страница при смене чата, типа медиа или токена.
  const loadFirstPage = useCallback(async () => {
    const version = ++requestVersionRef.current;

    setLoading(true);
    setLoadingMore(false);
    loadingMoreRef.current = false;

    setItems([]);
    setNextCursor(null);
    setHasMore(false);
    setError(null);
    setViewer(null);

    try {
      const params = new URLSearchParams({
        limit: '30',
        media_type: mediaType,
      });

      const response = await apiRequest(
        `/api/v1/media/${encodeURIComponent(chatId)}/media?${params.toString()}`,
        { token },
      ) as ChatMediaResponse;

      if (version !== requestVersionRef.current) return;

      setItems(Array.isArray(response.items) ? response.items : []);
      setNextCursor(response.next_cursor ?? null);
      setHasMore(Boolean(response.has_more));
    } catch (err) {
      console.error('Failed to load chat media:', err);

      if (version === requestVersionRef.current) {
        setError('Не удалось загрузить медиафайлы');
      }
    } finally {
      if (version === requestVersionRef.current) {
        setLoading(false);
      }
    }
  }, [chatId, mediaType, token]);

  useEffect(() => {
    void loadFirstPage();

    return () => {
      requestVersionRef.current += 1;
    };
  }, [loadFirstPage]);

  // Следующая страница.
  const loadMore = useCallback(async () => {
    if (
      loading ||
      loadingMoreRef.current ||
      !hasMore ||
      !nextCursor
    ) {
      return;
    }

    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError(null);

    const version = requestVersionRef.current;
    const requestedCursor = nextCursor;

    try {
      const params = new URLSearchParams({
        limit: '30',
        media_type: mediaType,
        before_id: requestedCursor,
      });

      const response = await apiRequest(
        `/api/v1/media/${encodeURIComponent(chatId)}/media?${params.toString()}`,
        { token },
      ) as ChatMediaResponse;

      if (version !== requestVersionRef.current) return;

      const newItems = Array.isArray(response.items)
        ? response.items
        : [];

      setItems((previous) => {
        const existingIds = new Set(
          previous.map((item) => item.id),
        );

        return [
          ...previous,
          ...newItems.filter(
            (item) => !existingIds.has(item.id),
          ),
        ];
      });

      setNextCursor(response.next_cursor ?? null);
      setHasMore(Boolean(response.has_more));
    } catch (err) {
      console.error('Failed to load more chat media:', err);

      if (version === requestVersionRef.current) {
        setError('Не удалось загрузить следующие файлы');
      }
    } finally {
      if (version === requestVersionRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [
    chatId,
    mediaType,
    token,
    nextCursor,
    hasMore,
    loading,
  ]);

  // Автоматическая пагинация.
  useEffect(() => {
    const target = loadMoreRef.current;

    if (
      !target ||
      loading ||
      loadingMore ||
      !hasMore ||
      !nextCursor ||
      error
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      {
        root: null,
        rootMargin: '200px',
        threshold: 0,
      },
    );

    observer.observe(target);

    return () => observer.disconnect();
  }, [
    loading,
    loadingMore,
    hasMore,
    nextCursor,
    error,
    items.length,
    loadMore,
  ]);

  // Управление полноэкранным просмотрщиком.
  useEffect(() => {
    if (!viewer) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setViewer(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [viewer]);

  // Открытие фото или видео.
  const openMedia = useCallback((attachment: ChatMediaItem) => {
    const url = attachment.view_url;

    if (!url) {
      setError(
        'Ссылка для просмотра оригинала отсутствует. Проверьте поле view_url в API.',
      );
      return;
    }

    setViewer({
      attachment,
      url,
    });
  }, []);

  // Скачивание файла.
  const downloadFile = useCallback((attachment: ChatMediaItem) => {
    if (!attachment.file_url) {
      setError('Ссылка на скачивание файла отсутствует');
      return;
    }

    const link = document.createElement('a');

    link.href = attachment.file_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.download = attachment.filename;

    document.body.appendChild(link);
    link.click();
    link.remove();
  }, []);

  const retry = () => {
    if (items.length === 0) {
      void loadFirstPage();
    } else {
      void loadMore();
    }
  };

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 14,
        }}
      >
        <h4 style={{ margin: 0 }}>Медиа и файлы</h4>
      </div>

      {/* Три типа медиа */}
      <div
        role="tablist"
        aria-label="Тип медиа"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 6,
          marginBottom: 14,
          padding: 4,
          borderRadius: 10,
          background: 'rgba(128,128,128,0.10)',
        }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = mediaType === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setMediaType(tab.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                minWidth: 0,
                padding: '9px 5px',
                border: 'none',
                borderRadius: 8,
                background: selected
                  ? 'var(--panel-active, rgba(128,128,128,0.24))'
                  : 'transparent',
                color: 'var(--text-color, inherit)',
                fontSize: 12,
                fontWeight: selected ? 600 : 400,
                cursor: 'pointer',
              }}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Загрузка первой страницы */}
      {loading && (
        <div style={centerStyle}>
          <Loader2 size={20} className="spin" />
          <span className="muted">Загружаем...</span>
        </div>
      )}

      {/* Ошибка */}
      {!loading && error && (
        <div style={{ padding: '10px 0' }}>
          <p className="field-error" role="alert">
            {error}
          </p>

          <button
            type="button"
            onClick={retry}
            style={retryButtonStyle}
          >
            Повторить
          </button>
        </div>
      )}

      {/* Пустой список */}
      {!loading && !error && items.length === 0 && (
        <p className="muted">
          {mediaType === 'photo' && 'Фотографий пока нет'}
          {mediaType === 'video' && 'Видео пока нет'}
          {mediaType === 'file' && 'Файлов пока нет'}
        </p>
      )}

      {/* Фотографии */}
      {!loading && mediaType === 'photo' && items.length > 0 && (
        <div style={galleryGridStyle}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              style={galleryItemStyle}
              onClick={() => openMedia(item)}
              title={item.filename}
              aria-label={`Открыть ${item.filename}`}
            >
              {item.preview_url ? (
                <img
                  src={item.preview_url}
                  alt={item.filename}
                  loading="lazy"
                  style={thumbnailStyle}
                />
              ) : (
                <ImageIcon size={28} />
              )}
            </button>
          ))}
        </div>
      )}

      {/* Видео */}
      {!loading && mediaType === 'video' && items.length > 0 && (
        <div style={galleryGridStyle}>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              style={galleryItemStyle}
              onClick={() => openMedia(item)}
              title={item.filename}
              aria-label={`Открыть ${item.filename}`}
            >
              {item.preview_url ? (
                <img
                  src={item.preview_url}
                  alt={item.filename}
                  loading="lazy"
                  style={thumbnailStyle}
                />
              ) : (
                <VideoThumbnail item={item} />
              )}

              <span style={playOverlayStyle}>
                <Play size={30} fill="white" />
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Файлы */}
      {!loading && mediaType === 'file' && items.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {items.map((item) => (
            <div
              key={item.id}
              style={fileItemStyle}
            >
              <span style={fileIconStyle}>
                <FileIcon size={20} />
              </span>

              <span style={fileInfoStyle}>
                <span style={fileNameStyle}>
                  {item.filename}
                </span>

                <span className="muted" style={{ fontSize: 11 }}>
                  {getFileExtension(item.filename).toUpperCase() || 'ФАЙЛ'}
                  {' · '}
                  {formatFileSize(item.size_bytes)}
                </span>
              </span>

              <button
                type="button"
                onClick={() => downloadFile(item)}
                title="Скачать файл"
                aria-label={`Скачать ${item.filename}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  width: 36,
                  height: 36,
                  border: 'none',
                  borderRadius: 8,
                  background: 'rgba(128,128,128,0.14)',
                  color: 'inherit',
                  cursor: 'pointer',
                }}
              >
                <Download size={17} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Пагинация */}
      {!loading && hasMore && nextCursor && (
        <div
          ref={loadMoreRef}
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: 40,
            marginTop: 10,
          }}
        >
          {loadingMore && (
            <Loader2 size={18} className="spin" />
          )}
        </div>
      )}

      {/* Ошибка следующей страницы */}
      {!loading && error && items.length > 0 && (
        <div style={{ padding: '10px 0', textAlign: 'center' }}>
          <p className="field-error" role="alert">
            {error}
          </p>

          <button
            type="button"
            onClick={() => void loadMore()}
            style={retryButtonStyle}
          >
            Загрузить ещё раз
          </button>
        </div>
      )}

      {/* Полноэкранный просмотрщик */}
      {viewer && (
        <div
          style={viewerBackdropStyle}
          onClick={() => setViewer(null)}
          role="presentation"
        >
          <button
            type="button"
            style={viewerCloseStyle}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setViewer(null);
            }}
            aria-label="Закрыть просмотр"
          >
            <X size={24} />
          </button>

          <div
            role="presentation"
            onClick={(event) => event.stopPropagation()}
            style={viewerContentStyle}
          >
            {viewer.attachment.content_type.startsWith('video/') ? (
              <video
                key={viewer.attachment.id}
                src={viewer.url}
                controls
                autoPlay
                playsInline
                preload="metadata"
                style={viewerMediaStyle}
              />
            ) : (
              <img
                key={viewer.attachment.id}
                src={viewer.url}
                alt={viewer.attachment.filename}
                style={viewerMediaStyle}
              />
            )}

            <span style={viewerFilenameStyle}>
              {viewer.attachment.filename}
            </span>
          </div>
        </div>
      )}
    </>
  );
}

function getFileExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.');

  if (dotIndex <= 0 || dotIndex === filename.length - 1) {
    return '';
  }

  return filename.slice(dotIndex + 1).toLowerCase();
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';

  if (bytes < 1024) return `${bytes} Б`;

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }

  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} ГБ`;
}