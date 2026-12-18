import { parseReactions, parseReceipts, parseServerNotification } from '../api/parsers';
import type { PrivacyVisibility } from '../api/settings';
import type { ChatSocketEvent, MessageRead, NotificationEvent } from '../../types/api';

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null;
}

/** Server sends numeric ids as numbers or numeric strings ("4"). */
function toUserId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

function toNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

const VISIBILITY_VALUES: readonly PrivacyVisibility[] = ['nobody', 'only_contacts', 'everyone'];

function toVisibility(value: unknown): PrivacyVisibility | undefined {
  return typeof value === 'string' && (VISIBILITY_VALUES as readonly string[]).includes(value)
    ? (value as PrivacyVisibility)
    : undefined;
}

function isMessage(value: unknown): value is MessageRead {
  const senderId = isDict(value) ? toUserId(value['sender_id']) : null;
  return (
    isDict(value) &&
    typeof value['id'] === 'string' &&
    typeof value['chat_id'] === 'string' &&
    senderId !== null &&
    typeof value['content'] === 'string' &&
    typeof value['created_at'] === 'string'
  );
}

export function parseNotificationEvent(raw: unknown): NotificationEvent | null {
  if (!isDict(raw) || typeof raw['type'] !== 'string') return null;

  switch (raw['type']) {
    case 'new_message': {
      const chatId = toNonEmptyString(raw['chat_id']);
      if (!chatId || !isMessage(raw['message'])) return null;
      const msgChatId = toNonEmptyString(raw['message'].chat_id);
      if (!msgChatId || msgChatId !== chatId) return null;
      const senderId = toUserId(raw['message'].sender_id);
      if (senderId === null) return null;

      return {
        type: 'new_message',
        chat_id: chatId,
        message: {
          ...raw['message'],
          chat_id: chatId,
          sender_id: senderId,
          reads: parseReceipts(raw['message'].reads ?? (raw['message'] as unknown as Dict)['read_receipts']),
          reactions: parseReactions(raw['message'].reactions),
        },
      };
    }

    case 'message_read': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const userId = toUserId(raw['user_id']);
      if (
        !chatId ||
        typeof raw['message_id'] !== 'string' ||
        userId === null ||
        typeof raw['read_at'] !== 'string'
      ) {
        return null;
      }
      return {
        type: 'message_read',
        chat_id: chatId,
        message_id: raw['message_id'],
        user_id: userId,
        read_at: raw['read_at'],
      };
    }

    case 'user_status': {
      const userId = toUserId(raw['user_id']);
      if (userId === null || (raw['status'] !== 'online' && raw['status'] !== 'offline')) return null;
      return { type: 'user_status', user_id: userId, status: raw['status'] };
    }

    case 'new_chat': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const createdBy = toUserId(raw['created_by']);
      if (
        !chatId ||
        typeof raw['chat_type'] !== 'string' ||
        (raw['title'] !== null && typeof raw['title'] !== 'string') ||
        createdBy === null
      ) {
        return null;
      }
      return {
        type: 'new_chat',
        chat_id: chatId,
        chat_type: raw['chat_type'],
        title: raw['title'],
        created_by: createdBy,
      };
    }

    case 'notification': {
      const notification = parseServerNotification(raw['notification']);
      if (!notification) return null;
      const eventChatId = toNonEmptyString(raw['chat_id']);
      const normalized =
        eventChatId && !notification.chat_id
          ? { ...notification, chat_id: eventChatId }
          : notification;
      return { type: 'notification', notification: normalized };
    }

    case 'member_added': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const userId = toUserId(raw['user_id']);
      const addedBy = toUserId(raw['added_by']);
      if (!chatId || userId === null || typeof raw['username'] !== 'string' || addedBy === null) {
        return null;
      }
      return {
        type: 'member_added',
        chat_id: chatId,
        user_id: userId,
        username: raw['username'],
        added_by: addedBy,
      };
    }

    case 'member_removed': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const userId = toUserId(raw['user_id']);
      const removedBy = toUserId(raw['removed_by']);
      if (!chatId || userId === null || removedBy === null) return null;
      return {
        type: 'member_removed',
        chat_id: chatId,
        user_id: userId,
        removed_by: removedBy,
      };
    }

    case 'added_to_chat': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const addedBy = toUserId(raw['added_by']);
      if (
        !chatId ||
        typeof raw['chat_type'] !== 'string' ||
        (raw['title'] !== null && typeof raw['title'] !== 'string') ||
        addedBy === null
      ) {
        return null;
      }
      return {
        type: 'added_to_chat',
        chat_id: chatId,
        chat_type: raw['chat_type'],
        title: raw['title'],
        added_by: addedBy,
      };
    }

    case 'removed_from_chat': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const removedBy = toUserId(raw['removed_by']);
      if (!chatId || removedBy === null) return null;
      return { type: 'removed_from_chat', chat_id: chatId, removed_by: removedBy };
    }

    case 'chat_deleted': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const deletedBy = toUserId(raw['deleted_by']);
      if (!chatId || deletedBy === null) return null;
      return { type: 'chat_deleted', chat_id: chatId, deleted_by: deletedBy };
    }

    case 'chat_updated': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const updatedBy = toUserId(raw['updated_by']);
      if (
        !chatId ||
        (raw['title'] !== null && typeof raw['title'] !== 'string') ||
        updatedBy === null
      ) {
        return null;
      }
      return { type: 'chat_updated', chat_id: chatId, title: raw['title'], updated_by: updatedBy };
    }

    case 'chat_cleared': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const clearedBy = toUserId(raw['cleared_by']);
      if (!chatId || clearedBy === null) return null;
      return { type: 'chat_cleared', chat_id: chatId, cleared_by: clearedBy };
    }

    case 'chat_description_updated': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const updatedBy = toUserId(raw['updated_by']);
      if (
        !chatId ||
        (raw['description'] !== null && typeof raw['description'] !== 'string') ||
        updatedBy === null
      ) {
        return null;
      }
      return {
        type: 'chat_description_updated',
        chat_id: chatId,
        description: raw['description'],
        updated_by: updatedBy,
      };
    }

    case 'message_edited': {
      const chatId = toNonEmptyString(raw['chat_id']);
      if (
        !chatId ||
        typeof raw['message_id'] !== 'string' ||
        typeof raw['content'] !== 'string' ||
        (raw['edited_at'] !== null && typeof raw['edited_at'] !== 'string')
      ) {
        return null;
      }
      return {
        type: 'message_edited',
        chat_id: chatId,
        message_id: raw['message_id'],
        content: raw['content'],
        edited_at: raw['edited_at'],
      };
    }

    case 'user_blocked':
      if (toUserId(raw['user_id']) === null || typeof raw['username'] !== 'string') return null;
      return {
        type: 'user_blocked',
        user_id: toUserId(raw['user_id'])!,
        username: raw['username'],
      };

    case 'user_unblocked':
      if (toUserId(raw['user_id']) === null || typeof raw['username'] !== 'string') return null;
      return {
        type: 'user_unblocked',
        user_id: toUserId(raw['user_id'])!,
        username: raw['username'],
      };

    case 'message_reactions_updated': {
      const chatId = toNonEmptyString(raw['chat_id']);
      if (!chatId || typeof raw['message_id'] !== 'string') return null;
      return {
        type: 'message_reactions_updated',
        chat_id: chatId,
        message_id: raw['message_id'],
        reactions: parseReactions(raw['reactions']),
      };
    }

    case 'message_deleted': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const deletedBy = toUserId(raw['deleted_by']);
      if (!chatId || typeof raw['message_id'] !== 'string' || deletedBy === null) return null;
      return {
        type: 'message_deleted',
        chat_id: chatId,
        message_id: raw['message_id'],
        deleted_by: deletedBy,
      };
    }

    case 'user_profile_updated': {
      const userId = toUserId(raw['user_id']);
      if (userId === null) return null;
      const event: Extract<NotificationEvent, { type: 'user_profile_updated' }> = {
        type: 'user_profile_updated',
        user_id: userId,
      };
      if ('name' in raw && (raw['name'] === null || typeof raw['name'] === 'string')) event.name = raw['name'];
      if ('username' in raw && (raw['username'] === null || typeof raw['username'] === 'string')) {
        event.username = raw['username'];
      }
      if ('bio' in raw && (raw['bio'] === null || typeof raw['bio'] === 'string')) event.bio = raw['bio'];
      if ('birthday' in raw && (raw['birthday'] === null || typeof raw['birthday'] === 'string')) {
        event.birthday = raw['birthday'];
      }
      const bioVisibility = toVisibility(raw['is_bio_hidden']);
      if (bioVisibility) event.is_bio_hidden = bioVisibility;
      const birthdayVisibility = toVisibility(raw['is_birthday_hidden']);
      if (birthdayVisibility) event.is_birthday_hidden = birthdayVisibility;
      const emailVisibility = toVisibility(raw['is_email_hidden']);
      if (emailVisibility) event.is_email_hidden = emailVisibility;
      const avatarVisibility = toVisibility(raw['is_avatar_hidden']);
      if (avatarVisibility) event.is_avatar_hidden = avatarVisibility;
      return event;
    }

    case 'user_avatar_updated': {
      const userId = toUserId(raw['user_id']);
      if (userId === null) return null;
      const media = raw['avatar_media_id'];
      const url = raw['avatar_url'];
      const event: Extract<NotificationEvent, { type: 'user_avatar_updated' }> = {
        type: 'user_avatar_updated',
        user_id: userId,
        avatar_media_id: typeof media === 'string' ? media : null,
        avatar_url: typeof url === 'string' ? url : null,
      };
      const avatarVisibility = toVisibility(raw['is_avatar_hidden']);
      if (avatarVisibility) event.is_avatar_hidden = avatarVisibility;
      return event;
    }

    case 'chat_avatar_updated': {
      const chatId = toNonEmptyString(raw['chat_id']);
      if (!chatId || typeof raw['avatar_url'] !== 'string') return null;
      return {
        type: 'chat_avatar_updated',
        chat_id: chatId,
        avatar_url: raw['avatar_url'],
        updated_by:
          typeof raw['updated_by'] === 'number' || typeof raw['updated_by'] === 'string'
            ? raw['updated_by']
            : '',
      };
    }

    case 'chat_avatar_deleted': {
      const chatId = toNonEmptyString(raw['chat_id']);
      if (!chatId) return null;
      return {
        type: 'chat_avatar_deleted',
        chat_id: chatId,
        updated_by:
          typeof raw['updated_by'] === 'number' || typeof raw['updated_by'] === 'string'
            ? raw['updated_by']
            : '',
      };
    }

    case 'error':
      return typeof raw['detail'] === 'string' ? { type: 'error', detail: raw['detail'] } : null;

    default:
      return null;
  }
}

export function parseChatSocketEvent(raw: unknown): ChatSocketEvent | null {
  if (!isDict(raw) || typeof raw['type'] !== 'string') return null;

  switch (raw['type']) {
    case 'typing': {
      const chatId = toNonEmptyString(raw['chat_id']);
      const userId = toUserId(raw['user_id']);
      if (!chatId || userId === null) return null;
      return { type: 'typing', chat_id: chatId, user_id: userId };
    }
    case 'member_role_changed': {
      const chatId = toNonEmptyString(raw['chat_id']);
      return chatId ? { type: 'member_role_changed', chat_id: chatId } : null;
    }
    case 'chat_description_updated': {
      const event = parseNotificationEvent(raw);
      return event && event.type === 'chat_description_updated' ? event : null;
    }
    case 'new_message':
    case 'message_read': {
      const event = parseNotificationEvent(raw);
      return event && (event.type === 'new_message' || event.type === 'message_read') ? event : null;
    }
    case 'message_reactions_updated':
    case 'chat_cleared':
    case 'notification': {
      const event = parseNotificationEvent(raw);
      return event &&
        (event.type === 'message_reactions_updated' ||
          event.type === 'chat_cleared' ||
          event.type === 'notification')
        ? event
        : null;
    }
    case 'user_profile_updated':
    case 'user_avatar_updated':
    case 'chat_avatar_updated':
    case 'chat_avatar_deleted': {
      const event = parseNotificationEvent(raw);
      return event &&
        (event.type === 'user_profile_updated' ||
          event.type === 'user_avatar_updated' ||
          event.type === 'chat_avatar_updated' ||
          event.type === 'chat_avatar_deleted')
        ? event
        : null;
    }
    case 'error':
      return typeof raw['detail'] === 'string' ? { type: 'error', detail: raw['detail'] } : null;
    default:
      return null;
  }
}