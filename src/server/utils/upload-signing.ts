import crypto from 'crypto';

/**
 * HMAC signing for private upload paths (e.g. /uploads/<businessId>/document/...).
 *
 * Sensitive files need to be loadable from places that cannot send an
 * Authorization header (<a href>, <img>, storefront links, WhatsApp/Meta media
 * fetchers), so access is granted via an unguessable signed URL instead of
 * exposing the whole uploads directory publicly.
 */

function getSigningSecret(): string {
  const secret = process.env.JWT_SECRET || process.env.JWT_REFRESH_SECRET;
  if (secret) return secret;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET is required for upload URL signing');
  }
  return 'dev-only-upload-signing-secret';
}

function normalizeUploadPath(uploadPath: string): string {
  const withoutQuery = uploadPath.split('?')[0].split('#')[0];
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

export function signUploadPath(uploadPath: string): string {
  const normalized = normalizeUploadPath(uploadPath);
  const signature = crypto.createHmac('sha256', getSigningSecret()).update(normalized).digest('hex');
  const separator = uploadPath.includes('?') ? '&' : '?';
  return `${uploadPath}${separator}sig=${signature}`;
}

export function verifyUploadSignature(uploadPath: string, signature: unknown): boolean {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }

  try {
    const expected = crypto.createHmac('sha256', getSigningSecret()).update(normalizeUploadPath(uploadPath)).digest();
    const provided = Buffer.from(signature, 'hex');
    return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
  } catch {
    return false;
  }
}
