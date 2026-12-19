export type RealtimeEventType =
  | 'table.updated'
  | 'order.updated'
  | 'master.changed'
  | 'sync.status';

export interface RealtimeEvent {
  type: RealtimeEventType;
  timestamp: string;
  payload: Record<string, unknown>;
}

type Listener = (event: RealtimeEvent) => void;

export class RealtimeEventBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(type: RealtimeEventType, payload: Record<string, unknown>): RealtimeEvent {
    const event: RealtimeEvent = {
      type,
      timestamp: new Date().toISOString(),
      payload,
    };
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore broken client subscriber
      }
    }
    return event;
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }
}
