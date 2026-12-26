import { useEffect, useRef } from 'react';

export type AdminRealtimeEventType =
  | 'table.updated'
  | 'order.updated'
  | 'master.changed'
  | 'sync.status';

/**
 * Subscribe to /api/v1/events SSE stream and invoke a debounced refresh callback.
 * Keeps the latest callback in a ref so the EventSource does not reconnect on re-renders.
 */
export function useRealtimeRefresh(
  eventTypes: readonly AdminRealtimeEventType[],
  onRefresh: () => void | Promise<void>,
  enabled = true,
  debounceMs = 250
): void {
  const callbackRef = useRef(onRefresh);
  callbackRef.current = onRefresh;

  const eventsKey = eventTypes.join(',');

  useEffect(() => {
    if (!enabled || !eventsKey || typeof EventSource === 'undefined') return;
    const types = eventsKey.split(',') as AdminRealtimeEventType[];
    const es = new EventSource('/api/v1/events');
    let timer: number | null = null;

    const trigger = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        timer = null;
        void callbackRef.current();
      }, debounceMs);
    };

    for (const type of types) {
      es.addEventListener(type, trigger);
    }

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      for (const type of types) {
        es.removeEventListener(type, trigger);
      }
      es.close();
    };
  }, [enabled, eventsKey, debounceMs]);
}
