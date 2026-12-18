
import { motion } from 'framer-motion';
import { formatTime } from '../../utils/format';
import type { ReactionGroup } from '../../utils/reactions';
import type { MediaAttachment } from '../../types/api';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { fetchMediaPreview, fetchMediaUrl } from '../../services/api/media';

function AttachmentView({
  attachment,
  onMessageActions,
}: {
  attachment: MediaAttachment;
  onMessageActions?: () => void;
}) {
  const image = attachment.content_type.startsWith('image/');
  const video = attachment.content_type.startsWith('video/');
  const audio = attachment.content_type.startsWith('audio/');
  const visual = image || video;

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fullUrl, setFullUrl] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;

    if (visual) {
      fetchMediaPreview(attachment.id)
        .catch(() => fetchMediaUrl(attachment.id))
        .then((url) => {
          if (active) setPreviewUrl(url);
        })
        .catch(() => undefined);
    }

    return () => {
      active = false;
    };
  }, [attachment.id, visual]);

  useEffect(() => {
    if (!lightbox) return;

    let active = true;
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLightbox(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);

    if (visual) {
      fetchMediaUrl(attachment.id)
        .then((url) => {
          if (active) setFullUrl(url);
        })
        .catch(() => {
          if (active) setFullUrl(previewUrl);
        });
    }

    return () => {
      active = false;
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightbox, attachment.id, visual, previewUrl]);

  const download = async (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();

    if (downloading) return;

    setDownloading(true);

    try {
      const url = await fetchMediaUrl(attachment.id);
      const response = await fetch(url);

      if (!response.ok) {
        throw new Error('DOWNLOAD_FAILED');
      }

      const blobUrl = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');

      anchor.href = blobUrl;
      anchor.download = attachment.original_filename || 'download';

      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch {
      // Пользователь может повторить скачивание.
    } finally {
      setDownloading(false);
    }
  };

  const downloadButton = (
    <button
      type="button"
      className="media-download"
      aria-label={`Скачать ${attachment.original_filename}`}
      title="Скачать"
      onClick={download}
      disabled={downloading}
    >
      {downloading ? '…' : '↓'}
    </button>
  );

  const actionsButton = onMessageActions ? (
    <button
      type="button"
      className="media-actions"
      aria-label="Действия с сообщением"
      title="Действия с сообщением"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onMessageActions();
      }}
    >
      ⋯
    </button>
  ) : null;

  if (visual && !previewUrl) {
    return (
      <div className="media-file">
        {attachment.original_filename} · загружаем превью
      </div>
    );
  }

  const lightboxNode =
    lightbox && visual
      ? createPortal(
          <div
            className="media-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={image ? 'Просмотр изображения' : 'Просмотр видео'}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setLightbox(false);
              }
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="media-lightbox__close"
              aria-label="Закрыть просмотр"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setLightbox(false);
              }}
            >
              ×
            </button>

            {downloadButton}

            {image ? (
              fullUrl ? (
                <img
                  src={fullUrl}
                  alt={attachment.original_filename}
                />
              ) : (
                <span className="media-lightbox__loading">
                  Загружаем изображение…
                </span>
              )
            ) : fullUrl ? (
              <video
                src={fullUrl}
                controls
                autoPlay
                playsInline
                onClick={(event) => event.stopPropagation()}
              />
            ) : (
              <span className="media-lightbox__loading">
                Загружаем видео…
              </span>
            )}
          </div>,
          document.body,
        )
      : null;

  if (image) {
    return (
      <>
        <div className="media-visual">
          <button
            type="button"
            className="media-preview-button"
            onClick={(event) => {
              event.stopPropagation();
              setLightbox(true);
            }}
            aria-label="Открыть изображение"
          >
            <img
              className="media-image"
              src={previewUrl!}
              alt={attachment.original_filename}
              loading="lazy"
            />
          </button>

          {actionsButton}
          {downloadButton}
        </div>

        {lightboxNode}
      </>
    );
  }

  if (video) {
    return (
      <>
        <div className="media-visual">
          <video
            className="media-video"
            src={previewUrl!}
            controls
            preload="metadata"
            playsInline
            onClick={(event) => event.stopPropagation()}
          />

          {actionsButton}
          {downloadButton}
        </div>

        <button
          type="button"
          className="media-open-video"
          onClick={(event) => {
            event.stopPropagation();
            setLightbox(true);
          }}
        >
          Открыть на весь экран
        </button>

        {lightboxNode}
      </>
    );
  }

  if (audio) {
    return (
      <div className="media-audio-wrap">
        <audio
          className="media-audio"
          src={attachment.download_url ?? undefined}
          controls
          preload="metadata"
          onClick={(event) => event.stopPropagation()}
        />

        {actionsButton}
        {downloadButton}
      </div>
    );
  }

  return (
    <div className="media-file">
      <span aria-hidden="true">📎</span>

      <span>
        {attachment.original_filename}
        <small>{formatBytes(attachment.size_bytes)}</small>
      </span>

      {actionsButton}
      {downloadButton}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} КБ`;

  return `${(bytes / 1024 ** 2).toFixed(1)} МБ`;
}

export type BubbleStatus =
  | 'incoming'
  | 'sending'
  | 'sent'
  | 'read'
  | 'failed';

interface MessageBubbleProps {
  content: string;
  createdAt: string;
  own: boolean;
  status: BubbleStatus;
  failure: string | null;
  editedAt?: string | null;
  forwardedFrom?: string | null;
  replyTo?: {
    id: string;
    senderName: string;
    content: string;
  } | null;
  onSenderClick?: () => void;
  onReplyClick?: (id: string) => void;
  showSender: boolean;
  senderName: string;
  onRetry?: () => void;
  onClick?: () => void;
  reactions?: ReactionGroup[];
  attachments?: MediaAttachment[];
  onReactionsClick?: () => void;
}

function Ticks({ read }: { read: boolean }) {
  return (
    <svg
      className={`ticks${read ? ' ticks--read' : ''}`}
      width="16"
      height="11"
      viewBox="0 0 16 11"
      aria-hidden="true"
    >
      <path
        d="M1 5.5 L4.5 9 L10 2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {read && (
        <path
          d="M6 5.5 L9.5 9 L15 2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function MessageBubble({
  content,
  createdAt,
  own,
  status,
  failure,
  editedAt,
  forwardedFrom,
  replyTo,
  onSenderClick,
  onReplyClick,
  showSender,
  senderName,
  onRetry,
  onClick,
  reactions,
  attachments = [],
  onReactionsClick,
}: MessageBubbleProps) {
  const failed = status === 'failed';

  return (
    <div className={`bubble-row${own ? ' bubble-row--own' : ''}`}>
      <motion.div
        className={`bubble${own ? ' bubble--own' : ''}${
          failed ? ' bubble--failed' : ''
        }${onClick ? ' bubble--actionable' : ''}`}
        whileHover={{ y: -1 }}
        onClick={onClick}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        transition={{ duration: 0.2 }}
      >
        {showSender &&
          (onSenderClick ? (
            <button
              type="button"
              className="bubble__sender bubble__sender--link"
              onClick={(event) => {
                event.stopPropagation();
                onSenderClick();
              }}
            >
              {senderName}
            </button>
          ) : (
            <span className="bubble__sender">{senderName}</span>
          ))}

        {forwardedFrom && (
          <span className="bubble__forwarded">
            Переслано от {forwardedFrom}
          </span>
        )}

        {replyTo && (
          <button
            type="button"
            className="bubble__reply"
            onClick={(event) => {
              event.stopPropagation();
              onReplyClick?.(replyTo.id);
            }}
          >
            <span className="bubble__reply-sender">
              {replyTo.senderName}
            </span>

            <span className="bubble__reply-text">
              {replyTo.content}
            </span>
          </button>
        )}

        {attachments.length > 0 && (
          <div className="bubble__attachments">
            {attachments.map((attachment) => (
              <AttachmentView
                key={attachment.id}
                attachment={attachment}
                {...(onClick ? { onMessageActions: onClick } : {})}
              />
            ))}
          </div>
        )}

        {content && (
          <p className="bubble__text bubble__text--caption">
            {content}
          </p>
        )}

        {reactions && reactions.length > 0 && (
          reactions.length >= 3 ? (
            <button
              type="button"
              className="bubble__reaction-stack"
              aria-label="Показать реакции"
              onClick={(event) => {
                event.stopPropagation();
                onReactionsClick?.();
              }}
            >
              <span className="bubble__reaction-stack-icons">
                {reactions.slice(0, 3).map((group, index) => (
                  <span
                    key={group.emoji}
                    className="bubble__reaction-stack-icon"
                    style={{ zIndex: 3 - index }}
                  >
                    {group.emoji}
                  </span>
                ))}
              </span>

              <span className="bubble__reaction-count">
                {reactions.reduce((sum, group) => sum + group.count, 0)}
              </span>
            </button>
          ) : (
            <span className="bubble__reactions">
              {reactions.map((group) => (
                <button
                  key={group.emoji}
                  type="button"
                  className={`bubble__reaction${
                    group.mine ? ' bubble__reaction--mine' : ''
                  }`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onReactionsClick?.();
                  }}
                >
                  <span>{group.emoji}</span>

                  {group.count > 1 && (
                    <span className="bubble__reaction-count">
                      {group.count}
                    </span>
                  )}
                </button>
              ))}
            </span>
          )
        )}

        <span className="bubble__meta">
          {editedAt && <span>изменено</span>}

          <span>{formatTime(createdAt)}</span>

          {own && status === 'sending' && (
            <span className="bubble__state">Отправка...</span>
          )}

          {own && (status === 'sent' || status === 'read') && (
            <Ticks read={status === 'read'} />
          )}
        </span>
      </motion.div>

      {failed && (
        <div className="bubble-failure">
          <span className="error-text">
            {failure ?? 'Не отправлено'}
          </span>

          {onRetry && (
            <button
              type="button"
              className="link-button"
              onClick={onRetry}
            >
              Повторить
            </button>
          )}
        </div>
      )}
    </div>
  );
}
