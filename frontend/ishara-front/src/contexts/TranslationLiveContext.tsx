import {
  createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode,
} from 'react';
import { Client } from '@stomp/stompjs';
import type { TranslationResponse } from '../types/translation.types';

// Resolve the STOMP endpoint the same way the meeting client does (services/stomp.service.ts):
// prefer VITE_WS_URL, otherwise derive from the current origin and hit /ws — which is registered
// on the backend AND proxied by nginx / the Vite dev server. (The previous translation hook used
// /ws-raw, which nginx does not proxy, so it only worked in local dev.)
const WS_URL = (() => {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL as string;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
})();

export interface TranslationNotification {
  id: number;
  translation: TranslationResponse;
  timestamp: number;
}

interface TranslationLiveValue {
  /** Latest pushed status per translation id. */
  statusById: Record<number, TranslationResponse>;
  /** Toast feed for terminal (completed/failed) translations. */
  notifications: TranslationNotification[];
  dismiss: (id: number) => void;
  /** Increments on every (re)connect — consumers use it to trigger a reconciliation fetch. */
  connectionEpoch: number;
}

const TranslationLiveContext = createContext<TranslationLiveValue | null>(null);

/**
 * Owns a single WebSocket/STOMP connection to the user's private translation-status queue and
 * exposes the latest status per translation id. This is the **primary** status channel; the upload
 * page reads from here and falls back to a one-shot reconciliation fetch only on connect/reconnect.
 */
export function TranslationLiveProvider({ token, children }: { token: string | null; children: ReactNode }) {
  const [statusById, setStatusById] = useState<Record<number, TranslationResponse>>({});
  const [notifications, setNotifications] = useState<TranslationNotification[]>([]);
  const [connectionEpoch, setConnectionEpoch] = useState(0);
  const clientRef = useRef<Client | null>(null);

  const dismiss = useCallback((id: number) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  useEffect(() => {
    if (!token) return;

    const client = new Client({
      brokerURL: WS_URL,
      connectHeaders: { Authorization: `Bearer ${token}` },
      debug: () => {},
      reconnectDelay: 5000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,

      onConnect: () => {
        setConnectionEpoch(e => e + 1);
        client.subscribe('/user/queue/translation/status', (message) => {
          try {
            const translation: TranslationResponse = JSON.parse(message.body);
            setStatusById(prev => ({ ...prev, [translation.translationId]: translation }));

            if (translation.status === 'COMPLETED' || translation.status === 'FAILED') {
              const notification: TranslationNotification = {
                id: Date.now(),
                translation,
                timestamp: Date.now(),
              };
              setNotifications(prev => [notification, ...prev]);
              setTimeout(() => {
                setNotifications(prev => prev.filter(n => n.id !== notification.id));
              }, 8000);
            }
          } catch (err) {
            console.error('[Translation WS] Failed to parse message:', err);
          }
        });
      },

      onStompError: (frame) => console.error('[Translation WS] STOMP error:', frame.headers['message']),
      onWebSocketError: (event) => console.warn('[Translation WS] WebSocket error, will retry:', event),
    });

    client.activate();
    clientRef.current = client;

    return () => {
      if (clientRef.current?.active) clientRef.current.deactivate();
      clientRef.current = null;
    };
  }, [token]);

  return (
    <TranslationLiveContext.Provider value={{ statusById, notifications, dismiss, connectionEpoch }}>
      {children}
    </TranslationLiveContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTranslationLive = () => {
  const context = useContext(TranslationLiveContext);
  if (!context) throw new Error('useTranslationLive must be used within TranslationLiveProvider');
  return context;
};
