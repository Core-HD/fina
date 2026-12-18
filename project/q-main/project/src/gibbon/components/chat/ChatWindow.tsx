import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ChangeEvent,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Avatar } from '../common/Avatar';
import { Gibbon } from '../mascot/Gibbon';
import { MessageList } from './MessageList';
import { EmojiPickerDialog } from './EmojiPickerDialog';
import { ReactionsDialog } from './ReactionsDialog';
import { myReactionOf } from '../../utils/reactions';
import { MessageActionsDialog } from './MessageActionsDialog';
import { ForwardMessageDialog } from './ForwardMessageDialog';
import { useChatMembers } from '../../hooks/useChatMembers';
import { TypingIndicator } from './TypingIndicator';
import { ArrowLeft, Paperclip, X } from 'lucide-react';
import { isPhoneBrowser } from '../../utils/device';
import { ChatActionsMenu, ChatRenameForm } from '../sidebar/ChatList';
import {
  acknowledgeIncomingMessages,
  leaveChat,
  loadOlder,
  reactToMessage,
  retryPendingMessage,
  sendChatMessage,
  unblockOpponent,
} from '../../services/chatSync';
import { sendTyping } from '../../services/websocket/realtime';
import { useAuthStore } from '../../store/authStore';
import { useChatStore } from '../../store/chatStore';
import { useUiStore } from '../../store/uiStore';
import { useContactNames } from '../../store/contactsStore';
import { chatTitle, opponentOf } from '../../utils/format';
import type { MessageRead, UserStatus } from '../../types/api';
import { uploadMediaFiles } from '../../services/api/media';
import { sendMessageWithAttachments } from '../../services/api/chats';

export function ChatWindow() {
  const contactNames = useContactNames();
  const myIdForTitle = useAuthStore((state) => state.user?.id ?? null);
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const activeChatId = useChatStore((state) => state.activeChatId);

  const chat = useChatStore((state) =>
    state.chats.find((item) => item.id === state.activeChatId) ?? null,
  );

  const timeline = useChatStore((state) =>
    state.activeChatId
      ? state.timelineByChat[state.activeChatId]
      : undefined,
  );

  const messagesStatus = useChatStore((state) =>
    state.activeChatId
      ? state.timelineStatus[state.activeChatId]
      : undefined,
  );

  const hasOlder = useChatStore((state) =>
    state.activeChatId
      ? state.hasOlderByChat[state.activeChatId] ?? false
      : false,
  );

  const pending = useChatStore((state) =>
    state.activeChatId
      ? state.pendingByChat[state.activeChatId]
      : undefined,
  );

  const presence = useChatStore((state) => state.presence);
  const blockedUserIds = useChatStore((state) => state.blockedUserIds);
  const blockedByUserIds = useChatStore((state) => state.blockedByUserIds);
  const chatSocket = useChatStore((state) => state.socketStatus.chat);

  const rightPanelOpen = useUiStore((state) => state.rightPanelOpen);
  const toggleRightPanel = useUiStore((state) => state.toggleRightPanel);
  const setMemberProfile = useUiStore((state) => state.setMemberProfile);

  const memberRolesVersion = useChatStore((state) =>
    state.activeChatId
      ? state.memberRolesVersion[state.activeChatId] ?? 0
      : 0,
  );

  const roles = useChatMembers(
    chat?.type === 'group' ? activeChatId : null,
    `${chat?.members.map((member) => member.id).join(',') ?? ''}:${memberRolesVersion}`,
  );

  const [actionMessage, setActionMessage] =
    useState<MessageRead | null>(null);

  const [reactionDialog, setReactionDialog] = useState<{
    mode: 'pick' | 'who';
    messageId: string;
  } | null>(null);

  const [forwardMessage, setForwardMessage] =
    useState<MessageRead | null>(null);

  const [replyTo, setReplyTo] = useState<MessageRead | null>(null);
  const [renaming, setRenaming] = useState(false);

  const clearVersion = useChatStore((state) =>
    activeChatId
      ? state.clearVersionByChat[activeChatId] ?? 0
      : 0,
  );

  useEffect(() => {
    setActionMessage(null);
    setReactionDialog(null);
    setForwardMessage(null);
    setReplyTo(null);
    setRenaming(false);
  }, [activeChatId, clearVersion]);

  useEffect(() => {
    if (myId !== null && timeline && activeChatId) {
      const chatMessages = timeline
        .filter((item) => item.kind === 'message')
        .map((item) => item.data);
      acknowledgeIncomingMessages(activeChatId, chatMessages, myId);
    }
  }, [activeChatId, timeline, myId]);

  if (!chat || !activeChatId || myId === null) {
    return (
      <section className="chat-window chat-window--empty glass">
        <Gibbon size={180} />
        <h2>Выберите диалог</h2>
        <p className="muted">
          Здесь появятся сообщения выбранного собеседника.
        </p>
      </section>
    );
  }

  const title = chatTitle(chat, contactNames, myIdForTitle);
  const opponent = opponentOf(chat, myId);

  const opponentBlocked =
    opponent !== null && blockedUserIds.includes(opponent.id);

  const blockedByOpponent =
    opponent !== null && blockedByUserIds.includes(opponent.id);

  const chatDisabled = opponentBlocked || blockedByOpponent;
  const canShowUnblock = opponentBlocked && !blockedByOpponent;

  const memberNames = Object.fromEntries(
    chat.members.map((member) => [member.id, member.name]),
  );

  const roleByUser = new Map(
    (roles.members ?? []).map((member) => [
      member.id,
      member.role,
    ]),
  );

  const myRole = roleByUser.get(myId);

  const reactionTarget = reactionDialog
    ? (timeline ?? []).find(
        (item) =>
          item.kind === 'message' &&
          item.data.id === reactionDialog.messageId,
      )
    : null;

  const openSenderProfile = (senderId: number) => {    if (blockedUserIds.includes(senderId)) return;

    const member = chat.members.find(
      (item) => item.id === senderId,
    );

    if (member) {
      setMemberProfile(member);
    }
  };

  const canManageMessage = (message: MessageRead) => {
    if (message.sender_id === myId || myRole === 'OWNER') {
      return true;
    }

    const senderRole = roleByUser.get(message.sender_id);

    return (
      myRole === 'ADMIN' &&
      senderRole !== undefined &&
      senderRole !== 'OWNER'
    );
  };

  const phone = isPhoneBrowser();

  const closeChatOnPhone = () => {
    useUiStore.getState().setRightPanelOpen(false);
    leaveChat();
  };

  const status: UserStatus | null = opponent
    ? presence[opponent.id] ?? null
    : null;

  const subtitle =
    chat.type === 'group'
      ? `${chat.members.length} участников`
      : status === 'online'
        ? 'В сети'
        : 'Не в сети';

  return (
    <section className="chat-window glass">
      <div className="chat-header chat-header--with-actions">
        {phone && (
          <button
            type="button"
            className="phone-back"
            onClick={closeChatOnPhone}
            aria-label="Назад к списку чатов"
          >
            <ArrowLeft size={22} />
          </button>
        )}

        {renaming && opponent ? (
          <div className="chat-header__rename">
            <ChatRenameForm
              contactUserId={opponent.id}
              initialName={title}
              onDone={() => setRenaming(false)}
            />
          </div>
        ) : (
          <button
            type="button"
            className="chat-header__info"
            onClick={toggleRightPanel}
            aria-expanded={rightPanelOpen}
            aria-label={
              chat.type === 'group'
                ? 'Информация о группе'
                : 'Открыть профиль собеседника'
            }
          >
            <Avatar
              name={title}
              size={44}
              status={chat.type === 'direct' ? status : null}
              avatarMediaId={
                chat.type === 'direct'
                  ? opponent?.avatar_media_id ?? null
                  : null
              }
              {...(chat.type === 'direct' && opponent?.id !== undefined
                ? { userId: opponent.id }
                : {})}
              {...(chat.type === 'group'
                ? { chatId: chat.id }
                : {})}
            />

            <div className="chat-header__meta">
              <h2>{title}</h2>
              <span className="muted">{subtitle}</span>
            </div>
          </button>
        )}

        <ChatActionsMenu
          key={activeChatId}
          chat={chat}
          title={title}
          className="chat-header__menu"
          onRename={() => setRenaming(true)}
        />
      </div>

      <MessageList
        chatId={activeChatId}
        timeline={timeline ?? []}
        pending={pending ?? []}
        myId={myId}
        loading={messagesStatus === 'loading'}
        loadingOlder={messagesStatus === 'loadingOlder'}
        failed={messagesStatus === 'error'}
        hasOlder={hasOlder}
        memberNames={memberNames}
        onLoadOlder={() => void loadOlder(activeChatId)}
        onRetry={(localId) =>
          retryPendingMessage(activeChatId, localId)
        }
        onMessageAction={(message) => setActionMessage(message)}
        onSenderClick={openSenderProfile}
        onReactionsClick={(message) =>
          setReactionDialog({
            mode: 'who',
            messageId: message.id,
          })
        }
      />

      <AnimatePresence>
        {actionMessage && (
          <MessageActionsDialog
            message={actionMessage}
            canEdit={actionMessage.sender_id === myId}
            canDelete={canManageMessage(actionMessage)}
            onClose={() => setActionMessage(null)}
            onForward={() => {
              setForwardMessage(actionMessage);
              setActionMessage(null);
            }}
            onReply={() => {
              setReplyTo(actionMessage);
              setActionMessage(null);
            }}
            onReact={() => {
              setReactionDialog({
                mode: 'pick',
                messageId: actionMessage.id,
              });
              setActionMessage(null);
            }}
          />
        )}

        {reactionTarget?.kind === 'message' && reactionDialog?.mode === 'pick' && (
          <EmojiPickerDialog
            key="reaction-pick"
            currentEmoji={myReactionOf(
              reactionTarget.data.reactions,
              myId,
            )}
            onPick={(emoji) => {
              void reactToMessage(
                reactionTarget.data.chat_id,
                reactionTarget.data.id,
                emoji,
              );
              setReactionDialog(null);
            }}
            onClose={() => setReactionDialog(null)}
          />
        )}

        {reactionTarget?.kind === 'message' && reactionDialog?.mode === 'who' && (
          <ReactionsDialog
            key="reaction-who"
            reactions={reactionTarget.data.reactions}
            myId={myId}
            nameOf={(userId) =>
              chat.members.find(
                (member) => member.id === userId,
              )?.name ?? 'Участник'
            }
            onOpenProfile={(userId) => {
              setReactionDialog(null);
              openSenderProfile(userId);
            }}
            onRemoveMine={(emoji) => {
              void reactToMessage(
                reactionTarget.data.chat_id,
                reactionTarget.data.id,
                emoji,
              );
              setReactionDialog(null);
            }}
            onClose={() => setReactionDialog(null)}
          />
        )}

        {forwardMessage && (
          <ForwardMessageDialog
            message={forwardMessage}
            onClose={() => setForwardMessage(null)}
          />
        )}
      </AnimatePresence>

      <div className="chat-footer">
        <TypingIndicator
          chatId={activeChatId}
          myId={myId}
        />

        {replyTo && (
          <div className="composer__reply">
            <div className="composer__reply-body">
              <span className="composer__reply-title">
                Ответ: {memberNames[replyTo.sender_id] ?? 'Участник'}
              </span>

              <span className="composer__reply-text">
                {replyTo.content}
              </span>
            </div>

            <button
              type="button"
              className="composer__reply-close"
              aria-label="Отменить ответ"
              onClick={() => setReplyTo(null)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                aria-hidden="true"
              >
                <path
                  d="M2 2 L12 12 M12 2 L2 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        )}

        {chatDisabled ? (
          <div className="composer-blocked-wrapper">
            <p className="muted composer-blocked">
              {blockedByOpponent
                ? 'Вас заблокировали.'
                : 'Вы заблокировали этого пользователя.'}
            </p>

            {canShowUnblock && opponent && (
              <button
                type="button"
                className="btn-primary composer-blocked__unblock"
                onClick={() => {
                  if (
                    !window.confirm(
                      `Разблокировать «${opponent.name}»?`,
                    )
                  ) {
                    return;
                  }

                  void unblockOpponent(opponent).catch(() => {
                    useChatStore
                      .getState()
                      .setNotice(
                        'Не удалось разблокировать пользователя. Попробуйте ещё раз.',
                      );
                  });
                }}
              >
                Разблокировать
              </button>
            )}
          </div>
        ) : (
          <Composer
            chatId={activeChatId}
            connected={chatSocket === 'open'}
            replyToId={replyTo?.id ?? null}
            onReplySent={() => setReplyTo(null)}
          />
        )}
      </div>
    </section>
  );
}

interface ComposerProps {
  chatId: string;
  connected: boolean;
  replyToId: string | null;
  onReplySent: () => void;
}

function Composer({
  chatId,
  connected,
  replyToId,
  onReplySent,
}: ComposerProps) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const token = useAuthStore((state) => state.token);

  useEffect(() => {
    const element = textareaRef.current;

    if (!element) return;

    element.style.height = 'auto';
    element.style.height = `${Math.min(
      element.scrollHeight,
      160,
    )}px`;
  }, [text]);

  useEffect(() => {
    setText('');
    setFiles([]);
    setFilePreviews([]);
    setUploadError(null);
  }, [chatId]);

  useEffect(() => {
    return () => {
      const pendingIds = (
        useChatStore.getState().pendingByChat[chatId] ?? []
      )
        .filter((item) => item.status === 'sending')
        .map((item) => item.localId);

      pendingIds.forEach((id) =>
        useChatStore
          .getState()
          .failPending(
            chatId,
            id,
            'Отправка прервана при смене чата',
          ),
      );
    };
  }, [chatId]);

  useEffect(() => {
    const urls = files.map((file) =>
      file.type.startsWith('image/')
        ? URL.createObjectURL(file)
        : '',
    );

    setFilePreviews(urls);

    return () => {
      urls.forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [files]);

  // ВАЖНО: читаем FileList синхронно, до setState.
  const handleFileSelect = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const input = event.currentTarget;
    const selectedFiles = Array.from(input.files ?? []);

    // Очищаем input после сохранения списка файлов.
    input.value = '';

    if (selectedFiles.length === 0) return;

    setFiles((current) =>
      [...current, ...selectedFiles].slice(0, 10),
    );

    setUploadError(null);
  };

  const removeFile = (indexToRemove: number) => {
    setFiles((current) =>
      current.filter((_, index) => index !== indexToRemove),
    );
  };

  const send = async () => {
    if (
      uploading ||
      (text.trim().length === 0 && files.length === 0) ||
      !token
    ) {
      return;
    }

    if (files.length === 0) {
      void sendChatMessage(chatId, text, replyToId);

      setText('');
      onReplySent();
      setJustSent((count) => count + 1);

      return;
    }

    setUploading(true);
    setUploadError(null);

    try {
      // Promise.all сохраняет исходный порядок выбранных файлов.
      const attachmentIds = await uploadMediaFiles(
        files,
        token,
      );

      const message = await sendMessageWithAttachments(
        token,
        chatId,
        text.trim(),
        attachmentIds,
        replyToId,
      );

      useChatStore
        .getState()
        .acknowledgeSentMessage(message);

      setText('');
      setFiles([]);
      onReplySent();
      setJustSent((count) => count + 1);
    } catch (error) {
      console.error('Ошибка отправки вложений:', error);

      if (
        error instanceof Error &&
        error.message === 'FILE_TOO_LARGE'
      ) {
        setUploadError('Файл превышает лимит размера.');
      } else if (
        error instanceof Error &&
        error.message === 'UNSUPPORTED_FILE_TYPE'
      ) {
        setUploadError('Этот тип файла не поддерживается.');
      } else {
        setUploadError(
          'Не удалось отправить вложение. Проверьте соединение и настройки S3.',
        );
      }
    } finally {
      setUploading(false);
    }
  };

  const handleKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void send();
    }
  };

  const handleChange = (value: string) => {
    setText(value);

    if (value.trim().length > 0) {
      sendTyping();
    }
  };

  return (
    <div className="composer-wrap">
      {files.length > 0 && (
        <div className="composer-files">
          {files.map((file, index) => (
            <div
              className="composer-file"
              key={`${file.name}-${file.lastModified}-${index}`}
            >
              {filePreviews[index] ? (
                <img
                  src={filePreviews[index]}
                  alt=""
                />
              ) : (
                <span aria-hidden="true">📎</span>
              )}

              <span>{file.name}</span>

              <button
                type="button"
                aria-label={`Убрать ${file.name}`}
                onClick={() => removeFile(index)}
                disabled={uploading}
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      {uploadError && (
        <p className="field-error composer-error">
          {uploadError}
        </p>
      )}

      <div className="composer">
        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          multiple
          accept={[
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif',
            'video/mp4',
            'video/webm',
            'audio/mpeg',
            'audio/ogg',
            'audio/wav',
            'audio/mp4',
            'application/pdf',
            'application/zip',
          ].join(',')}
          onChange={handleFileSelect}
        />

        <button
          type="button"
          className="btn-ghost composer__attach"
          aria-label="Прикрепить файлы"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || !connected}
        >
          <Paperclip size={20} />
        </button>

        <textarea
          ref={textareaRef}
          className="field composer__input"
          rows={1}
          maxLength={10000}
          value={text}
          onChange={(event) =>
            handleChange(event.target.value)
          }
          onKeyDown={handleKeyDown}
          placeholder={
            connected
              ? 'Напишите сообщение'
              : 'Подключаемся к чату...'
          }
          aria-label="Текст сообщения"
        />

        <motion.button
          type="button"
          className="btn-primary composer__send"
          onClick={() => void send()}
          disabled={
            uploading ||
            (text.trim().length === 0 && files.length === 0)
          }
          whileTap={{ scale: 0.92 }}
          aria-label="Отправить"
        >
          <AnimatePresence mode="wait">
            <motion.span
              key={justSent}
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{
                type: 'spring',
                stiffness: 420,
                damping: 18,
              }}
            >
              {uploading ? 'Загрузка...' : 'Отправить'}
            </motion.span>
          </AnimatePresence>
        </motion.button>
      </div>
    </div>
  );
}