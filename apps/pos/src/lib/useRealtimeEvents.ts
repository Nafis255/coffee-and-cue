import { useEffect, useRef, useState } from 'react';
import { createSharedSseHub, type RealtimeEventType } from '@coffee-and-cue/shared';

export type PosRealtimeEventType = RealtimeEventType;

const posSseHub = createSharedSseHub(() =>
  typeof EventSource !== 'undefined' ? new EventSource('/api/v1/events') : null
);

/**
 * Subscribe to /api/v1/events through a single shared EventSource per POS tab,
 * preventing duplicate SSE connections against MAX_SSE_PER_PRINCIPAL.
 */
export function usePosRealtimeEvents(
  eventTypes: readonly PosRealtimeEventType[],
  onEvent: () => void | Promise<void>,
  enabled = true,
  debounceMs = 150
): void {
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;
  const eventsKey = eventTypes.join(',');

  useEffect(() => {
    if (!enabled || !eventsKey || typeof EventSource === 'undefined') return;
    const types = eventsKey.split(',') as PosRealtimeEventType[];
    return posSseHub.subscribeEvents(
      types,
      () => {
        void callbackRef.current();
      },
      debounceMs
    );
  }, [eventsKey, enabled, debounceMs]);
}

export function usePosRealtimeStatus(enabled = true): boolean {
  const [connected, setConnected] = useState<boolean>(() => posSseHub.isConnected());

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      setConnected(false);
      return;
    }
    return posSseHub.subscribeStatus(setConnected);
  }, [enabled]);

  return connected;
}
