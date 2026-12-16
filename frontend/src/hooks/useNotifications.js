import { useEffect, useRef } from 'react';
import { getApiBaseUrl } from '../utils/apiBase';

export function useNotifications(onNotification, onConnect) {
  const callbackRef = useRef(onNotification);
  const connectRef = useRef(onConnect);

  useEffect(() => {
    callbackRef.current = onNotification;
    connectRef.current = onConnect;
  }, [onNotification, onConnect]);

  useEffect(() => {
    let ws;
    let reconnectTimeout;
    let retryCount = 0;
    let stopped = false;

    const connect = () => {
      const token = localStorage.getItem('access_token') || localStorage.getItem('token');
      if (stopped || !token) return;
      const retry = () => {
        if (!stopped) reconnectTimeout = setTimeout(connect, Math.min(30000, 1000 * ++retryCount));
      };
      try {
        const wsUrl = new URL('/ws/notifications/', new URL(getApiBaseUrl(), window.location.origin));
        wsUrl.protocol = wsUrl.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl.searchParams.set('token', token);
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          retryCount = 0;
          connectRef.current?.();
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'notification' && callbackRef.current) {
              callbackRef.current(data.notification);
            }
          } catch (e) {
            console.warn('Failed to parse notification:', e);
          }
        };

        ws.onerror = () => {
          ws.close();
        };

        ws.onclose = retry;
      } catch {
        retry();
      }
    };

    connect();

    return () => {
      stopped = true;
      clearTimeout(reconnectTimeout);
      if (ws) {
        ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
        ws.close();
      }
    };
  }, []);
}
