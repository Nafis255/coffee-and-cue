import type { PgDatabase } from 'drizzle-orm/pg-core';
import type {
  menuItems,
  orderItems,
  orders,
  playTables,
  ratePlans,
  settings,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import type { ErrorCode } from '../errors.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AppDb = PgDatabase<any, any, any>;

export const MVP_COMMAND_TYPES = [
  'shift.open',
  'shift.cashMovement',
  'shift.close',
  'order.create',
  'order.addItems',
  'order.voidItem',
  'order.applyDiscount',
  'order.split',
  'order.merge',
  'order.pay',
  'order.void',
  'table.start',
  'table.extend',
  'table.move',
  'table.end',
  'receipt.reprint',
] as const;

export type MvpCommandType = (typeof MVP_COMMAND_TYPES)[number];

export interface IncomingSyncCommand {
  mutationId: string;
  seq: number;
  type: MvpCommandType;
  actorUserId: string;
  actorProof: string;
  occurredAt: string;
  skewAtCreationMs?: number;
  retryOf?: string;
  approverUserId?: string;
  approverProof?: string;
  payload: Record<string, unknown>;
}

export interface CommandResultEntry {
  mutationId: string;
  seq: number;
  status: 'applied' | 'duplicate' | 'rejected';
  result?: Record<string, unknown>;
  error?: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface SyncPushOutput {
  serverTime: string;
  clockWarning?: {
    skewMs: number;
    message: string;
  };
  results: CommandResultEntry[];
}

export interface SyncPullOutput {
  serverTime: string;
  cursor: number;
  nextCursor: number;
  hasMore: boolean;
  deviceLastSeq?: number;
  changes: {
    menuItems: Array<typeof menuItems.$inferSelect>;
    playTables: Array<typeof playTables.$inferSelect>;
    ratePlans: Array<typeof ratePlans.$inferSelect>;
    users: Array<
      Omit<
        typeof users.$inferSelect,
        'pinProofKey' | 'previousPinProofKey' | 'pinVerifier' | 'passwordHash' | 'sessionVersion'
      >
    >;
    settings: Array<typeof settings.$inferSelect>;
  };
  menuStockStatus?: Record<string, 'low' | 'out'>;
  activeSessions: Array<typeof tableSessions.$inferSelect>;
  activeShift: {
    id: string;
    userId: string;
    userName: string;
    openedAt: string;
    openingCash: number;
    cashMovements: Array<{
      id: string;
      type: 'in' | 'out';
      amount: number;
      note: string;
      userId: string;
      userName: string;
      createdAt: string;
    }>;
  } | null;
  openOrders: Array<
    typeof orders.$inferSelect & {
      items: Array<typeof orderItems.$inferSelect>;
      sessions: Array<typeof tableSessions.$inferSelect>;
    }
  >;
  activeSessionOrders?: Array<
    typeof orders.$inferSelect & {
      items: Array<typeof orderItems.$inferSelect>;
      sessions: Array<typeof tableSessions.$inferSelect>;
    }
  >;
}

export interface SyncCommandContext {
  db: AppDb;
  deviceId: string;
  cmd: IncomingSyncCommand;
  actor: typeof users.$inferSelect;
  effectiveAt: Date;
  serverNow: Date;
}
