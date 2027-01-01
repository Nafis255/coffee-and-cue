export type RealtimeEventType =
  | 'table.updated'
  | 'order.updated'
  | 'master.changed'
  | 'sync.status';

export const ALL_REALTIME_EVENT_TYPES: readonly RealtimeEventType[] = [
  'table.updated',
  'order.updated',
  'master.changed',
  'sync.status',
];

export interface EventSourceLike {
  addEventListener: (type: string, listener: () => void) => void;
  close: () => void;
}

export interface SharedSseHub {
  isConnected: () => boolean;
  subscribeEvents: (
    types: readonly RealtimeEventType[],
    onTrigger: () => void,
    debounceMs?: number
  ) => () => void;
  subscribeStatus: (listener: (connected: boolean) => void) => () => void;
}

/**
 * Shared tab-singleton SSE EventSource hub used by both apps/web and apps/pos
 * to keep one connection per browser tab against MAX_SSE_PER_PRINCIPAL.
 */
export function createSharedSseHub(
  createEventSource: () => EventSourceLike | null
): SharedSseHub {
  let es: EventSourceLike | null = null;
  let connected = false;
  let refCount = 0;
  const eventListeners = new Map<RealtimeEventType, Set<() => void>>();
  const statusListeners = new Set<(next: boolean) => void>();

  const notifyStatus = (next: boolean): void => {
    if (connected === next) return;
    connected = next;
    for (const fn of statusListeners) {
      fn(next);
    }
  };

  const ensureOpen = (): void => {
    if (es) return;
    const nextEs = createEventSource();
    if (!nextEs) return;
    es = nextEs;

    nextEs.addEventListener('connected', () => {
      notifyStatus(true);
    });
    nextEs.addEventListener('open', () => {
      notifyStatus(true);
    });
    nextEs.addEventListener('error', () => {
      notifyStatus(false);
    });

    for (const type of ALL_REALTIME_EVENT_TYPES) {
      nextEs.addEventListener(type, () => {
        const set = eventListeners.get(type);
        if (!set) return;
        for (const fn of set) {
          fn();
        }
      });
    }
  };

  const acquire = (): (() => void) => {
    refCount += 1;
    ensureOpen();
    return () => {
      refCount = Math.max(0, refCount - 1);
      if (refCount === 0 && es) {
        es.close();
        es = null;
        notifyStatus(false);
      }
    };
  };

  return {
    isConnected: () => connected,

    subscribeEvents: (types, onTrigger, debounceMs = 200) => {
      const release = acquire();
      let timer: ReturnType<typeof setTimeout> | null = null;

      const trigger = () => {
        if (timer !== null) {
          clearTimeout(timer);
        }
        timer = setTimeout(() => {
          timer = null;
          onTrigger();
        }, debounceMs);
      };

      for (const type of types) {
        let set = eventListeners.get(type);
        if (!set) {
          set = new Set();
          eventListeners.set(type, set);
        }
        set.add(trigger);
      }

      return () => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        for (const type of types) {
          eventListeners.get(type)?.delete(trigger);
        }
        release();
      };
    },

    subscribeStatus: (listener) => {
      const release = acquire();
      statusListeners.add(listener);
      listener(connected);
      return () => {
        statusListeners.delete(listener);
        release();
      };
    },
  };
}
