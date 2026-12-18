import { useEffect } from 'react';
import {
  acknowledgeActiveChat,
  confirmRead,
  handleChatCleared,
  resetReadQueue,
  chatOpponentUserId,
  chatIdByActorId,
  chatIdByContent,
  handleChatDeleted,
  leaveChat,
  loadBlockedUsers,
  loadLatest,
  markChatNotificationsRead,
  refreshChats,
  retryUnsentMessages,
} from '../services/chatSync';
import { connectNotifications, connectToChat, disconnectAll, sendPresence, subscribeRealtime } from '../services/websocket/realtime';
import { refreshAccessToken } from '../services/api/session';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import type { ChatSocketEvent, NotificationEvent, UserProfilePatch } from '../types/api';

const TYPING_VISIBLE_MS = 3500;

function applyProfileAndAvatarEvent(
  event: NotificationEvent | ChatSocketEvent,
): boolean {
  const store = useChatStore.getState();

  switch (event.type) {
    case 'user_profile_updated': {
      const patch: UserProfilePatch = {};

      if ('name' in event && event.name !== undefined) patch.name = event.name;
      if ('username' in event && event.username !== undefined) patch.username = event.username;
      if ('bio' in event && event.bio !== undefined) patch.bio = event.bio;
      if ('birthday' in event && event.birthday !== undefined) patch.birthday = event.birthday;
      if ('is_bio_hidden' in event && event.is_bio_hidden !== undefined) {
        patch.is_bio_hidden = event.is_bio_hidden;
      }
      if ('is_birthday_hidden' in event && event.is_birthday_hidden !== undefined) {
        patch.is_birthday_hidden = event.is_birthday_hidden;
      }
      if ('is_email_hidden' in event && event.is_email_hidden !== undefined) {
        patch.is_email_hidden = event.is_email_hidden;
      }
      if ('is_avatar_hidden' in event && event.is_avatar_hidden !== undefined) {
        patch.is_avatar_hidden = event.is_avatar_hidden;
      }

      store.applyUserProfile(event.user_id, patch);
      return true;
    }

    case 'user_avatar_updated':
      store.applyUserProfile(event.user_id, {
        avatar_media_id: event.avatar_media_id,
        avatar_url: event.avatar_url,
      });
      return true;

    case 'chat_avatar_updated':
      store.bumpChatAvatar(event.chat_id);
      return true;

    case 'chat_avatar_deleted':
      store.bumpChatAvatar(event.chat_id);
      return true;

    default:
      return false;
  }
}

export function useRealtimeSync(userId: number | null): void {
  useEffect(() => {
    const token = useAuthStore.getState().token;
    if (userId === null || !token) return;
    const typingTimers = new Map<string, number>();
    let hasConnectedBefore = false;

    const handleNotification = (event: NotificationEvent) => {
      if (applyProfileAndAvatarEvent(event)) return;
      const chatStore = useChatStore.getState();
      switch (event.type) {
        case 'new_message': {
          const knownChat = chatStore.chats.some((chat) => chat.id === event.chat_id);
          chatStore.receiveMessage(event.chat_id, event.message, userId);
          if (!knownChat) void refreshChats();
          return;
        }
        case 'message_read':
          if (event.user_id === userId) confirmRead(event.chat_id, event.message_id);
          chatStore.recordRead(event.chat_id, event.message_id, event.user_id, event.read_at);
          return;
        case 'user_status':
          chatStore.setPresence(event.user_id, event.status);
          return;
        case 'new_chat':
          void refreshChats();
          return;
        case 'added_to_chat':
          void refreshChats();
          return;
        case 'member_added':
          if (event.user_id !== userId) {
            chatStore.addNotification(event.chat_id, `Пользователь ${event.username} добавлен в группу`);
          }
          void refreshChats();
          return;
        case 'notification': {
          const { notification } = event;
          const resolvedChatId = notification.chat_id
            ?? (notification.actor_id !== null && notification.actor_id !== userId
              ? chatIdByActorId(notification.actor_id)
              : notification.user_id !== null && notification.user_id !== userId
                ? chatIdByActorId(notification.user_id)
                : chatIdByContent(notification.content));
          if (resolvedChatId) {
            chatStore.addNotificationData(resolvedChatId, notification, userId);
            if (resolvedChatId === useChatStore.getState().activeChatId) {
              void markChatNotificationsRead(resolvedChatId);
            }
          }
          if (notification.type === 'user_blocked') {
            const myId = useAuthStore.getState().user?.id ?? null;
            const actorId = notification.actor_id;
            if (actorId !== null && myId !== null && actorId !== myId) {
              chatStore.addBlockedByUser(actorId);
            } else if (notification.chat_id) {
              const opponentId = chatOpponentUserId(notification.chat_id);
              if (opponentId !== null) chatStore.addBlockedByUser(opponentId);
            }
          }
          if (notification.type === 'user_unblocked') {
            const actorId = notification.actor_id;
            if (actorId !== null) {
              chatStore.removeBlockedByUser(actorId);
            } else if (notification.chat_id) {
              const opponentId = chatOpponentUserId(notification.chat_id);
              if (opponentId !== null) chatStore.removeBlockedByUser(opponentId);
            }
          }
          if (
            notification.type === 'added_to_chat' ||
            notification.type === 'member_added' ||
            notification.type === 'member_removed' ||
            notification.type === 'member_left'
          ) {
            void refreshChats();
          }
          return;
        }
        case 'member_removed': {
          const name = chatStore.chats.find((chat) => chat.id === event.chat_id)?.members.find((m) => m.id === event.user_id)?.name;
          chatStore.addNotification(event.chat_id, `${name ?? 'Участник'} удалён из группы`);
          void refreshChats();
          return;
        }
        case 'removed_from_chat':
          if (chatStore.activeChatId === event.chat_id) {
            leaveChat();
            chatStore.setNotice('Вас удалили из группы');
          }
          void refreshChats();
          return;
        case 'chat_updated':
          chatStore.updateChatTitle(event.chat_id, event.title);
          return;
        case 'message_edited':
          chatStore.updateMessage(event.chat_id, event.message_id, event.content, event.edited_at);
          return;
        case 'user_blocked':
          return;
        case 'user_unblocked':
          chatStore.removeBlockedByUser(event.user_id);
          return;
        case 'message_reactions_updated':
          chatStore.setMessageReactions(event.chat_id, event.message_id, event.reactions);
          return;
        case 'message_deleted':
          chatStore.removeMessage(event.chat_id, event.message_id);
          return;
        case 'chat_cleared':
          handleChatCleared(event.chat_id);
          return;
        case 'chat_deleted':
          handleChatDeleted(event.chat_id);
          return;
        case 'error':
          chatStore.setNotice(event.detail);
      }
    };

    const handleChatEvent = (event: ChatSocketEvent) => {
      if (applyProfileAndAvatarEvent(event)) return;
      const chatStore = useChatStore.getState();
      const activeChatId = chatStore.activeChatId;
      if (
        event.type === 'new_message' ||
        event.type === 'message_read' ||
        event.type === 'message_reactions_updated' ||
        event.type === 'chat_cleared' ||
        event.type === 'notification'
      ) {
        handleNotification(event);
        return;
      }
      if (event.type === 'member_role_changed') {
        chatStore.bumpMemberRoles(event.chat_id);
        return;
      }
      if (event.type === 'chat_description_updated') {
        chatStore.setChatDescription(event.chat_id, event.description);
        return;
      }
      if (event.type === 'error') {
        if (activeChatId) {
          const pending = chatStore.pendingByChat[activeChatId]?.find((item) => item.status === 'sending');
          if (pending) chatStore.failPending(activeChatId, pending.localId, event.detail);
        }
        chatStore.setNotice(event.detail);
        return;
      }
      if (event.type !== 'typing') return;
      const key = `${event.chat_id}:${event.user_id}`;
      chatStore.setTyping(event.chat_id, event.user_id, true);
      window.clearTimeout(typingTimers.get(key));
      typingTimers.set(
        key,
        window.setTimeout(() => {
          useChatStore.getState().setTyping(event.chat_id, event.user_id, false);
          typingTimers.delete(key);
        }, TYPING_VISIBLE_MS),
      );
    };

    const unsubscribe = subscribeRealtime({
      onNotification: handleNotification,
      onChatEvent: handleChatEvent,
      onStatus: (socket, status) => useChatStore.getState().setSocketStatus(socket, status),
      onOpen: (socket) => {
        if (socket === 'chat') {
          acknowledgeActiveChat();
          const openChatId = useChatStore.getState().activeChatId;
          if (openChatId) retryUnsentMessages(openChatId);
          return;
        }
        if (socket !== 'notifications') return;
        sendPresence(userId, 'online');
        const activeChatId = useChatStore.getState().activeChatId;
        if (hasConnectedBefore) {
          void refreshChats();
          if (activeChatId) void loadLatest(activeChatId);
        }
        hasConnectedBefore = true;
      },
      onAuthFailed: () => {
        void refreshAccessToken().then((fresh) => {
          if (!fresh) return;
          connectNotifications(fresh);
          const activeChatId = useChatStore.getState().activeChatId;
          if (activeChatId) connectToChat(activeChatId, fresh);
        });
      },
      onError: (detail) => useChatStore.getState().setNotice(detail),
    });

    connectNotifications(token);
    void refreshChats();
    void loadBlockedUsers();

    return () => {
      unsubscribe();
      typingTimers.forEach((timer) => window.clearTimeout(timer));
      typingTimers.clear();
      sendPresence(userId, 'offline');
      disconnectAll();
      resetReadQueue();
      useChatStore.getState().resetSession();
    };
  }, [userId]);
}