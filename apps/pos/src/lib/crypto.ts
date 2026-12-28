const PIN_PBKDF2_ITERATIONS = 150_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateReceiptTokenBrowser(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256HexBrowser(input: string): Promise<string> {
  const encoder = new TextEncoder();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
    return bytesToHex(new Uint8Array(digest));
  }
  throw new Error('WebCrypto API tidak tersedia pada konteks browser ini');
}

export async function hashPinVerifierBrowser(
  salt: string,
  pin: string,
  iterations = PIN_PBKDF2_ITERATIONS
): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WebCrypto API diperlukan untuk verifikasi PIN yang aman');
  }
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`coffee-cue-pin:${salt}`),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return `pbkdf2$${iterations}$${bytesToHex(new Uint8Array(derivedBits))}`;
}

export async function verifyPinVerifierBrowser(
  salt: string,
  pin: string,
  storedVerifier: string
): Promise<boolean> {
  if (!salt || !pin || !storedVerifier) return false;
  if (storedVerifier.startsWith('pbkdf2$')) {
    const parts = storedVerifier.split('$');
    if (parts.length !== 3) return false;
    const iterations = Number(parts[1]);
    const expectedHex = parts[2];
    if (!Number.isInteger(iterations) || iterations < 10_000 || !expectedHex) return false;
    const derived = await hashPinVerifierBrowser(salt, pin, iterations);
    const derivedHex = derived.split('$')[2] ?? '';
    return constantTimeEqualHex(derivedHex, expectedHex);
  }
  if (/^[0-9a-f]{64}$/i.test(storedVerifier)) {
    const legacy = await sha256HexBrowser(`${salt}:${pin}`);
    return constantTimeEqualHex(legacy, storedVerifier.toLowerCase());
  }
  return false;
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

export async function signActorProofBrowser(
  proofKey: string,
  params: {
    mutationId: string;
    seq: number;
    type: string;
    actorUserId: string;
    occurredAt?: string;
    payload?: Record<string, unknown>;
  }
): Promise<string> {
  const base = `${params.mutationId}:${params.seq}:${params.type}:${params.actorUserId}`;
  const preimage =
    params.occurredAt !== undefined || params.payload !== undefined
      ? `${base}:${params.occurredAt ?? ''}:${await sha256HexBrowser(canonicalizeJson(params.payload ?? {}))}`
      : base;
  const encoder = new TextEncoder();

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(proofKey),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(preimage));
    return Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  throw new Error('WebCrypto API tidak tersedia untuk penandatanganan HMAC');
}
