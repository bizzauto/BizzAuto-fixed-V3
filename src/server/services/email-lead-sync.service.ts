import { prisma } from '../db.js';
import { decrypt } from '../utils/auth.js';
import { EmailLeadService, Platform } from './email-lead.service.js';

/**
 * Shared email-lead sync pipeline used by both the manual `/sync` API and the
 * background auto-sync scheduler. Keeping one implementation means a lead
 * fetched automatically goes through the exact same parse -> capture ->
 * workflow flow as a manual sync.
 */

export const EMAIL_INTEGRATION_TYPES = [
  'indiamart_email',
  'email_indiamart',
  'email_justdial',
  'email_tradeindia',
] as const;

export type EmailIntegrationType = (typeof EMAIL_INTEGRATION_TYPES)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

export function platformFromIntegrationType(type: string): Platform {
  const t = String(type || '').toLowerCase();
  if (t.includes('justdial')) return 'justdial';
  if (t.includes('tradeindia')) return 'tradeindia';
  return 'indiamart';
}

/**
 * Clamp requested sync history (days) to a safe range so a UI/API typo can
 * never trigger a multi-year IMAP scan.
 */
export function parseSyncDays(value: any, fallback = 90, max = 365): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.round(n)));
}

/**
 * Auto-sync poll interval in minutes. Minimum 5 minutes protects Gmail IMAP
 * from excessive logins; default 60 minutes.
 */
export function parseSyncInterval(value: any, fallback = 60): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(24 * 60, Math.max(5, Math.round(n)));
}

export interface SyncIntegrationInput {
  integration: {
    id: string;
    businessId: string;
    type: string;
    config: any;
  };
  platform?: Platform;
  days?: number;
  since?: Date | string;
  mode?: 'manual' | 'auto' | 'auto-backfill';
}

export interface SyncIntegrationResult {
  processed: number;
  newLeads: number;
  skipped: number;
  errors: string[];
  leads: any[];
  since: string;
  platform: Platform;
}

function isFatalSyncError(message: string): boolean {
  return /IMAP error|Process error|Failed to open INBOX|invalid credentials|authenticationfailed|login failed|authentication required|username and password|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|self signed|certificate/i.test(
    message
  );
}

function configUpdate(integration: SyncIntegrationInput['integration'], patch: Record<string, any>) {
  const config = (integration.config || {}) as any;
  return { ...config, ...patch } as any;
}

/**
 * Fetch emails for one integration, capture leads (which triggers existing
 * workflows/auto-replies), update lastSyncAt, and record an Activity log.
 */
export async function syncEmailIntegration(
  input: SyncIntegrationInput
): Promise<SyncIntegrationResult> {
  const { integration } = input;
  const config = (integration.config || {}) as any;
  const platform = input.platform || platformFromIntegrationType(integration.type);

  if (!config.email || !config.password) {
    throw new Error('Email integration is incomplete — reconnect your email in Settings');
  }

  let plainPassword = '';
  try {
    plainPassword = decrypt(config.password);
  } catch {
    throw new Error('Saved email password could not be read — please reconnect your email');
  }

  let sinceDate: Date;
  if (input.since) {
    sinceDate = new Date(input.since);
    if (Number.isNaN(sinceDate.getTime())) {
      throw new Error('Invalid sync start date');
    }
  } else {
    const days = parseSyncDays(input.days, parseSyncDays(config.syncDays, 90));
    sinceDate = new Date(Date.now() - days * DAY_MS);
  }

  const emailConfig = {
    imapHost: config.imapHost || 'imap.gmail.com',
    imapPort: Number(config.imapPort) || 993,
    email: config.email,
    password: plainPassword,
    useSSL: config.useSSL !== false,
  };

  console.log(
    `[EmailLead] Sync (${input.mode || 'manual'}): platform=${platform}, business=${integration.businessId}, since=${sinceDate.toISOString()}`
  );

  const result = await EmailLeadService.processEmails(
    integration.businessId,
    emailConfig,
    platform,
    {
      since: sinceDate,
      saveToSheet: !!config.spreadsheetId,
      spreadsheetId: config.spreadsheetId,
    }
  );

  // EmailLeadService catches connection failures and returns them in errors[].
  // Treat those as real failures (do not advance lastSyncAt, surface the error).
  const fatalError = result.errors.find(isFatalSyncError);
  if (fatalError && result.processed === 0) {
    await prisma.integration
      .update({
        where: { id: integration.id },
        data: {
          config: configUpdate(integration, {
            lastSyncAttemptAt: new Date().toISOString(),
            lastSyncStatus: 'error',
            lastSyncError: fatalError,
            lastSyncMode: input.mode || 'manual',
          }),
        },
      })
      .catch(() => {});
    throw new Error(fatalError);
  }

  const nowIso = new Date().toISOString();
  const partial = result.errors.length > 0;

  await prisma.integration.update({
    where: { id: integration.id },
    data: {
      config: configUpdate(integration, {
        lastSyncAt: nowIso,
        lastSyncAttemptAt: nowIso,
        lastSyncStatus: partial ? 'partial' : 'success',
        lastSyncError: partial ? result.errors.slice(0, 3).join('; ') : null,
        lastSyncLeads: result.newLeads,
        lastSyncProcessed: result.processed,
        lastSyncSkipped: result.skipped,
        lastSyncMode: input.mode || 'manual',
      }),
    },
  });

  await prisma.activity
    .create({
      data: {
        businessId: integration.businessId,
        type: 'indiamart_sync',
        title:
          input.mode && input.mode !== 'manual'
            ? 'IndiaMART Auto Sync'
            : 'IndiaMART Email Sync',
        content: `Processed ${result.processed} emails, captured ${result.newLeads} new leads`,
        metadata: { ...result, mode: input.mode || 'manual', platform, since: sinceDate.toISOString() },
        createdBy: 'system',
      },
    })
    .catch((err: any) => console.warn('[EmailLead] Failed to log sync activity:', err?.message));

  return {
    ...result,
    since: sinceDate.toISOString(),
    platform,
  };
}

export default { syncEmailIntegration, platformFromIntegrationType, parseSyncDays, parseSyncInterval, EMAIL_INTEGRATION_TYPES };
