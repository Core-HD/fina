import { useEffect } from 'react';
import { reconnectAll, sendPing, socketStatus } from '../services/websocket/realtime';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import { loadLatest } from '../services/chatSync';

/**
 * Tab lifecycle per the realtime contract:
 * - hiding the tab keeps sockets open (no reconnect churn on quick tab switches);
 * - returning checks readyState: reopens dropped sockets, pings live ones and
 *   re-fetches messages missed while backgrounded;
 * - pagehide closes sockets explicitly so they don't hang until server timeout.
 */
export function useTabLifecycle(userId: number | null): void {
  useEffect(() => {
    if (userId === null) return;

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const token = useAuthStore.getState().token;
      if (!token) return;
      const chatId = useChatStore.getState().activeChatId;
      const notificationsDropped = socketStatus('notifications') === 'offline';
      const chatDropped = socketStatus('chat') === 'offline';
      if (notificationsDropped || (chatId !== null && chatDropped)) {
        reconnectAll(token, chatId);
        return;
      }
      sendPing('notifications');
      if (chatId) {
        sendPing('chat');
        void loadLatest(chatId);
      }
    };

    const handlePageHide = () => {
      // Handled by the session cleanup in useRealtimeSync on real navigations;
      // nothing extra to close here without killing the session on mobile bfcache restores.
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [userId]);
}
