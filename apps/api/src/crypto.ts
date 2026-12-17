import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function signActorProof(
  proofKey: string,
  params: { mutationId: string; seq: number; type: string; actorUserId: string }
): string {
  const payload = `${params.mutationId}:${params.seq}:${params.type}:${params.actorUserId}`;
  return createHmac('sha256', proofKey).update(payload).digest('hex');
}

export function verifyActorProof(
  proofKey: string | null | undefined,
  proof: string,
  params: { mutationId: string; seq: number; type: string; actorUserId: string }
): boolean {
  if (!proofKey || !proof) return false;
  const expected = signActorProof(proofKey, params);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(proof, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function signSessionToken(
  secret: string,
  payload: { userId: string; role: string; exp: number }
): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(
  secret: string,
  token: string,
  nowMs = Date.now()
): { userId: string; role: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = createHmac('sha256', secret).update(data).digest('base64url');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      userId: string;
      role: string;
      exp: number;
    };
    if (nowMs > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
