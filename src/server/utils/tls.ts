import https from 'https';
import net from 'net';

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

/**
 * TLS options for the `imap` npm package.
 *
 * The `imap` package does not send SNI (`servername`) during the TLS
 * handshake — it only passes `host`. Strict mail servers (e.g. Gmail) then
 * return a self-signed default certificate and Node rejects the connection
 * with DEPTH_ZERO_SELF_SIGNED_CERT ("self-signed certificate").
 * Setting `servername` for hostnames fixes this while keeping full
 * certificate verification enabled.
 */
export function imapTlsOptions(
  host?: string,
  rejectUnauthorized?: boolean
): { rejectUnauthorized: boolean; servername?: string } {
  const options: { rejectUnauthorized: boolean; servername?: string } = {
    rejectUnauthorized: rejectUnauthorized ?? !isInsecureTlsAllowed(),
  };
  // RFC 6066 forbids IP literals in SNI; only send for hostnames.
  if (host && !net.isIP(host)) {
    options.servername = host;
  }
  return options;
}

export function getHttpsAgent(): https.Agent {
  return new https.Agent({ rejectUnauthorized: !isInsecureTlsAllowed() });
}
