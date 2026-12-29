import { z } from 'zod';

export const UuidSchema = z.string().uuid();
export const IntegerRupiahSchema = z.number().int().min(0);

export const SyncCommandTypeSchema = z.enum([
  'shift.open',
  'shift.close',
  'order.create',
  'order.update',
  'order.pay',
  'order.void',
  'table_session.start',
  'table_session.move',
  'table_session.end',
]);

export const SyncCommandSchema = z.object({
  mutationId: UuidSchema,
  deviceId: UuidSchema,
  seq: z.number().int().positive(),
  type: SyncCommandTypeSchema,
  actorUserId: UuidSchema,
  actorProof: z.string().min(1),
  createdAt: z.string().datetime(),
  payload: z.record(z.string(), z.unknown()),
});

export const SyncPushRequestSchema = z.object({
  deviceId: UuidSchema,
  deviceTime: z.string().datetime(),
  commands: z.array(SyncCommandSchema).min(1).max(200),
});

export type SyncCommand = z.infer<typeof SyncCommandSchema>;
export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;
