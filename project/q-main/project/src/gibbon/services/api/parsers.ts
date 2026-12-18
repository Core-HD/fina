import type {
  ChatMemberWithRole,
  ChatRole,
  ChatSummary,
  MessageReceipt,
  MessageRead,
  NotificationRead,
  ReplyPreview,
  ServerNotification,
  TimelineItem,
  UserRead,
} from '../../types/api';

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || isString(value);
}

export function parseUser(value: unknown): UserRead {
  if (
    !isDict(value) ||
    !isNumber(value['id']) ||
    !isString(value['email']) ||
    !isString(value['username']) ||
    !isString(value['name'])
  ) {
    throw new Error('Unexpected user response');
  }
  return {
    id: value['id'],
    email: value['email'],
    username: value['username'],
    name: value['name'],
    avatar_media_id: isString(value['avatar_media_id']) ? value['avatar_media_id'] : null,
    is_active: value['is_active'] !== false,
    is_superuser: value['is_superuser'] === true,
    is_verified: value['is_verified'] === true,
  };
}

function isMember(value: unknown): value is ChatSummary['members'][number] {
  return isDict(value) && isNumber(value['id']) && isString(value['username']) && isString(value['name']);
}

function parseChat(value: unknown): ChatSummary {
  if (
    !isDict(value) ||
    !isString(value['id']) ||
    (value['type'] !== 'group' && value['type'] !== 'direct') ||
    !isNullableString(value['title']) ||
    !isString(value['created_at']) ||
    !Array.isArray(value['members']) ||
    !value['members'].every(isMember)
  ) {
    throw new Error('Unexpected chat');
  }
  const opponent = isDict(value['opponent']) && isMember(value['opponent']) && isString(value['opponent']['display_name'])
    ? { ...value['opponent'], display_name: value['opponent']['display_name'] }
    : null;
  return {
    id: value['id'],
    type: value['type'],
    title: value['title'],
    created_at: value['created_at'],
    members: value['members'],
    opponent: opponent ? { ...opponent, avatar_media_id: isString((value['opponent'] as Dict)['avatar_media_id']) ? (value['opponent'] as Dict)['avatar_media_id'] as string : null } : null,
    avatar_url: isString(value['avatar_url']) ? value['avatar_url'] : null,
    avatar_media_id: isString(value['avatar_media_id']) ? value['avatar_media_id'] : null,
  };
}

export function parseChatList(value: unknown): ChatSummary[] {
  if (!isDict(value) || !Array.isArray(value['chats'])) {
    throw new Error('Unexpected chats response');
  }
  return value['chats'].map(parseChat);
}

export function parseReceipts(value: unknown): MessageReceipt[] {
  if (!Array.isArray(value)) return [];
  return value['flatMap']((item) =>
    isDict(item) && isNumber(item['user_id']) && isString(item['read_at'])
      ? [{ user_id: item['user_id'], read_at: item['read_at'] }]
      : [],
  );
}

export function parseReactions(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value['flatMap']((item) =>
    isDict(item) && isNumber(item['user_id']) && isString(item['emoji']) && isString(item['created_at'])
      ? [{ user_id: item['user_id'], emoji: item['emoji'], created_at: item['created_at'] }]
      : [],
  );
}

export function parseMessage(value: unknown): MessageRead {
  if (
    !isDict(value) ||
    !isString(value['id']) ||
    !isString(value['chat_id']) ||
    !isNumber(value['sender_id']) ||
    !isString(value['content']) ||
    !isString(value['created_at'])
  ) {
    throw new Error('Unexpected message');
  }
  return {
    id: value['id'],
    chat_id: value['chat_id'],
    sender_id: value['sender_id'],
    content: value['content'],
    created_at: value['created_at'],
    edited_at: isString(value['edited_at']) ? value['edited_at'] : null,
    forwarded_from_user_id: isNumber(value['forwarded_from_user_id']) ? value['forwarded_from_user_id'] : null,
    forwarded_from_message_id: isString(value['forwarded_from_message_id']) ? value['forwarded_from_message_id'] : null,
    forwarded_from_name: isString(value['forwarded_from_name']) ? value['forwarded_from_name'] : null,
    reply_to_id: isString(value['reply_to_id']) ? value['reply_to_id'] : null,
    reply_to: parseReplyPreview(value['reply_to']),
    reads: parseReceipts(value['reads'] ?? value['read_receipts']),
    reactions: parseReactions(value['reactions']),
    attachments: Array.isArray(value['attachments']) ? value['attachments'].flatMap((item) => {
      if (!isDict(item) || !isString(item['id']) || !isString(item['original_filename']) || !isString(item['content_type']) || !isNumber(item['size_bytes'])) return [];
      return [{ id: item['id'], original_filename: item['original_filename'], content_type: item['content_type'], size_bytes: item['size_bytes'], purpose: isString(item['purpose']) ? item['purpose'] : 'attachment', checksum_sha256: isString(item['checksum_sha256']) ? item['checksum_sha256'] : null, metadata: isDict(item['metadata']) ? item['metadata'] : {}, download_url: isString(item['download_url']) ? item['download_url'] : null }];
    }) : [],
  };
}

function parseReplyPreview(value: unknown): ReplyPreview | null {
  if (
    !isDict(value) ||
    !isString(value['id']) ||
    !isNumber(value['sender_id']) ||
    !isString(value['content']) ||
    !isString(value['created_at'])
  ) {
    return null;
  }
  return { id: value['id'], sender_id: value['sender_id'], content: value['content'], created_at: value['created_at'] };
}

export interface MessagePage {
  items: MessageRead[];
  nextCursor: string | null;
  hasMore: boolean;
}

export function parseMessageList(value: unknown): MessagePage {
  // На случай, если где-то еще придет старый формат массива
  if (Array.isArray(value)) {
    return {
      items: value.map(parseMessage),
      nextCursor: null,
      hasMore: false,
    };
  }

  if (!isDict(value) || !Array.isArray(value['items'])) {
    throw new Error('Unexpected messages response');
  }

  return {
    items: value['items'].map(parseMessage),
    nextCursor: isString(value['next_cursor']) ? value['next_cursor'] : null,
    hasMore: value['has_more'] === true,
  };
}

export function parseServerNotification(value: unknown): ServerNotification | null {
  if (
    !isDict(value) ||
    !isString(value['id']) ||
    !isNullableString(value['chat_id']) ||
    !isString(value['type']) ||
    !isNullableString(value['title']) ||
    !isString(value['content']) ||
    typeof value['is_read'] !== 'boolean' ||
    !isString(value['created_at'])
  ) {
    return null;
  }
  return {
    id: value['id'],
    user_id: typeof value['user_id'] === 'number' && Number.isFinite(value['user_id']) ? value['user_id'] : null,
    actor_id: typeof value['actor_id'] === 'number' && Number.isFinite(value['actor_id']) ? value['actor_id'] : null,
    chat_id: value['chat_id'],
    type: value['type'],
    title: value['title'],
    content: value['content'],
    is_read: value['is_read'],
    created_at: value['created_at'],
  };
}

export function parseNotificationRead(value: unknown): NotificationRead | null {
  if (
    !isDict(value) ||
    !isString(value['id']) ||
    !isNullableString(value['chat_id']) ||
    !isString(value['type']) ||
    !isNullableString(value['title']) ||
    !isString(value['content']) ||
    !isString(value['created_at'])
  ) {
    return null;
  }
  return {
    id: value['id'],
    user_id: isNumber(value['user_id']) ? value['user_id'] : null,
    actor_id: isNumber(value['actor_id']) ? value['actor_id'] : null,
    chat_id: value['chat_id'],
    type: value['type'],
    title: value['title'],
    content: value['content'],
    is_read: value['is_read'] === true,
    created_at: value['created_at'],
  };
}

export interface TimelinePage {
  items: TimelineItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

/** Parses one timeline entry: `{ kind: "message" | "notification", data: {...} }`. */

/** Parses one timeline entry: `{ kind: "message" | "notification", data: {...} }`. */
function parseTimelineItem(value: unknown): TimelineItem {
  if (!isDict(value)) {
    throw new Error('Invalid timeline item');
  }

  if (value['kind'] === 'message') {
    return {
      kind: 'message',
      data: parseMessage(value['data']),
    };
  }

  if (value['kind'] === 'notification') {
    const data = parseNotificationRead(value['data']);

    if (!data) {
      throw new Error('Invalid timeline notification');
    }

    return {
      kind: 'notification',
      data,
    };
  }

  throw new Error('Unknown timeline item kind');
}

export function parseTimeline(value: unknown): TimelinePage {
  if (!isDict(value) || !Array.isArray(value['items'])) {
    throw new Error('Unexpected timeline response');
  }

  return {
    items: value['items'].map(parseTimelineItem),
    nextCursor: isString(value['next_cursor'])
      ? value['next_cursor']
      : null,
    hasMore: value['has_more'] === true,
  };
}
const CHAT_ROLES: readonly ChatRole[] = ['OWNER', 'ADMIN', 'USER'];

export function parseChatDescription(value: unknown): string | null {
  if (typeof value === 'string') return value;

  if (
    isDict(value) &&
    (value['description'] === null || isString(value['description']))
  ) {
    return value['description'];
  }

  throw new Error('Unexpected description response');
}

export function parseChatMembers(value: unknown): ChatMemberWithRole[] {
  if (!Array.isArray(value)) {
    throw new Error('Unexpected members response');
  }

  return value.map((item) => {
    if (
      !isDict(item) ||
      !isNumber(item['user_id']) ||
      !isString(item['username']) ||
      !isString(item['name'])
    ) {
      throw new Error('Unexpected member');
    }

    const role = CHAT_ROLES.find((candidate) => candidate === item['role']) ?? 'USER';

    return {
      id: item['user_id'],
      username: item['username'],
      name: item['name'],
      avatar_media_id: isString(item['avatar_media_id'])
        ? item['avatar_media_id']
        : null,
      role,
    };
  });
}

export function parseServerNotifications(value: unknown): ServerNotification[] {
  if (!Array.isArray(value)) {
    throw new Error('Unexpected notifications response');
  }

  return value
    .map(parseServerNotification)
    .filter((item): item is ServerNotification => item !== null);
}