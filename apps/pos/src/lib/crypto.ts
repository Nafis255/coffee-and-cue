const PIN_PBKDF2_ITERATIONS = 150_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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

export async function signActorProofBrowser(
  proofKey: string,
  params: { mutationId: string; seq: number; type: string; actorUserId: string }
): Promise<string> {
  const payload = `${params.mutationId}:${params.seq}:${params.type}:${params.actorUserId}`;
  const encoder = new TextEncoder();

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(proofKey),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
    return Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Fallback for non-secure test contexts
  let hash = 2166136261;
  const combined = `${proofKey}:${payload}`;
  for (let i = 0; i < combined.length; i++) {
    hash ^= combined.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
