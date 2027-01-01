import React, { createContext, useEffect, useRef, useState } from 'react';
import {
  createSharedSseHub,
  type RealtimeEventType,
  type SharedSseHub,
} from '@coffee-and-cue/shared';

export type AdminRealtimeEventType = RealtimeEventType;

const defaultHub = createSharedSseHub(() =>
  typeof EventSource !== 'undefined' ? new EventSource('/api/v1/events') : null
);

const RealtimeHubContext = createContext<SharedSseHub>(defaultHub);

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
    return hub.subscribeEvents(
      types,
      () => {
        void callbackRef.current();
      },
      debounceMs
    );
  }, [hub, eventsKey, enabled, debounceMs]);
}

export function useRealtimeConnected(enabled = true): boolean {
  const hub = React.useContext(RealtimeHubContext);
  const [connected, setConnected] = useState<boolean>(() => hub.isConnected());

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      setConnected(false);
      return;
    }
    return hub.subscribeStatus(setConnected);
  }, [hub, enabled]);

  return connected;
}
