import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { groupReactions } from '../../utils/reactions';
import { MessageBubble, type BubbleStatus } from './MessageBubble';
import { SystemEventRow } from './SystemEventRow';
import { dayKey, dayLabel } from '../../utils/format';
import type { MessageRead, TimelineItem } from '../../types/api';
import type { PendingMessage } from '../../store/chatStore';

interface MessageListProps {
  chatId: string;
  timeline: TimelineItem[];
  pending: PendingMessage[];
  myId: number;
  loading: boolean;
  loadingOlder: boolean;
  failed: boolean;
  hasOlder: boolean;
  memberNames: Record<number, string>;
  onLoadOlder: () => void;
  onRetry: (localId: string) => void;
  onMessageAction: (message: MessageRead) => void;
  onSenderClick: (senderId: number) => void;
  onReactionsClick: (message: MessageRead) => void;
}

const NEAR_BOTTOM_PX = 140;
const LOAD_OLDER_MESSAGES = 10;

interface Row {
  key: string;
  kind: 'divider' | 'sent' | 'pending' | 'event';
  label?: string;
  item?: TimelineItem;
  pending?: PendingMessage;
  showSender: boolean;
}

interface Dated {
  time: string;
  row: Omit<Row, 'key' | 'showSender'>;
}

function buildRows(
  timeline: TimelineItem[],
  pending: PendingMessage[],
): Row[] {
  const combined: Dated[] = [
    ...timeline.map((item) => ({
      time: item.data.created_at,
      row: {
        kind: item.kind === 'message' ? ('sent' as const) : ('event' as const),
        item,
      },
    })),
    ...pending.map((pendingItem) => ({
      time: pendingItem.createdAt,
      row: {
        kind: 'pending' as const,
        pending: pendingItem,
      },
    })),
  ];

  combined.sort((a, b) => {
    const timeA = Date.parse(a.time);
    const timeB = Date.parse(b.time);

    return (
      (Number.isFinite(timeA) ? timeA : 0) -
      (Number.isFinite(timeB) ? timeB : 0)
    );
  });

  const rows: Row[] = [];
  let lastDay: string | null = null;
  let lastSender: number | null = null;

  combined.forEach(({ time, row }) => {
    const day = dayKey(time);

    if (day !== lastDay) {
      rows.push({
        key: `day-${day}`,
        kind: 'divider',
        label: dayLabel(time),
        showSender: false,
      });

      lastDay = day;
      lastSender = null;
    }

    const sender =
      row.kind === 'sent' && row.item?.kind === 'message'
        ? row.item.data.sender_id
        : null;

    const id = row.item
      ? `${row.item.kind}:${row.item.data.id}`
      : row.pending?.localId;

    rows.push({
      ...row,
      key: id ?? `${row.kind}-${time}`,
      showSender: sender !== lastSender,
    });

    lastSender = sender;
  });

  return rows;
}

function setScrollTopInstant(element: HTMLElement, value: number) {
  const prevBehavior = element.style.scrollBehavior;
  element.style.scrollBehavior = 'auto';
  element.scrollTop = value;
  element.style.scrollBehavior = prevBehavior;
}

export function MessageList({
  chatId,
  timeline,
  pending,
  myId,
  loading,
  loadingOlder,
  failed,
  hasOlder,
  memberNames,
  onLoadOlder,
  onRetry,
  onMessageAction,
  onSenderClick,
  onReactionsClick,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const previousChat = useRef<string | null>(null);
  const previousTimelineLength = useRef(0);

  const initialScrollPending = useRef(true);
  const shouldStickToBottom = useRef(true);

  // Состояние запроса старой истории.
  const requestInFlight = useRef(false);
  const requestSawLoading = useRef(false);
  const requestTimelineLen = useRef(0);
  const requestFirstId = useRef<string | null>(null);

  // Снапшот скролла для бесшовного prepend.
  const prependSnapshot = useRef<{
    anchorId: string | null;
    anchorTopOffset: number | null;
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);

  const propsRef = useRef({
    loading,
    loadingOlder,
    failed,
    hasOlder,
    onLoadOlder,
  });

  propsRef.current = {
    loading,
    loadingOlder,
    failed,
    hasOlder,
    onLoadOlder,
  };

  const [flashKey, setFlashKey] = useState<string | null>(null);

  const rows = buildRows(timeline, pending);

  const firstId = timeline[0]
    ? `${timeline[0].kind}:${timeline[0].data.id}`
    : null;

  const findMessageElement = useCallback((id: string) => {
    const element = scrollRef.current;
    if (!element) return null;

    return (
      Array.from(
        element.querySelectorAll<HTMLElement>('[data-message-id]'),
      ).find((message) => message.dataset.messageId === id) ?? null
    );
  }, []);

  const getFirstVisibleMessageIndex = useCallback((): number => {
    const element = scrollRef.current;
    if (!element) return -1;

    const containerTop = element.getBoundingClientRect().top;
    const messages = Array.from(
      element.querySelectorAll<HTMLElement>('[data-message-id]'),
    );

    return messages.findIndex(
      (message) => message.getBoundingClientRect().bottom > containerTop + 1,
    );
  }, []);

  const capturePrependSnapshot = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;

    const containerTop = element.getBoundingClientRect().top;
    const messages = Array.from(
      element.querySelectorAll<HTMLElement>('[data-message-id]'),
    );

    const visible = messages.find(
      (message) => message.getBoundingClientRect().bottom > containerTop + 1,
    );

    prependSnapshot.current = {
      anchorId: visible?.dataset.messageId ?? null,
      anchorTopOffset: visible
        ? visible.getBoundingClientRect().top - containerTop
        : null,
      scrollHeight: element.scrollHeight,
      scrollTop: element.scrollTop,
    };
  }, []);

  const restorePrependPosition = useCallback((): boolean => {
    const element = scrollRef.current;
    const snap = prependSnapshot.current;
    if (!element || !snap) return false;

    let restored = false;

    if (snap.anchorId && snap.anchorTopOffset !== null) {
      const anchor = findMessageElement(snap.anchorId);
      if (anchor) {
        const containerTop = element.getBoundingClientRect().top;
        const currentOffset = anchor.getBoundingClientRect().top - containerTop;
        const delta = currentOffset - snap.anchorTopOffset;

        if (Math.abs(delta) > 0.5) {
          setScrollTopInstant(element, element.scrollTop + delta);
        }
        restored = true;
      }
    }

    if (!restored) {
      const heightDelta = element.scrollHeight - snap.scrollHeight;
      if (heightDelta > 0) {
        setScrollTopInstant(element, snap.scrollTop + heightDelta);
        restored = true;
      }
    }

    prependSnapshot.current = null;
    return restored;
  }, [findMessageElement]);

  const requestOlder = useCallback(() => {
    const current = propsRef.current;

    if (
      requestInFlight.current ||
      current.loading ||
      current.loadingOlder ||
      current.failed ||
      !current.hasOlder
    ) {
      return;
    }

    const visibleIndex = getFirstVisibleMessageIndex();
    if (visibleIndex < 0 || visibleIndex >= LOAD_OLDER_MESSAGES) {
      return;
    }

    capturePrependSnapshot();
    shouldStickToBottom.current = false;

    requestInFlight.current = true;
    requestSawLoading.current = false;
    requestTimelineLen.current = timeline.length;
    requestFirstId.current = firstId;

    current.onLoadOlder();
  }, [capturePrependSnapshot, firstId, getFirstVisibleMessageIndex, timeline.length]);

  const jumpToMessage = (messageId: string) => {
    const target = findMessageElement(messageId);
    if (!target) return;

    target.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });

    setFlashKey(`message:${messageId}`);

    window.setTimeout(() => {
      setFlashKey((current) =>
        current === `message:${messageId}` ? null : current,
      );
    }, 1600);
  };

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    if (previousChat.current !== chatId) {
      previousChat.current = chatId;
      previousTimelineLength.current = 0;

      initialScrollPending.current = true;
      shouldStickToBottom.current = true;

      requestInFlight.current = false;
      requestSawLoading.current = false;
      requestTimelineLen.current = 0;
      requestFirstId.current = null;
      prependSnapshot.current = null;

      setScrollTopInstant(element, 0);
    }

    if (initialScrollPending.current) {
      if (loading || loadingOlder) return;

      if (failed) {
        initialScrollPending.current = false;
        return;
      }

      if (timeline.length === 0 && pending.length === 0) {
        if (hasOlder) return;
        initialScrollPending.current = false;
        return;
      }

      setScrollTopInstant(element, element.scrollHeight);
      previousTimelineLength.current = timeline.length;
      shouldStickToBottom.current = true;
      initialScrollPending.current = false;
      return;
    }

    if (requestInFlight.current) {
      if (loadingOlder) {
        requestSawLoading.current = true;
        return;
      }

      const grew =
        timeline.length > requestTimelineLen.current ||
        (requestFirstId.current !== null && firstId !== requestFirstId.current);

      if (grew) {
        restorePrependPosition();
      }

      if (
        grew ||
        requestSawLoading.current ||
        failed ||
        !hasOlder
      ) {
        requestInFlight.current = false;
        requestSawLoading.current = false;
        requestTimelineLen.current = 0;
        requestFirstId.current = null;
        if (!grew) {
          prependSnapshot.current = null;
        }
      }
    }

    const addedAtBottom = timeline.length > previousTimelineLength.current;
    previousTimelineLength.current = timeline.length;

    if (
      !requestInFlight.current &&
      prependSnapshot.current === null &&
      shouldStickToBottom.current &&
      (addedAtBottom || pending.length > 0)
    ) {
      setScrollTopInstant(element, element.scrollHeight);
    }
  }, [
    chatId,
    firstId,
    rows.length,
    loading,
    loadingOlder,
    failed,
    hasOlder,
    timeline.length,
    pending.length,
    restorePrependPosition,
  ]);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;

    const distance =
      element.scrollHeight - element.scrollTop - element.clientHeight;
    shouldStickToBottom.current = distance < NEAR_BOTTOM_PX;

    const current = propsRef.current;
    if (
      current.loading ||
      current.loadingOlder ||
      current.failed ||
      !current.hasOlder ||
      requestInFlight.current
    ) {
      return;
    }

    const visibleIndex = getFirstVisibleMessageIndex();
    if (visibleIndex >= 0 && visibleIndex < LOAD_OLDER_MESSAGES) {
      requestOlder();
    }
  };

  const statusFor = (message: MessageRead): BubbleStatus => {
    if (message.sender_id !== myId) return 'incoming';

    const readers = message.reads.filter(
      (receipt) => receipt.user_id !== myId,
    );

    return readers.length > 0 ? 'read' : 'sent';
  };

  return (
    <div
      className="message-list"
      ref={scrollRef}
      onScroll={handleScroll}
    >
      {loading && !loadingOlder && (
        <p className="muted list-note">Загружаем историю...</p>
      )}

      {failed && timeline.length === 0 && (
        <p className="error-text list-note">
          Не удалось загрузить историю. Выберите чат снова.
        </p>
      )}

      {loadingOlder && (
        <p className="muted list-note list-note--small">
          Подгружаем старые сообщения...
        </p>
      )}

      {hasOlder && !loading && !loadingOlder && (
        <p className="muted list-note list-note--small">
          Прокрутите вверх, чтобы загрузить историю
        </p>
      )}

      {!loading &&
        !failed &&
        !hasOlder &&
        timeline.length === 0 &&
        pending.length === 0 && (
          <p className="muted list-note">
            Сообщений пока нет. Начните разговор первым.
          </p>
        )}

      {rows.map((row) => {
        if (row.kind === 'divider') {
          return (
            <div key={row.key} className="day-divider">
              <span>{row.label}</span>
            </div>
          );
        }

        if (row.kind === 'event' && row.item?.kind === 'notification') {
          return (
            <SystemEventRow
              key={row.key}
              data={row.item.data}
              flash={flashKey === row.key}
            />
          );
        }

        if (row.kind === 'pending' && row.pending) {
          const item = row.pending;

          return (
            <MessageBubble
              key={row.key}
              content={item.content}
              createdAt={item.createdAt}
              own
              status={item.status === 'failed' ? 'failed' : 'sending'}
              failure={item.failure}
              onRetry={() => onRetry(item.localId)}
              showSender={false}
              senderName=""
            />
          );
        }

        if (row.kind === 'sent' && row.item?.kind === 'message') {
          const message = row.item.data;
          const own = message.sender_id === myId;

          return (
            <div
              key={row.key}
              data-message-id={message.id}
              className={
                flashKey === `message:${message.id}`
                  ? 'message-row--flash'
                  : undefined
              }
            >
              <MessageBubble
                content={message.content}
                createdAt={message.created_at}
                editedAt={message.edited_at}
                forwardedFrom={message.forwarded_from_name}
                replyTo={
                  message.reply_to
                    ? {
                        id: message.reply_to.id,
                        senderName:
                          memberNames[message.reply_to.sender_id] ?? 'Участник',
                        content: message.reply_to.content,
                      }
                    : null
                }
                own={own}
                status={statusFor(message)}
                failure={null}
                attachments={message.attachments ?? []}
                showSender={row.showSender && !own}
                senderName={memberNames[message.sender_id] ?? 'Участник'}
                onSenderClick={() => onSenderClick(message.sender_id)}
                reactions={groupReactions(message.reactions, myId)}
                onReactionsClick={() => onReactionsClick(message)}
                onReplyClick={jumpToMessage}
                onClick={() => onMessageAction(message)}
              />
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}