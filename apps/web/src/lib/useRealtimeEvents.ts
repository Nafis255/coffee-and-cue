import React, { createContext, useEffect, useRef, useState } from 'react';

export type AdminRealtimeEventType =
  | 'table.updated'
  | 'order.updated'
  | 'master.changed'
  | 'sync.status';

const ALL_EVENT_TYPES: readonly AdminRealtimeEventType[] = [
  'table.updated',
  'order.updated',
  'master.changed',
  'sync.status',
];

interface SharedAdminSseHub {
  es: EventSource | null;
  connected: boolean;
  refCount: number;
  eventListeners: Map<AdminRealtimeEventType, Set<() => void>>;
  statusListeners: Set<(connected: boolean) => void>;
}

const defaultHub: SharedAdminSseHub = {
  es: null,
  connected: false,
  refCount: 0,
  eventListeners: new Map(),
  statusListeners: new Set(),
};

function notifyHubStatus(hub: SharedAdminSseHub, next: boolean): void {
  if (hub.connected === next) return;
  hub.connected = next;
  for (const fn of hub.statusListeners) {
    fn(next);
  }
}

function ensureHubOpen(hub: SharedAdminSseHub): void {
  if (hub.es || typeof EventSource === 'undefined') return;
  const es = new EventSource('/api/v1/events');
  hub.es = es;

  es.addEventListener('connected', () => {
    notifyHubStatus(hub, true);
  });
  es.onopen = () => {
    notifyHubStatus(hub, true);
  };
  es.onerror = () => {
    notifyHubStatus(hub, false);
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

function acquireHub(hub: SharedAdminSseHub): () => void {
  hub.refCount += 1;
  ensureHubOpen(hub);
  return () => {
    hub.refCount = Math.max(0, hub.refCount - 1);
    if (hub.refCount === 0 && hub.es) {
      hub.es.close();
      hub.es = null;
      notifyHubStatus(hub, false);
    }
  };
}

const RealtimeHubContext = createContext<SharedAdminSseHub>(defaultHub);

export const RealtimeEventsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return React.createElement(RealtimeHubContext.Provider, { value: defaultHub }, children);
};

/**
 * Subscribe to /api/v1/events through one shared EventSource per browser tab
 * and invoke a debounced refresh callback.
 */
export function useRealtimeRefresh(
  eventTypes: readonly AdminRealtimeEventType[],
  onRefresh: () => void | Promise<void>,
  enabled = true,
  debounceMs = 250
): void {
  const hub = React.useContext(RealtimeHubContext);
  const callbackRef = useRef(onRefresh);
  callbackRef.current = onRefresh;

  const eventsKey = eventTypes.join(',');

  useEffect(() => {
    if (!enabled || !eventsKey || typeof EventSource === 'undefined') return;
    const types = eventsKey.split(',') as AdminRealtimeEventType[];
    const release = acquireHub(hub);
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
  }, [hub, enabled, eventsKey, debounceMs]);
}

/**
 * Reactive connection indicator backed by the shared tab EventSource.
 */
export function useRealtimeConnected(enabled = true): boolean {
  const hub = React.useContext(RealtimeHubContext);
  const [connected, setConnected] = useState<boolean>(() => (enabled ? hub.connected : false));

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      setConnected(false);
      return;
    }
    const release = acquireHub(hub);
    setConnected(hub.connected);
    const onStatus = (next: boolean) => setConnected(next);
    hub.statusListeners.add(onStatus);
    return () => {
      hub.statusListeners.delete(onStatus);
      release();
    };
  }, [hub, enabled]);

  return connected;
}
