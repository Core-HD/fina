import { create } from 'zustand';
import type {
  ChatSummary,
  MessageRead,
  NotificationRead,
  TimelineItem,
  UserStatus,
  UserProfilePatch,
} from '../types/api';
import type { SocketName, SocketStatus } from '../services/websocket/realtime';

export interface PendingMessage {
  localId: string;
  chatId: string;
  content: string;
  createdAt: string;
  status: 'sending' | 'failed';
  failure: string | null;
  replyToId: string | null;
}

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Per-chat: whether an older-page request is in flight (blocks duplicate requests). */
export type TimelineStatus = LoadStatus | 'loadingOlder';

interface ChatState {
  chats: ChatSummary[];
  chatsStatus: LoadStatus;
  chatsError: string | null;
  activeChatId: string | null;
  /** Unified feed per chat, chronological: messages and system events. */
  timelineByChat: Record<string, TimelineItem[]>;
  timelineStatus: Record<string, TimelineStatus>;
  hasOlderByChat: Record<string, boolean>;
  nextCursorByChat: Record<string, string | null>;
  pendingByChat: Record<string, PendingMessage[]>;
  clearVersionByChat: Record<string, number>;
  memberRolesVersion: Record<string, number>;
  /** Merged profile data by user id, updated from user_profile_updated / user_avatar_updated events. */
  userProfiles: Record<number, UserProfilePatch>;
  /** Incremented whenever a chat's avatar changes, so cached avatar URLs are refetched. */
  chatAvatarVersion: Record<string, number>;
  /** Bumped on user profile updates (fields and privacy toggles) so open profile views refetch. */
  profileVersion: Record<number, number>;
  blockedUserIds: number[];
  blockedByUserIds: number[];
  descriptionByChat: Record<string, string | null>;
  typingByChat: Record<string, Record<number, number>>;
  presence: Record<number, UserStatus>;
  socketStatus: Record<SocketName, SocketStatus>;
  notice: string | null;

  setChatsLoading: () => void;
  setChats: (chats: ChatSummary[]) => void;
  setChatsError: (message: string) => void;
  updateChatTitle: (chatId: string, title: string | null) => void;
  openChat: (chatId: string | null) => void;
  /** Clears the previous chat's feed state (timeline, cursor, hasMore, stale status). */
  resetTimeline: (chatId: string) => void;
  setTimelineLoading: (chatId: string, status: TimelineStatus) => void;
  setTimelineError: (chatId: string) => void;
  /** Merges a timeline page: prepends older items or appends new ones, deduplicating by kind+data.id. */
  mergeTimelinePage: (
    chatId: string,
    items: TimelineItem[],
    hasMore: boolean,
    nextCursor: string | null,
  ) => void;
  prependTimelineItems: (chatId: string, items: TimelineItem[]) => void;
  appendTimelineItems: (chatId: string, items: TimelineItem[]) => void;
  /** Adds a WebSocket message to the feed, deduplicating against HTTP-loaded items. */
  receiveMessage: (chatId: string, message: MessageRead, myId: number) => void;
  /** Adds a locally composed system event (e.g. member added/removed) to the feed. */
  addNotification: (chatId: string, text: string, type?: string) => void;
  /** Adds a server notification event to the feed; skips it if it already arrived via HTTP. */
  addNotificationData: (chatId: string, data: NotificationRead, myId: number) => void;
  applyChatCleared: (chatId: string) => void;
  markNotificationRead: (chatId: string, ids: string[]) => void;
  bumpMemberRoles: (chatId: string) => void;
  applyUserProfile: (userId: number, patch: UserProfilePatch) => void;
  bumpChatAvatar: (chatId: string) => void;
  removeMessage: (chatId: string, messageId: string) => void;
  updateMessage: (chatId: string, messageId: string, content: string, editedAt: string | null) => void;
  setMessageReactions: (chatId: string, messageId: string, reactions: MessageRead['reactions']) => void;
  recordReads: (chatId: string, messageIds: string[], userId: number, readAt: string) => void;
  recordRead: (chatId: string, messageId: string, userId: number, readAt: string) => void;
  setBlockedUsers: (userIds: number[]) => void;
  addBlockedUser: (userId: number) => void;
  removeBlockedUser: (userId: number) => void;
  addBlockedByUser: (userId: number) => void;
  removeBlockedByUser: (userId: number) => void;
  setBlockedByUsers: (userIds: number[]) => void;
  setChatDescription: (chatId: string, description: string | null) => void;
  acknowledgeSentMessage: (message: MessageRead) => void;
  addPending: (chatId: string, content: string, replyToId: string | null) => string;
  failPending: (chatId: string, localId: string, failure: string) => void;
  removePending: (chatId: string, localId: string) => void;
  setPresence: (userId: number, status: UserStatus) => void;
  setTyping: (chatId: string, userId: number, typing: boolean) => void;
  setSocketStatus: (socket: SocketName, status: SocketStatus) => void;
  setNotice: (message: string | null) => void;
  resetSession: () => void;
}

const createInitialState = () => ({
  chats: [] as ChatSummary[],
  chatsStatus: 'idle' as LoadStatus,
  chatsError: null as string | null,
  activeChatId: null as string | null,
  timelineByChat: {} as Record<string, TimelineItem[]>,
  timelineStatus: {} as Record<string, TimelineStatus>,
  hasOlderByChat: {} as Record<string, boolean>,
  nextCursorByChat: {} as Record<string, string | null>,
  pendingByChat: {} as Record<string, PendingMessage[]>,
  clearVersionByChat: {} as Record<string, number>,
  memberRolesVersion: {} as Record<string, number>,
  userProfiles: {} as Record<number, UserProfilePatch>,
  profileVersion: {} as Record<number, number>,
  chatAvatarVersion: {} as Record<string, number>,
  blockedUserIds: [] as number[],
  blockedByUserIds: [] as number[],
  descriptionByChat: {} as Record<string, string | null>,
  typingByChat: {} as Record<string, Record<number, number>>,
  presence: {} as Record<number, UserStatus>,
  socketStatus: { notifications: 'idle', chat: 'idle' } as Record<SocketName, SocketStatus>,
  notice: null as string | null,
});

/** Unique key of a timeline item: kind + server id. */
export function timelineItemKey(item: TimelineItem): string {
  return `${item.kind}:${item.data.id}`;
}

const TIMELINE_KIND_RANK = {
  message: 0,
  notification: 1,
} as const;

/**
 * Сохраняет точность микросекунд ISO-дат.
 * Date.parse сам по себе сохраняет только миллисекунды.
 */
function itemTime(item: TimelineItem): number {
  const value = item.data.created_at;
  const milliseconds = Date.parse(value);

  if (!Number.isFinite(milliseconds)) return 0;

  const fraction =
    value.match(/\.(\d+)(?=Z|[+-]\d{2}:?\d{2}$)/)?.[1] ?? '';

  const extraMicroseconds = Number(
    fraction.slice(3, 6).padEnd(3, '0') || '0',
  );

  return milliseconds * 1000 + extraMicroseconds;
}

function compareIds(a: string, b: string): number {
  const numA = Number(a);
  const numB = Number(b);
  if (
    Number.isSafeInteger(numA) &&
    Number.isSafeInteger(numB) &&
    String(numA) === a &&
    String(numB) === b
  ) {
    return numA - numB;
  }
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Порядок должен совпадать с сервером:
 * created_at ASC, rank ASC, id ASC.
 */
function compareTimelineItems(
  a: TimelineItem,
  b: TimelineItem,
): number {
  const timeDifference = itemTime(a) - itemTime(b);

  if (timeDifference !== 0) return timeDifference;

  const rankA = TIMELINE_KIND_RANK[a.kind];
  const rankB = TIMELINE_KIND_RANK[b.kind];

  if (rankA !== rankB) return rankA - rankB;

  return compareIds(String(a.data.id), String(b.data.id));
}

/** Merges incoming items without duplicates and preserves server ordering. */
function mergeItems(
  existing: TimelineItem[],
  incoming: TimelineItem[],
): TimelineItem[] {
  if (incoming.length === 0) return existing;

  const known = new Set(existing.map(timelineItemKey));
  const fresh = incoming.filter(
    (item) => !known.has(timelineItemKey(item)),
  );

  if (fresh.length === 0) return existing;

  return [...existing, ...fresh].sort(compareTimelineItems);
}

function mergeMessageIntoTimeline(items: TimelineItem[], message: MessageRead): TimelineItem[] {
  const key = timelineItemKey({ kind: 'message', data: message });
  const index = items.findIndex((item) => timelineItemKey(item) === key);
  if (index < 0) {
    return mergeItems(items, [{ kind: 'message', data: message }]);
  }
  const next = items.slice();
  next[index] = { kind: 'message', data: message };
  return next;
}

export function isNotification(
  item: TimelineItem,
): item is { kind: 'notification'; data: NotificationRead } {
  return item.kind === 'notification';
}

export function isClearNotification(item: TimelineItem): boolean {
  return isNotification(item) && item.data.type.startsWith('chat_cleared');
}

export type ChatActivity =
  | { kind: 'message'; at: string; message: MessageRead }
  | {
      kind: 'notice';
      at: string;
      notice: { id: string; text: string; createdAt: string; unread: boolean; kind?: string };
    }
  | { kind: 'reaction'; at: string; message: MessageRead; userId: number; emoji: string };

function toMs(iso: string): number {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : 0;
}

/** The most recent thing that happened in a chat: a message, a system event or a reaction. */
export function lastActivityOf(
  timeline: TimelineItem[] | undefined,
): ChatActivity | undefined {
  let best: ChatActivity | undefined;
  let bestMs = -1;
  const consider = (candidate: ChatActivity) => {
    const ms = toMs(candidate.at);
    if (ms >= bestMs) {
      best = candidate;
      bestMs = ms;
    }
  };
  (timeline ?? []).forEach((item) => {
    if (item.kind === 'message') {
      consider({ kind: 'message', at: item.data.created_at, message: item.data });
      item.data.reactions.forEach((reaction) => {
        const reactionMs = toMs(reaction.created_at);
        if (reactionMs > 0 && reactionMs > bestMs) {
          consider({
            kind: 'reaction',
            at: reaction.created_at,
            message: item.data,
            userId: reaction.user_id,
            emoji: reaction.emoji,
          });
        }
      });
    } else {
      consider({
        kind: 'notice',
        at: item.data.created_at,
        notice: {
          id: item.data.id,
          text: item.data.content,
          createdAt: item.data.created_at,
          unread: !item.data.is_read,
          kind: item.data.type,
        },
      });
    }
  });
  return best;
}

export function isReadBy(message: MessageRead, userId: number): boolean {
  return message.reads.some((receipt) => receipt.user_id === userId);
}

export function unreadCountOf(timeline: TimelineItem[] | undefined, myId: number): number {
  return (timeline ?? []).filter(
    (item) =>
      item.kind === 'message' && item.data.sender_id !== myId && !isReadBy(item.data, myId),
  ).length;
}

export function unreadNotificationsOf(timeline: TimelineItem[] | undefined): NotificationRead[] {
  return (timeline ?? [])
    .filter(isNotification)
    .map((item) => item.data)
    .filter((data) => !data.is_read);
}

export const useChatStore = create<ChatState>((set) => ({
  ...createInitialState(),

  setChatsLoading: () => set({ chatsStatus: 'loading', chatsError: null }),

  setChats: (chats) => set({ chats, chatsStatus: 'ready', chatsError: null }),

  setChatsError: (message) => set({ chatsStatus: 'error', chatsError: message }),

  updateChatTitle: (chatId, title) =>
    set((state) => ({
      chats: state.chats.map((chat) => (chat.id === chatId ? { ...chat, title } : chat)),
    })),

  openChat: (chatId) => set({ activeChatId: chatId }),

  resetTimeline: (chatId) =>
    set((state) => ({
      timelineByChat: { ...state.timelineByChat, [chatId]: [] },
      timelineStatus: { ...state.timelineStatus, [chatId]: 'idle' },
      hasOlderByChat: { ...state.hasOlderByChat, [chatId]: false },
      nextCursorByChat: { ...state.nextCursorByChat, [chatId]: null },
    })),

  setTimelineLoading: (chatId, status) =>
    set((state) => ({ timelineStatus: { ...state.timelineStatus, [chatId]: status } })),

  setTimelineError: (chatId) =>
    set((state) => ({ timelineStatus: { ...state.timelineStatus, [chatId]: 'error' } })),

  mergeTimelinePage: (chatId, items, hasMore, nextCursor) =>
    set((state) => {
      const existing = state.timelineByChat[chatId] ?? [];
      const wasLoadingOlder = state.timelineStatus[chatId] === 'loadingOlder';

      // Находим последний маркер очистки чата (по времени, а не просто с конца несортированного массива).
      const clearItems = existing.filter(isClearNotification);
      const cutoff =
        clearItems.length > 0
          ? clearItems.sort(compareTimelineItems)[clearItems.length - 1]
          : null;
      const cutoffTime = cutoff ? itemTime(cutoff) : null;

      // При догрузке старой истории (loadingOlder) не отрезаем более старые сообщения
      // маркером очистки, если он попал в existing случайно; для свежих страниц отсекаем.
      const filtered =
        cutoffTime === null || wasLoadingOlder
          ? items
          : items.filter((item) =>
              item.kind === 'message'
                ? itemTime(item) > cutoffTime
                : itemTime(item) >= cutoffTime,
            );

      const merged = mergeItems(existing, filtered);
      const hadFreshItems = merged.length > existing.length;

      // Если пришёл пустой/дублирующий ответ при hasMore=true, не затираем рабочий курсор на null.
      const resolvedCursor =
        items.length === 0 && hasMore && state.nextCursorByChat[chatId]
          ? state.nextCursorByChat[chatId]
          : nextCursor;

      const resolvedHasMore =
        wasLoadingOlder && items.length === 0 && !hadFreshItems ? false : hasMore;

      return {
        timelineByChat: { ...state.timelineByChat, [chatId]: merged },
        timelineStatus: { ...state.timelineStatus, [chatId]: 'ready' },
        hasOlderByChat: { ...state.hasOlderByChat, [chatId]: resolvedHasMore },
        nextCursorByChat: { ...state.nextCursorByChat, [chatId]: resolvedCursor },
      };
    }),

  prependTimelineItems: (chatId, items) =>
    set((state) => ({
      timelineByChat: {
        ...state.timelineByChat,
        [chatId]: mergeItems(state.timelineByChat[chatId] ?? [], items),
      },
      timelineStatus: { ...state.timelineStatus, [chatId]: 'ready' },
    })),

  appendTimelineItems: (chatId, items) =>
    set((state) => ({
      timelineByChat: {
        ...state.timelineByChat,
        [chatId]: mergeItems(state.timelineByChat[chatId] ?? [], items),
      },
      timelineStatus: { ...state.timelineStatus, [chatId]: 'ready' },
    })),

  receiveMessage: (chatId, message, myId) =>
    set((state) => {
      const timeline = state.timelineByChat[chatId] ?? [];
      const key = timelineItemKey({ kind: 'message', data: message });
      const alreadyExists = timeline.some((item) => timelineItemKey(item) === key);

      const pending = state.pendingByChat[chatId] ?? [];
      const ownEcho =
        message.sender_id === myId
          ? pending.find(
              (item) =>
                item.content === message.content &&
                (item.replyToId === null || item.replyToId === message.reply_to_id),
            )
          : undefined;
      const nextPending = ownEcho
        ? pending.filter((item) => item.localId !== ownEcho.localId)
        : pending;

      if (alreadyExists && nextPending === pending) {
        return {};
      }

      return {
        timelineByChat: {
          ...state.timelineByChat,
          [chatId]: alreadyExists ? timeline : mergeMessageIntoTimeline(timeline, message),
        },
        pendingByChat: { ...state.pendingByChat, [chatId]: nextPending },
      };
    }),

  addNotification: (chatId, text, type) =>
    set((state) => ({
      timelineByChat: {
        ...state.timelineByChat,
        [chatId]: mergeItems(state.timelineByChat[chatId] ?? [], [
          {
            kind: 'notification',
            data: {
              id: crypto.randomUUID(),
              user_id: null,
              actor_id: null,
              chat_id: chatId,
              type: type ?? 'chat_event',
              title: null,
              content: text,
              is_read: true,
              created_at: new Date().toISOString(),
            },
          },
        ]),
      },
    })),

  addNotificationData: (chatId, data, _myId) =>
    set((state) => {
      const timeline = state.timelineByChat[chatId] ?? [];
      if (
        timeline.some(
          (item) => timelineItemKey(item) === timelineItemKey({ kind: 'notification', data }),
        )
      ) {
        return {};
      }
      return {
        timelineByChat: {
          ...state.timelineByChat,
          [chatId]: mergeItems(timeline, [{ kind: 'notification', data }]),
        },
      };
    }),

  applyChatCleared: (chatId) =>
    set((state) => {
      const timeline = state.timelineByChat[chatId] ?? [];
      const clearItems = timeline.filter(isClearNotification);
      const lastClear =
        clearItems.length > 0
          ? clearItems.sort(compareTimelineItems)[clearItems.length - 1]
          : undefined;
      const typing = { ...state.typingByChat };
      delete typing[chatId];
      return {
        timelineByChat: { ...state.timelineByChat, [chatId]: lastClear ? [lastClear] : [] },
        timelineStatus: { ...state.timelineStatus, [chatId]: 'ready' },
        hasOlderByChat: { ...state.hasOlderByChat, [chatId]: false },
        nextCursorByChat: { ...state.nextCursorByChat, [chatId]: null },
        clearVersionByChat: {
          ...state.clearVersionByChat,
          [chatId]: (state.clearVersionByChat[chatId] ?? 0) + 1,
        },
        pendingByChat: { ...state.pendingByChat, [chatId]: [] },
        typingByChat: typing,
      };
    }),

  updateMessage: (chatId, messageId, content, editedAt) =>
    set((state) => ({
      timelineByChat: {
        ...state.timelineByChat,
        [chatId]: (state.timelineByChat[chatId] ?? []).map((item) =>
          item.kind === 'message' && item.data.id === messageId
            ? {
                kind: 'message' as const,
                data: { ...item.data, content, edited_at: editedAt },
              }
            : item,
        ),
      },
    })),

  setMessageReactions: (chatId, messageId, reactions) =>
    set((state) => ({
      timelineByChat: {
        ...state.timelineByChat,
        [chatId]: (state.timelineByChat[chatId] ?? []).map((item) =>
          item.kind === 'message' && item.data.id === messageId
            ? { kind: 'message' as const, data: { ...item.data, reactions } }
            : item,
        ),
      },
    })),

  removeMessage: (chatId, messageId) =>
    set((state) => ({
      timelineByChat: {
        ...state.timelineByChat,
        [chatId]: (state.timelineByChat[chatId] ?? [])
          .filter((item) => !(item.kind === 'message' && item.data.id === messageId))
          .map((item) =>
            item.kind === 'message' && item.data.reply_to?.id === messageId
              ? {
                  kind: 'message' as const,
                  data: { ...item.data, reply_to_id: null, reply_to: null },
                }
              : item,
          ),
      },
    })),

  recordReads: (chatId, messageIds, userId, readAt) =>
    set((state) => {
      const existing = state.timelineByChat[chatId];
      if (!existing || messageIds.length === 0) return {};
      const ids = new Set(messageIds);
      let changed = false;
      const next = existing.map((item) => {
        if (item.kind !== 'message' || !ids.has(item.data.id) || isReadBy(item.data, userId)) {
          return item;
        }
        changed = true;
        return {
          kind: 'message' as const,
          data: {
            ...item.data,
            reads: [...item.data.reads, { user_id: userId, read_at: readAt }],
          },
        };
      });
      return changed ? { timelineByChat: { ...state.timelineByChat, [chatId]: next } } : {};
    }),

  recordRead: (chatId, messageId, userId, readAt) =>
    set((state) => {
      const existing = state.timelineByChat[chatId];
      if (!existing) return {};
      let changed = false;
      const next = existing.map((item) => {
        if (
          item.kind === 'message' &&
          item.data.id === messageId &&
          !isReadBy(item.data, userId)
        ) {
          changed = true;
          return {
            kind: 'message' as const,
            data: {
              ...item.data,
              reads: [...item.data.reads, { user_id: userId, read_at: readAt }],
            },
          };
        }
        return item;
      });
      return changed ? { timelineByChat: { ...state.timelineByChat, [chatId]: next } } : {};
    }),

  markNotificationRead: (chatId, ids) =>
    set((state) => ({
      timelineByChat: {
        ...state.timelineByChat,
        [chatId]: (state.timelineByChat[chatId] ?? []).map((item) =>
          isNotification(item) && ids.includes(item.data.id)
            ? { kind: 'notification' as const, data: { ...item.data, is_read: true } }
            : item,
        ),
      },
    })),

  bumpMemberRoles: (chatId) =>
    set((state) => ({
      memberRolesVersion: {
        ...state.memberRolesVersion,
        [chatId]: (state.memberRolesVersion[chatId] ?? 0) + 1,
      },
    })),

  applyUserProfile: (userId, patch) =>
    set((state) => ({
      userProfiles: {
        ...state.userProfiles,
        [userId]: { ...state.userProfiles[userId], ...patch },
      },
      profileVersion: {
        ...state.profileVersion,
        [userId]: (state.profileVersion[userId] ?? 0) + 1,
      },
    })),

  bumpChatAvatar: (chatId) =>
    set((state) => ({
      chatAvatarVersion: {
        ...state.chatAvatarVersion,
        [chatId]: (state.chatAvatarVersion[chatId] ?? 0) + 1,
      },
    })),

  setChatDescription: (chatId, description) =>
    set((state) => ({
      descriptionByChat: { ...state.descriptionByChat, [chatId]: description },
    })),

  acknowledgeSentMessage: (message) =>
    set((state) => {
      const timeline = state.timelineByChat[message.chat_id] ?? [];
      const pending = state.pendingByChat[message.chat_id] ?? [];
      const matchIndex = pending.findIndex(
        (item) =>
          item.status === 'sending' &&
          item.content === message.content &&
          item.replyToId === message.reply_to_id,
      );
      return {
        timelineByChat: {
          ...state.timelineByChat,
          [message.chat_id]: mergeMessageIntoTimeline(timeline, message),
        },
        pendingByChat: {
          ...state.pendingByChat,
          [message.chat_id]:
            matchIndex < 0 ? pending : pending.filter((_, index) => index !== matchIndex),
        },
      };
    }),

  addPending: (chatId, content, replyToId) => {
    const localId = crypto.randomUUID();
    set((state) => ({
      pendingByChat: {
        ...state.pendingByChat,
        [chatId]: [
          ...(state.pendingByChat[chatId] ?? []),
          {
            localId,
            chatId,
            content,
            createdAt: new Date().toISOString(),
            status: 'sending',
            failure: null,
            replyToId,
          },
        ],
      },
    }));
    return localId;
  },

  failPending: (chatId, localId, failure) =>
    set((state) => {
      const list = state.pendingByChat[chatId] ?? [];
      if (!list.some((item) => item.localId === localId)) return {};
      return {
        pendingByChat: {
          ...state.pendingByChat,
          [chatId]: list.map((item) =>
            item.localId === localId ? { ...item, status: 'failed', failure } : item,
          ),
        },
      };
    }),

  removePending: (chatId, localId) =>
    set((state) => ({
      pendingByChat: {
        ...state.pendingByChat,
        [chatId]: (state.pendingByChat[chatId] ?? []).filter((item) => item.localId !== localId),
      },
    })),

  setPresence: (userId, status) =>
    set((state) => ({ presence: { ...state.presence, [userId]: status } })),

  setTyping: (chatId, userId, typing) =>
    set((state) => {
      const current = { ...(state.typingByChat[chatId] ?? {}) };
      if (typing) {
        current[userId] = Date.now();
      } else {
        delete current[userId];
      }
      return { typingByChat: { ...state.typingByChat, [chatId]: current } };
    }),

  setSocketStatus: (socket, status) =>
    set((state) => ({ socketStatus: { ...state.socketStatus, [socket]: status } })),

  setBlockedUsers: (userIds) => set({ blockedUserIds: [...new Set(userIds)] }),

  addBlockedUser: (userId) =>
    set((state) => ({
      blockedUserIds: state.blockedUserIds.includes(userId)
        ? state.blockedUserIds
        : [...state.blockedUserIds, userId],
    })),

  removeBlockedUser: (userId) =>
    set((state) => ({
      blockedUserIds: state.blockedUserIds.filter((id) => id !== userId),
    })),

  addBlockedByUser: (userId) =>
    set((state) => ({
      blockedByUserIds: state.blockedByUserIds.includes(userId)
        ? state.blockedByUserIds
        : [...state.blockedByUserIds, userId],
    })),

  removeBlockedByUser: (userId) =>
    set((state) => ({
      blockedByUserIds: state.blockedByUserIds.filter((id) => id !== userId),
    })),

  setBlockedByUsers: (userIds) => set({ blockedByUserIds: [...new Set(userIds)] }),

  setNotice: (message) => set({ notice: message }),

  resetSession: () => set(createInitialState()),
}));