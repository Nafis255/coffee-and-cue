export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'DEVICE_REVOKED'
  | 'FORBIDDEN'
  | 'USER_INACTIVE'
  | 'NOT_FOUND'
  | 'VERSION_CONFLICT'
  | 'INVALID_TRANSITION'
  | 'ORDER_NOT_OPEN'
  | 'TABLE_BUSY'
  | 'TABLE_SESSION_RUNNING'
  | 'SHIFT_NOT_OPEN'
  | 'DISCOUNT_NEEDS_APPROVAL'
  | 'DISCOUNT_EXCEEDS_SUBTOTAL'
  | 'PAYMENT_MISMATCH'
  | 'REASON_REQUIRED'
  | 'RATE_PLAN_INVALID'
  | 'NO_RATE_FOR_TIME'
  | 'DEPENDENCY_REJECTED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly httpStatus: number,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function formatErrorBody(
  err: ApiError,
  requestId: string
): { error: { code: ErrorCode; message: string; details?: Record<string, unknown>; requestId: string } } {
  return {
    error: {
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
      requestId,
    },
  };
}
