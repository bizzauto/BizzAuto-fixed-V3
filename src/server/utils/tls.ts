import https from 'https';

/**
 * TLS verification switch shared by outbound SMTP/IMAP/HTTPS integrations.
 * Certificates are verified by default; set ALLOW_INSECURE_TLS=true only when
 * connecting to a known internal endpoint with a self-signed certificate.
 */
export function isInsecureTlsAllowed(): boolean {
  return process.env.ALLOW_INSECURE_TLS === 'true';
}

export function tlsOptions(): { rejectUnauthorized: boolean } {
  return { rejectUnauthorized: !isInsecureTlsAllowed() };
}

export function getHttpsAgent(): https.Agent {
  return new https.Agent({ rejectUnauthorized: !isInsecureTlsAllowed() });
}
