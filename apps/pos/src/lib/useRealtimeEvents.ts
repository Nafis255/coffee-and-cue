import { useEffect, useRef, useState } from 'react';

export type PosRealtimeEventType =
  | 'table.updated'
  | 'order.updated'
  | 'master.changed'
  | 'sync.status';

const ALL_EVENT_TYPES: readonly PosRealtimeEventType[] = [
  'table.updated',
  'order.updated',
  'master.changed',
  'sync.status',
];

type EventListenerFn = () => void;

interface SharedSseHub {
  es: EventSource | null;
  connected: boolean;
  refCount: number;
  eventListeners: Map<PosRealtimeEventType, Set<EventListenerFn>>;
  statusListeners: Set<(connected: boolean) => void>;
}

const hub: SharedSseHub = {
  es: null,
  connected: false,
  refCount: 0,
  eventListeners: new Map(),
  statusListeners: new Set(),
};

function notifyStatus(next: boolean): void {
  if (hub.connected === next) return;
  hub.connected = next;
  for (const fn of hub.statusListeners) {
    fn(next);
  }
}

function ensureHubStarted(): void {
  if (hub.es || typeof EventSource === 'undefined') return;
  const es = new EventSource('/api/v1/events');
  hub.es = es;

  es.addEventListener('connected', () => {
    notifyStatus(true);
  });
  es.onopen = () => {
    notifyStatus(true);
  };
  es.onerror = () => {
    notifyStatus(false);
  };

  for (const type of ALL_EVENT_TYPES) {
    es.addEventListener(type, () => {
      const set = hub.eventListeners.get(type);
      if (!set) return;
      for (const fn of set) {
        fn();
      }
    });
  }
}

function acquireHub(): () => void {
  hub.refCount += 1;
  ensureHubStarted();
  return () => {
    hub.refCount = Math.max(0, hub.refCount - 1);
    if (hub.refCount === 0 && hub.es) {
      hub.es.close();
      hub.es = null;
      notifyStatus(false);
    }
  };
}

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
    const release = acquireHub();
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
      let set = hub.eventListeners.get(type);
      if (!set) {
        set = new Set();
        hub.eventListeners.set(type, set);
      }
      set.add(trigger);
    }

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      for (const type of types) {
        hub.eventListeners.get(type)?.delete(trigger);
      }
      release();
    };
  }, [enabled, eventsKey, debounceMs]);
}

/**
 * Tracks whether the shared POS EventSource stream is currently connected.
 */
export function usePosRealtimeConnected(enabled = true): boolean {
  const [connected, setConnected] = useState<boolean>(() => (enabled ? hub.connected : false));

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      setConnected(false);
      return;
    }
    const release = acquireHub();
    setConnected(hub.connected);
    const onStatus = (next: boolean) => setConnected(next);
    hub.statusListeners.add(onStatus);
    return () => {
      hub.statusListeners.delete(onStatus);
      release();
    };
  }, [enabled]);

  return connected;
}
