import { beforeEach, describe, expect, it } from 'vitest';
import { lastActivityOf, unreadCountOf, useChatStore } from '../gibbon/store/chatStore';
import { parseChatSocketEvent, parseNotificationEvent } from '../gibbon/services/websocket/events';
import type { MessageRead, TimelineItem } from '../gibbon/types/api';
const chatId = 'c310837d-27f5-46cf-b36d-5eaf25be9e1d';
const clearedAt = '2026-11-07T17:10:07.437924+00:00';
const notification = { type: 'notification', notification: { id: 'b2949d02-03d7-422a-9cb3-a3a5601b5e05', user_id: 23, actor_id: 23, chat_id: chatId, type: 'chat_cleared_by_me', title: 'Вы очистили чат', content: 'История переписки успешно очищена', is_read: false, created_at: clearedAt } };
const clear = { type: 'chat_cleared', chat_id: chatId, cleared_by: 23 };
function message(id = 'old', created_at = '2026-11-07T16:00:00Z'): MessageRead {
  return { id, chat_id: chatId, sender_id: 24, content: 'Сообщение', created_at, reads: [], reactions: [], edited_at: null, forwarded_from_user_id: null, forwarded_from_message_id: null, forwarded_from_name: null, reply_to_id: null, reply_to: null };
}
function noticeItem(): TimelineItem {
  const n = notification.notification;
  return { kind: 'notification', data: { ...n, is_read: true } };
}
beforeEach(() => useChatStore.getState().resetSession());
describe('Chat rules', () => {
  for (const parse of [parseNotificationEvent, parseChatSocketEvent]) {
    it(`parses the two supplied clear events using ${parse.name}`, () => { expect(parse(clear)).toEqual(clear); expect(parse(notification)).toEqual(notification); });
  }
  for (const noticeFirst of [true, false]) {
    it(`clears timeline and pending, retaining clear notification (${noticeFirst ? 'notice first' : 'clear first'})`, () => {
      const store = useChatStore.getState(); store.receiveMessage(chatId, message(), 23); store.addPending(chatId, 'pending', null); store.addNotification(chatId, 'old notice');
      if (noticeFirst) store.addNotificationData(chatId, notification.notification, 23); store.applyChatCleared(chatId); if (!noticeFirst) store.addNotificationData(chatId, notification.notification, 23);
      const state = useChatStore.getState(); expect(state.timelineByChat[chatId]?.map(item => item.kind === 'notification' ? item.data.id : null)).toEqual([notification.notification.id]); expect(state.pendingByChat[chatId]).toEqual([]);
    });
  }
  it('does not resurrect pre-clear messages from a history page', () => {
    const store = useChatStore.getState(); store.addNotificationData(chatId, notification.notification, 23); store.applyChatCleared(chatId);
    store.mergeTimelinePage(chatId, [{ kind: 'message', data: message() }], true, 'cursor');
    const timeline = useChatStore.getState().timelineByChat[chatId] ?? [];
    expect(timeline.some((item) => item.kind === 'message')).toBe(false); expect(timeline).toHaveLength(1);
    store.receiveMessage(chatId, message('new', '2026-11-07T18:00:00Z'), 23);
    expect((useChatStore.getState().timelineByChat[chatId] ?? []).filter((item) => item.kind === 'message').map((item) => item.kind === 'message' ? item.data.id : null)).toEqual(['new']);
  });
  it('removes message and notification unread indicators immediately', () => {
    const store = useChatStore.getState(); store.receiveMessage(chatId, message(), 23); store.addNotificationData(chatId, notification.notification, 23);
    const timeline = useChatStore.getState().timelineByChat[chatId] ?? [];
    expect(unreadCountOf(timeline, 23)).toBe(1);
    store.recordReads(chatId, ['old'], 23, clearedAt); store.markNotificationRead(chatId, [notification.notification.id]);
    const next = useChatStore.getState().timelineByChat[chatId] ?? [];
    expect(unreadCountOf(next, 23)).toBe(0);
    expect(next.find((item) => item.kind === 'notification')?.data.is_read).toBe(true);
  });
  it('selects the last message, notification or reaction by time', () => {
    const m = message();
    const onlyMessage: TimelineItem[] = [{ kind: 'message', data: m }];
    expect(lastActivityOf(onlyMessage)?.kind).toBe('message');
    const withNotice: TimelineItem[] = [onlyMessage[0], noticeItem()];
    expect(lastActivityOf(withNotice)?.kind).toBe('notice');
    m.reactions = [{ user_id: 23, emoji: '👍', created_at: '2026-11-07T18:00:00Z' }];
    expect(lastActivityOf(withNotice)?.kind).toBe('reaction');
  });
});
