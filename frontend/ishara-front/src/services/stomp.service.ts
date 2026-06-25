import { Client, type IMessage, type StompSubscription } from '@stomp/stompjs';
import type { ChatMessageRequest, MeetingEventMessage, ChatMessageResponse } from '../types/meeting.types';

// Use window.location.host so the request goes through the Vite dev-server proxy
// (ws://localhost:5173/ws → proxied to ws://localhost:8080/ws via vite.config.ts).
// In production, set VITE_WS_URL explicitly (e.g. wss://api.yourdomain.com/ws).
const WS_URL = (() => {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL as string;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
})();

console.log('[STOMP] Will connect to:', WS_URL);

/**
 * STOMP WebSocket service.
 * 
 * After the LiveKit migration, this service is used ONLY for:
 * - Meeting chat (persisted messages)
 * - Error notifications
 * - Waiting room admission decisions
 * 
 * All media transport, signaling, presence, and media state are now
 * handled by LiveKit.
 */
class StompService {
  private client: Client | null = null;
  private isConnected = false;

  // ─── Public API ─────────────────────────────────────────────────────────────

  public connect(
    token: string,
    onConnected: () => void,
    onError: (msg: string) => void
  ) {
    // If already fully connected, invoke callback immediately
    if (this.client && this.isConnected) {
      onConnected();
      return;
    }

    // Tear down any stale / failed client before creating a new one
    this.reset();

    this.client = new Client({
      brokerURL: WS_URL,
      connectHeaders: { Authorization: `Bearer ${token}` },
      reconnectDelay: 0,        // no auto-reconnect — let useMeeting control lifecycle
      heartbeatIncoming: 4000,
      heartbeatOutgoing: 4000,

      onConnect: () => {
        console.log('[STOMP] Connected to', WS_URL);
        this.isConnected = true;
        onConnected();
      },

      onStompError: (frame) => {
        const msg = frame.headers['message'] || 'STOMP broker error';
        console.error('[STOMP] Broker error:', msg, frame.body);
        this.reset();
        onError(msg);
      },

      onWebSocketError: (event) => {
        console.error('[STOMP] WebSocket error — target URL:', WS_URL, event);
        this.reset();
        onError(`Cannot reach WebSocket at ${WS_URL}. Is the backend running?`);
      },

      onDisconnect: () => {
        console.log('[STOMP] Disconnected');
        this.isConnected = false;
      },

      onWebSocketClose: (event) => {
        console.warn('[STOMP] WebSocket closed — code:', event.code, 'reason:', event.reason);
        this.isConnected = false;
      },
    });

    this.client.activate();
  }

  public disconnect() {
    this.reset();
  }

  private reset() {
    if (this.client) {
      try {
        if (this.client.active) {
          this.client.deactivate();
        }
      } catch { /* ignore — may already be closing */ }
      this.client = null;
    }
    this.isConnected = false;
  }

  // ─── Subscribe helpers ───────────────────────────────────────────────────────

  private subscribe<T>(
    destination: string,
    callback: (payload: T) => void
  ): StompSubscription | null {
    if (!this.client || !this.isConnected) {
      console.warn('[STOMP] subscribe called before connected — skipping', destination);
      return null;
    }
    return this.client.subscribe(destination, (message: IMessage) => {
      try {
        callback(JSON.parse(message.body) as T);
      } catch (e) {
        console.error('[STOMP] Failed to parse message from', destination, e);
      }
    });
  }

  private send(destination: string, body: unknown = {}) {
    if (!this.client || !this.isConnected) {
      console.error('[STOMP] Cannot send: not connected', destination);
      return;
    }
    this.client.publish({ destination, body: JSON.stringify(body) });
  }

  // ─── Subscriptions ───────────────────────────────────────────────────────────

  public subscribeMeetingEvents(code: string, callback: (event: MeetingEventMessage) => void) {
    return this.subscribe(`/topic/meeting/${code}/events`, callback);
  }

  public subscribeUserMeetingEvents(callback: (event: MeetingEventMessage) => void) {
    return this.subscribe(`/user/queue/meeting-events`, callback);
  }

  public subscribeMeetingChat(code: string, callback: (message: ChatMessageResponse) => void) {
    return this.subscribe(`/topic/meeting/${code}/chat`, callback);
  }

  public subscribeErrors(callback: (error: unknown) => void) {
    return this.subscribe(`/user/queue/errors`, callback);
  }

  // ─── Sends ───────────────────────────────────────────────────────────────────

  public sendChat(code: string, message: ChatMessageRequest) {
    this.send(`/app/meeting/${code}/chat`, message);
  }

  /** Register live-caption demand (client opened its captions panel). */
  public subscribeCaptions(code: string) {
    this.send(`/app/meeting/${code}/captions/subscribe`);
  }

  /** Drop live-caption demand (client closed its captions panel or is leaving). */
  public unsubscribeCaptions(code: string) {
    this.send(`/app/meeting/${code}/captions/unsubscribe`);
  }
}

export const stompService = new StompService();
