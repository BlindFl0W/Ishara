import { useEffect, useRef, useState, useCallback } from 'react';
import { Client } from '@stomp/stompjs';
import type { TranslationResponse } from '../types/translation.types';
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api';

const resolveWebSocketUrl = () => {
  try {
    // If API_BASE_URL is relative (like '/api'), use the current window host
    const isRelative = API_BASE_URL.startsWith('/');
    const host = isRelative ? window.location.host : new URL(API_BASE_URL).host;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${host}/ws-raw`;
  } catch {
    return 'ws://localhost:8080/ws-raw';
  }
};

const WS_URL = resolveWebSocketUrl();

export interface TranslationNotification {
  id: number;
  translation: TranslationResponse;
  timestamp: number;
}

/**
 * Subscribes to the user's private WebSocket queue for translation status updates.
 * Returns notifications that can be rendered as toast messages.
 */
export function useTranslationNotifications(token: string | null) {
  const [notifications, setNotifications] = useState<TranslationNotification[]>([]);
  const clientRef = useRef<Client | null>(null);

  const dismiss = useCallback((id: number) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  useEffect(() => {
    if (!token) return;

    let client: Client;

    try {
      client = new Client({
        brokerURL: WS_URL,
        connectHeaders: {
          Authorization: `Bearer ${token}`,
        },
        debug: () => { },
        reconnectDelay: 30000,

        onConnect: () => {
          console.log('[Translation WS] Connected');
          client.subscribe('/user/queue/translation/status', (message) => {
            try {
              const translation: TranslationResponse = JSON.parse(message.body);
              const notification: TranslationNotification = {
                id: Date.now(),
                translation,
                timestamp: Date.now(),
              };

              setNotifications(prev => [notification, ...prev]);

              // Auto-dismiss after 8 seconds
              setTimeout(() => {
                setNotifications(prev => prev.filter(n => n.id !== notification.id));
              }, 8000);
            } catch (err) {
              console.error('[Translation WS] Failed to parse message:', err);
            }
          });
        },

        onStompError: (frame) => {
          console.error('[Translation WS] STOMP error:', frame.headers['message']);
        },

        onWebSocketError: (event) => {
          console.warn('[Translation WS] WebSocket error, will retry:', event);
        },
      });

      client.activate();
      clientRef.current = client;
    } catch (err) {
      console.warn('[Translation WS] Failed to initialize:', err);
    }

    return () => {
      if (clientRef.current?.active) {
        clientRef.current.deactivate();
      }
    };
  }, [token]);

  return { notifications, dismiss };
}
