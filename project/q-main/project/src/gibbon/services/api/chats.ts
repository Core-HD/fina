
import type {
  ChatMemberWithRole,
  ChatRole,
  ChatSummary,
  MessageRead,
} from '../../types/api';

import { apiRequest } from './client';

import {
  parseChatDescription,
  parseChatList,
  parseChatMembers,
  parseTimeline,
  type TimelinePage,
} from './parsers';

export interface GroupChatInput {
  title: string;
  description: string;
  memberUsernames: string[];
  adminUsernames: string[];
}

export async function fetchChats(token: string): Promise<ChatSummary[]> {
  return parseChatList(
    await apiRequest('/api/v1/chats/', { token }),
  );
}

export async function createDirectChat(
  token: string,
  opponentUsername: string,
): Promise<string> {
  const payload = await apiRequest('/api/v1/chats/create-direct', {
    method: 'POST',
    token,
    body: { opponent_username: opponentUsername },
  });

  return chatIdFrom(payload);
}

/** Chat with yourself: the endpoint takes an empty body and returns the existing chat if it exists. */
export async function createSelfChat(token: string): Promise<string> {
  const payload = await apiRequest('/api/v1/chats/create-direct', {
    method: 'POST',
    token,
    body: {},
  });

  return chatIdFrom(payload);
}

export async function createGroupChat(
  token: string,
  input: GroupChatInput,
): Promise<string> {
  const payload = await apiRequest('/api/v1/chats/create-group', {
    method: 'POST',
    token,
    body: {
      title: input.title,
      description: input.description,
      member_emails: [],
      admin_emails: [],
      member_usernames: input.memberUsernames,
      admin_usernames: input.adminUsernames,
    },
  });

  return chatIdFrom(payload);
}

function chatIdFrom(payload: unknown): string {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('id' in payload)
  ) {
    throw new Error('Unexpected chat response');
  }

  const id = (payload as { id: unknown }).id;

  if (typeof id !== 'string') {
    throw new Error('Unexpected chat response');
  }

  return id;
}

/** Unified chat feed: messages and system events, cursor-paginated. */
export async function fetchChatTimeline(
  token: string,
  chatId: string,
  limit = 30,
  before: string | null = null,
): Promise<TimelinePage> {
  const params = new URLSearchParams({
    limit: String(limit),
  });

  if (before !== null) {
    params.set('before', before);
  }

  const safeChatId = encodeURIComponent(chatId);

  const payload = await apiRequest(
    `/api/v1/messages/${safeChatId}/timeline?${params.toString()}`,
    { token },
  );

  return parseTimeline(payload);
}

export async function sendMessageWithAttachments(
  token: string,
  chatId: string,
  content: string,
  attachmentIds: string[],
  replyToId: string | null,
): Promise<MessageRead> {
  const { sendUploadedMessage } = await import('./media');

  return sendUploadedMessage(
    token,
    chatId,
    content,
    attachmentIds,
    replyToId,
  );
}

export async function fetchChatMembers(
  token: string,
  chatId: string,
): Promise<ChatMemberWithRole[]> {
  return parseChatMembers(
    await apiRequest(
      `/api/v1/chats/${encodeURIComponent(chatId)}/members`,
      { token },
    ),
  );
}

export async function fetchChatDescription(
  token: string,
  chatId: string,
): Promise<string | null> {
  return parseChatDescription(
    await apiRequest(
      `/api/v1/chats/${encodeURIComponent(chatId)}/description`,
      { token },
    ),
  );
}

export async function renameGroupChat(
  token: string,
  chatId: string,
  title: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/rename-group`,
    {
      method: 'PATCH',
      token,
      body: { title },
    },
  );
}

export async function deleteGroupChat(
  token: string,
  chatId: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/del-group`,
    { method: 'DELETE', token },
  );
}

export async function leaveGroupChat(
  token: string,
  chatId: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/leave`,
    { method: 'DELETE', token },
  );
}

export async function clearDirectChat(
  token: string,
  chatId: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/direct-clear`,
    { method: 'DELETE', token },
  );
}

export async function addChatMember(
  token: string,
  chatId: string,
  username: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/add-members`,
    {
      method: 'POST',
      token,
      body: { username },
    },
  );
}

export async function removeChatMember(
  token: string,
  chatId: string,
  username: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/remove-member`,
    {
      method: 'DELETE',
      token,
      body: { username },
    },
  );
}

export async function updateMemberRole(
  token: string,
  chatId: string,
  username: string,
  role: ChatRole,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/members/role`,
    {
      method: 'PATCH',
      token,
      body: { username, role },
    },
  );
}

export async function updateChatDescription(
  token: string,
  chatId: string,
  description: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/chats/${encodeURIComponent(chatId)}/description-update`,
    {
      method: 'PATCH',
      token,
      body: { description },
    },
  );
}

export async function setGroupAvatar(
  token: string,
  chatId: string,
  mediaId: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/media/${encodeURIComponent(chatId)}/set-group-avatar?media_id=${encodeURIComponent(mediaId)}`,
    {
      method: 'PUT',
      token,
    },
  );
}

export async function deleteGroupAvatar(
  token: string,
  chatId: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/media/${encodeURIComponent(chatId)}/del-group-avatar`,
    { method: 'DELETE', token },
  );
}

export async function deleteMessage(
  token: string,
  messageId: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/messages/${encodeURIComponent(messageId)}/delete-message/`,
    { method: 'DELETE', token },
  );
}

export async function editMessage(
  token: string,
  messageId: string,
  content: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/messages/${encodeURIComponent(messageId)}/edit-message/`,
    {
      method: 'PATCH',
      token,
      body: { content },
    },
  );
}

export async function setMessageReaction(
  token: string,
  chatId: string,
  messageId: string,
  emoji: string,
): Promise<void> {
  await apiRequest(
    `/api/v1/messages/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}/reaction`,
    {
      method: 'PUT',
      token,
      body: { emoji },
    },
  );
}

export async function forwardMessage(
  token: string,
  messageId: string,
  targetChatIds: string[],
): Promise<void> {
  await apiRequest(
    `/api/v1/messages/${encodeURIComponent(messageId)}/forward`,
    {
      method: 'POST',
      token,
      body: { target_chat_ids: targetChatIds },
    },
  );
}
