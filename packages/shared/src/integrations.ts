/**
 * Stage 2-3 Integration Contracts & Mock Implementations (TDD §8.4)
 * Allows Phase 2 (QRIS/DP, WhatsApp/Email notifications) and Phase 3 (ESP32 MQTT table lights)
 * to plug in without altering core MVP flows.
 */

export interface QrisChargeInput {
  orderId: string;
  amount: number;
  expiresInSeconds?: number;
}

export interface QrisChargeResult {
  providerRef: string;
  qrPayload: string;
  expiresAtIso: string;
  status: 'pending' | 'paid' | 'expired';
}

export interface PaymentProvider {
  createQrisCharge(input: QrisChargeInput): Promise<QrisChargeResult>;
  getChargeStatus(providerRef: string): Promise<'pending' | 'paid' | 'expired'>;
}

export interface NotificationMessage {
  channel: 'whatsapp' | 'email';
  to: string;
  subject?: string;
  body: string;
}

export interface Notifier {
  send(message: NotificationMessage): Promise<{ messageId: string; delivered: boolean }>;
}

export interface TableLightController {
  setRelayState(relayId: string, on: boolean): Promise<{ relayId: string; on: boolean }>;
  getRelayState(relayId: string): Promise<boolean>;
}

// =========================================================================
// Deterministic Mock Implementations (log calls in-memory for demo & tests)
// =========================================================================

export class MockPaymentProvider implements PaymentProvider {
  public readonly callLog: Array<{ action: string; payload: unknown; at: string }> = [];
  private readonly statuses = new Map<string, 'pending' | 'paid' | 'expired'>();

  async createQrisCharge(input: QrisChargeInput): Promise<QrisChargeResult> {
    const providerRef = `mock-qris-${input.orderId.slice(0, 8)}`;
    const expiresAtIso = new Date(
      Date.now() + (input.expiresInSeconds ?? 300) * 1000
    ).toISOString();
    this.statuses.set(providerRef, 'pending');
    this.callLog.push({ action: 'createQrisCharge', payload: input, at: new Date().toISOString() });
    return {
      providerRef,
      qrPayload: `00020101021226580014ID.CO.COFFEECUE.WWW0118${providerRef}5406${input.amount}`,
      expiresAtIso,
      status: 'pending',
    };
  }

  async getChargeStatus(providerRef: string): Promise<'pending' | 'paid' | 'expired'> {
    this.callLog.push({ action: 'getChargeStatus', payload: { providerRef }, at: new Date().toISOString() });
    return this.statuses.get(providerRef) ?? 'pending';
  }

  markPaid(providerRef: string): void {
    this.statuses.set(providerRef, 'paid');
  }
}

export class MockNotifier implements Notifier {
  public readonly sentMessages: Array<NotificationMessage & { messageId: string; at: string }> = [];

  async send(message: NotificationMessage): Promise<{ messageId: string; delivered: boolean }> {
    const messageId = `mock-msg-${this.sentMessages.length + 1}`;
    this.sentMessages.push({ ...message, messageId, at: new Date().toISOString() });
    return { messageId, delivered: true };
  }
}

export class MockTableLightController implements TableLightController {
  public readonly relayStates = new Map<string, boolean>();
  public readonly history: Array<{ relayId: string; on: boolean; at: string }> = [];

  async setRelayState(relayId: string, on: boolean): Promise<{ relayId: string; on: boolean }> {
    this.relayStates.set(relayId, on);
    this.history.push({ relayId, on, at: new Date().toISOString() });
    return { relayId, on };
  }

  async getRelayState(relayId: string): Promise<boolean> {
    return this.relayStates.get(relayId) ?? false;
  }
}
