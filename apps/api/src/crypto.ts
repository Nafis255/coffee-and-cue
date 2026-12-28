import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const RECEIPT_TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;

export function isValidReceiptToken(token: string): boolean {
  return RECEIPT_TOKEN_RE.test(token);
}

export function generateReceiptToken(): string {
  return randomBytes(18).toString('base64url');
}

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;

export function hashSecretScrypt(secret: string, salt?: string): string {
  const actualSalt = salt ?? randomBytes(16).toString('hex');
  const derived = scryptSync(secret, actualSalt, 32, SCRYPT_OPTIONS).toString('hex');
  return `scrypt$${actualSalt}$${derived}`;
}

export function verifySecretScrypt(
  secret: string,
  storedHash: string | null | undefined,
  legacySalt?: string | null
): { valid: boolean; needsUpgrade: boolean } {
  if (!storedHash) return { valid: false, needsUpgrade: false };

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return { valid: false, needsUpgrade: false };
    const derivedHex = scryptSync(secret, salt, 32, SCRYPT_OPTIONS).toString('hex');
    const a = Buffer.from(derivedHex, 'utf8');
    const b = Buffer.from(expectedHex, 'utf8');
    if (a.length !== b.length) return { valid: false, needsUpgrade: false };
    return { valid: timingSafeEqual(a, b), needsUpgrade: false };
  }

  // Legacy SHA-256 fallback (for pre-migration rows)
  const legacyCandidate = hashToken(`${legacySalt ?? ''}:${secret}`);
  const a = Buffer.from(legacyCandidate, 'utf8');
  const b = Buffer.from(storedHash, 'utf8');
  if (a.length === b.length && timingSafeEqual(a, b)) {
    return { valid: true, needsUpgrade: true };
  }
  return { valid: false, needsUpgrade: false };
}

export function signDeviceSessionToken(
  secret: string,
  payload: { deviceId: string; exp: number }
): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(`dev:${data}`).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyDeviceSessionToken(
  secret: string,
  token: string,
  nowMs = Date.now()
): { deviceId: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = createHmac('sha256', secret).update(`dev:${data}`).digest('base64url');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      deviceId: string;
      exp: number;
    };
    if (nowMs > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalizeJson(item))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`).join(',')}}`;
}

export interface ActorProofParams {
  mutationId: string;
  seq: number;
  type: string;
  actorUserId: string;
  occurredAt?: string;
  payload?: Record<string, unknown>;
}

export function signActorProof(proofKey: string, params: ActorProofParams): string {
  const base = `${params.mutationId}:${params.seq}:${params.type}:${params.actorUserId}`;
  const preimage =
    params.occurredAt !== undefined || params.payload !== undefined
      ? `${base}:${params.occurredAt ?? ''}:${hashToken(canonicalizeJson(params.payload ?? {}))}`
      : base;
  return createHmac('sha256', proofKey).update(preimage).digest('hex');
}

export function verifyActorProof(
  proofKey: string | null | undefined,
  proof: string,
  params: ActorProofParams
): boolean {
  if (!proofKey || !proof) return false;
  const expected = signActorProof(proofKey, params);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(proof, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface SessionTokenPayload {
  userId: string;
  role: string;
  exp: number;
  sv?: number;
  scope?: 'admin' | 'pos_pin';
}

export function signSessionToken(secret: string, payload: SessionTokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(
  secret: string,
  token: string,
  nowMs = Date.now()
): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = createHmac('sha256', secret).update(data).digest('base64url');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(data, 'base64url').toString('utf8')
    ) as SessionTokenPayload;
    if (nowMs > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
