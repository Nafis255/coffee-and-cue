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
