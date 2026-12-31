import { prisma } from '../db.js';
import { FollowUpEngineService } from './followup-engine.service.js';
import { outreachQueue } from '../workers/outreach.worker.js';
import { startAutoPostScheduler } from '../workers/gbp-auto-post.worker.js';
import { createRedisConnection } from '../utils/redis-connection.js';
import {
  EMAIL_INTEGRATION_TYPES,
  parseSyncDays,
  parseSyncInterval,
  platformFromIntegrationType,
  syncEmailIntegration,
} from './email-lead-sync.service.js';

/**
 * Scheduler Service
 * Central coordinator for all background automation:
 * - Follow-up scheduling & processing (outreach campaigns)
 * - Drip campaign queue processing
 * - GBP auto-post checks
 * - Email lead auto-sync (IndiaMART / JustDial / TradeIndia IMAP)
 *
 * This replaces manual API buttons with true automatic execution.
 */
export class SchedulerService {
  private static intervalId: ReturnType<typeof setInterval> | null = null;
  private static dripIntervalId: ReturnType<typeof setInterval> | null = null;
  private static emailAutoSyncIntervalId: ReturnType<typeof setInterval> | null = null;
  private static emailAutoSyncInFlight = new Set<string>();
  private static lastEmailAutoSyncAt = 0;
  private static followUpDispatchIntervalId: ReturnType<typeof setInterval> | null = null;
  private static followUpDispatchInFlight = false;
  private static isRunning = false;
  private static lastRun = 0;

  /**
   * Start all schedulers
   * Call once at worker process boot
   */
  static async start(): Promise<void> {
    if (SchedulerService.isRunning) {
      console.log('[Scheduler] Already running, skipping duplicate start');
      return;
    }

    console.log('[Scheduler] 🚀 Starting auto-pilot engine...');

    // 1. Start GBP auto-post scheduler (runs every minute via BullMQ repeat)
    try {
      await startAutoPostScheduler();
      console.log('[Scheduler] ✅ GBP auto-post scheduler started');
    } catch (error: any) {
      console.error('[Scheduler] ❌ GBP auto-post scheduler failed to start:', error.message);
    }

    // 2. Start follow-up/drip cron (every 5 minutes)
    SchedulerService.intervalId = setInterval(async () => {
      await SchedulerService.runFollowUpCron();
    }, 5 * 60 * 1000); // 5 minutes

    // 3. Start drip queue processor (every 1 minute)
    SchedulerService.dripIntervalId = setInterval(async () => {
      await SchedulerService.processDripQueue();
    }, 60 * 1000); // 1 minute

    // 4. Start email lead auto-sync checker (checks every 1 minute, each
    //    integration runs only when its own syncInterval is due)
    SchedulerService.emailAutoSyncIntervalId = setInterval(() => {
      void SchedulerService.runEmailLeadAutoSync().catch((err) => {
        console.error('[IndiaMART AutoSync] tick failed:', err?.message || err);
      });
    }, 60 * 1000); // 1 minute

    // 4b. Start AI follow-up dispatcher (sends due pending AIFollowUp rows:
    //     workflow wait-delay messages + lead follow-ups)
    SchedulerService.followUpDispatchIntervalId = setInterval(() => {
      void SchedulerService.runAIFollowUpDispatch().catch((err) => {
        console.error('[AIFollowUp Dispatch] tick failed:', err?.message || err);
      });
    }, 60 * 1000); // 1 minute

    // 5. Run immediately on start
    await SchedulerService.runFollowUpCron();
    await SchedulerService.processDripQueue();

    SchedulerService.isRunning = true;
    console.log(
      '[Scheduler] ✅ Auto-pilot engine running (follow-up: 5min, drip: 1min, email auto-sync: 1min check, AI follow-up dispatch: 1min)'
    );

    // Kick off the first email auto-sync in the background so startup is not blocked.
    void SchedulerService.runEmailLeadAutoSync().catch((err) => {
      console.error('[IndiaMART AutoSync] initial run failed:', err?.message || err);
    });
    // Dispatch any follow-ups that became due while the process was down.
    void SchedulerService.runAIFollowUpDispatch().catch((err) => {
      console.error('[AIFollowUp Dispatch] initial run failed:', err?.message || err);
    });
  }

  /**
   * Stop all schedulers gracefully
   */
  static async stop(): Promise<void> {
    if (SchedulerService.intervalId) {
      clearInterval(SchedulerService.intervalId);
      SchedulerService.intervalId = null;
    }
    if (SchedulerService.dripIntervalId) {
      clearInterval(SchedulerService.dripIntervalId);
      SchedulerService.dripIntervalId = null;
    }
    if (SchedulerService.emailAutoSyncIntervalId) {
      clearInterval(SchedulerService.emailAutoSyncIntervalId);
      SchedulerService.emailAutoSyncIntervalId = null;
    }
    if (SchedulerService.followUpDispatchIntervalId) {
      clearInterval(SchedulerService.followUpDispatchIntervalId);
      SchedulerService.followUpDispatchIntervalId = null;
    }
    SchedulerService.isRunning = false;
    console.log('[Scheduler] 🛑 Auto-pilot engine stopped');
  }

  /**
   * AI follow-up dispatcher: send every pending AIFollowUp whose scheduledAt
   * is due. Covers:
   *  - lead pipeline follow-ups (created by runLeadPipeline)
   *  - workflow wait-delay messages (scheduled by workflow-execution)
   *  - AI sales agent follow-ups (created via API)
   * Runs every 1 minute.
   */
  static async runAIFollowUpDispatch(): Promise<{ sent: number; failed: number; errors: number }> {
    const summary = { sent: 0, failed: 0, errors: 0 };
    if (SchedulerService.followUpDispatchInFlight) return summary;
    SchedulerService.followUpDispatchInFlight = true;

    try {
      const due = await prisma.aIFollowUp.findMany({
        where: { status: 'pending', scheduledAt: { lte: new Date() } },
        include: {
          contact: { select: { id: true, name: true, phone: true, email: true } },
          business: { select: { id: true, name: true } },
        },
        orderBy: { scheduledAt: 'asc' },
        take: 25,
      });

      for (const followUp of due) {
        // Claim first so a overlapping tick (or manual send) can't double-send
        const claimed = await prisma.aIFollowUp.updateMany({
          where: { id: followUp.id, status: 'pending' },
          data: { status: 'sending' },
        });
        if (claimed.count === 0) continue;

        const contact: any = followUp.contact;
        let sendSuccess = false;
        let sendError = '';

        try {
          if (!contact) {
            sendError = 'Contact missing';
          } else if (followUp.channel === 'email' && contact.email) {
            const { EmailService } = await import('./email.service.js');
            const result = await EmailService.sendEmail(
              contact.email,
              `Follow-up from ${followUp.business?.name || 'us'}`,
              `<p>Hi ${contact.name || 'there'},</p><p>${followUp.message.replace(/\n/g, '<br/>')}</p>`,
              undefined,
              undefined,
              followUp.businessId
            );
            sendSuccess = !!result.success;
            if (!sendSuccess) sendError = result.error || 'Email send failed';
          } else if (contact.phone) {
            const { WhatsAppSendRouter } = await import('./whatsapp-send-router.service.js');
            const result = await WhatsAppSendRouter.sendTextMessage(
              followUp.businessId,
              contact.phone,
              followUp.message,
              { messageId: followUp.id, contactId: contact.id }
            );
            sendSuccess = !!result.success;
            if (!sendSuccess) sendError = result.error || 'WhatsApp send failed';
          } else {
            sendError = `No ${followUp.channel === 'email' ? 'email' : 'phone'} on contact`;
          }
        } catch (err: any) {
          sendError = err?.message || 'Send failed';
        }

        await prisma.aIFollowUp.update({
          where: { id: followUp.id },
          data: {
            status: sendSuccess ? 'sent' : 'failed',
            sentAt: sendSuccess ? new Date() : null,
            response: sendError || null,
          },
        });

        if (sendSuccess) {
          summary.sent++;
          console.log(`[AIFollowUp Dispatch] Sent ${followUp.channel} follow-up to ${contact?.name || contact?.id}`);
        } else {
          summary.failed++;
          console.error(`[AIFollowUp Dispatch] Failed (${followUp.id}): ${sendError}`);
        }
      }

      if (summary.sent > 0 || summary.failed > 0) {
        console.log(`[AIFollowUp Dispatch] done: sent=${summary.sent}, failed=${summary.failed}`);
      }
    } catch (error: any) {
      summary.errors++;
      console.error('[AIFollowUp Dispatch] query failed:', error?.message || error);
    } finally {
      SchedulerService.followUpDispatchInFlight = false;
    }

    return summary;
  }

  /**
   * Follow-up cron: schedule & process follow-ups for all active campaigns
   * Runs every 5 minutes
   */
  static async runFollowUpCron(): Promise<{ scheduled: number; sent: number; errors: number }> {
    const start = Date.now();
    SchedulerService.lastRun = start;

    try {
      // Find businesses with active outreach campaigns
      const activeCampaigns = await prisma.outreachCampaign.findMany({
        where: { status: 'active' },
        select: { id: true, businessId: true },
      });

      let totalScheduled = 0;
      let totalSent = 0;
      let totalErrors = 0;

      for (const campaign of activeCampaigns) {
        try {
          // Schedule follow-ups for this campaign
          const scheduleResult = await FollowUpEngineService.scheduleFollowUps({
            businessId: campaign.businessId,
            campaignId: campaign.id,
          });
          totalScheduled += scheduleResult.scheduled;

          // Process pending follow-ups (worker also does this, but cron ensures coverage)
          const processResult = await FollowUpEngineService.processFollowUps(campaign.businessId);
          totalSent += processResult.sent;
          totalErrors += processResult.errors;
        } catch (error: any) {
          console.error(`[Scheduler] Campaign ${campaign.id} follow-up error:`, error.message);
          totalErrors++;
        }
      }

      const duration = Date.now() - start;
      console.log(`[Scheduler] Follow-up cron done: scheduled=${totalScheduled}, sent=${totalSent}, errors=${totalErrors}, ${duration}ms`);

      return { scheduled: totalScheduled, sent: totalSent, errors: totalErrors };
    } catch (error: any) {
      console.error('[Scheduler] Follow-up cron failed:', error.message);
      return { scheduled: 0, sent: 0, errors: 1 };
    }
  }

  /**
   * Process drip queue: send scheduled drip messages that are due
   * Runs every 1 minute for near-real-time delivery
   */
  static async processDripQueue(): Promise<{ sent: number; errors: number }> {
    try {
      const now = new Date();

      // Find due drip messages
      const dueDrips = await prisma.dripQueue.findMany({
        where: {
          status: 'pending',
          sendAt: { lte: now },
        },
        include: {
          campaign: { select: { id: true, businessId: true, content: true, name: true } },
          contact: { select: { id: true, phone: true, name: true } },
        },
        take: 50,
      });

      if (dueDrips.length === 0) return { sent: 0, errors: 0 };

      let sent = 0;
      let errors = 0;

      for (const drip of dueDrips) {
        try {
          if (!drip.contact?.phone) {
            await prisma.dripQueue.update({
              where: { id: drip.id },
              data: { status: 'failed', error: 'Contact phone missing' },
            });
            errors++;
            continue;
          }

          // Use outreachQueue for reliable delivery with retries
          if (outreachQueue) {
            const messageContent = (drip.campaign.content as any)?.message ||
              drip.campaign.name || '';

            await outreachQueue.add('send-single', {
              businessId: drip.campaign.businessId,
              campaignId: drip.campaign.id,
              contactId: drip.contact.id,
              messageType: `drip_${drip.step}`,
              message: messageContent,
            }, {
              delay: Math.floor(Math.random() * 2000) + 1000, // 1-3s jitter
            });
          }

          await prisma.dripQueue.update({
            where: { id: drip.id },
            data: { status: 'queued' },
          });
          sent++;
        } catch (error: any) {
          await prisma.dripQueue.update({
            where: { id: drip.id },
            data: { status: 'failed', error: error.message },
          });
          errors++;
        }
      }

      if (sent > 0 || errors > 0) {
        console.log(`[Scheduler] Drip queue: sent=${sent}, errors=${errors}`);
      }

      return { sent, errors };
    } catch (error: any) {
      console.error('[Scheduler] Drip queue processor failed:', error.message);
      return { sent: 0, errors: 1 };
    }
  }

  /**
   * Email lead auto-sync: fetch new leads for every active email integration
   * whose auto-sync is enabled and whose interval is due.
   *
   * First run (no lastSyncAt yet) pulls the configured history window
   * (config.syncDays, default 90 days) so old leads are backfilled too.
   * Later runs are incremental from lastSyncAt (with a 1 hour overlap to
   * avoid missing emails arriving around the previous sync boundary).
   *
   * @param onlyIntegrationId optionally run a single integration immediately
   */
  static async runEmailLeadAutoSync(onlyIntegrationId?: string): Promise<{
    synced: number;
    skipped: number;
    leads: number;
    errors: number;
  }> {
    const summary = { synced: 0, skipped: 0, leads: 0, errors: 0 };

    try {
      const integrations = await prisma.integration.findMany({
        where: {
          isActive: true,
          ...(onlyIntegrationId ? { id: onlyIntegrationId } : {}),
          type: { in: [...EMAIL_INTEGRATION_TYPES] },
        },
      });

      const now = Date.now();

      for (const integration of integrations) {
        const config = (integration.config || {}) as any;

        // Auto-sync is globally on unless explicitly disabled in settings.
        if (config.autoSync === false) {
          summary.skipped++;
          continue;
        }
        if (!config.email || !config.password) {
          summary.skipped++;
          continue;
        }
        if (SchedulerService.emailAutoSyncInFlight.has(integration.id)) {
          summary.skipped++;
          continue;
        }

        const intervalMs = parseSyncInterval(config.syncInterval, 60) * 60 * 1000;
        const lastSyncMs = config.lastSyncAt ? new Date(config.lastSyncAt).getTime() : 0;

        // Scheduled ticks respect per-integration syncInterval; an explicit kick
        // (onlyIntegrationId) runs immediately.
        if (!onlyIntegrationId && lastSyncMs && now - lastSyncMs < intervalMs) {
          summary.skipped++;
          continue;
        }

        SchedulerService.emailAutoSyncInFlight.add(integration.id);
        const platform = platformFromIntegrationType(integration.type);
        const historyDays = parseSyncDays(config.syncDays, 90);
        const sinceDate = lastSyncMs
          ? new Date(lastSyncMs - 60 * 60 * 1000) // 1 hour overlap
          : new Date(now - historyDays * 24 * 60 * 60 * 1000);

        try {
          const result = await syncEmailIntegration({
            integration,
            platform,
            since: sinceDate,
            mode: lastSyncMs ? 'auto' : 'auto-backfill',
          });
          summary.synced++;
          summary.leads += result.newLeads;
          console.log(
            `[IndiaMART AutoSync] ${platform} business=${integration.businessId}: processed=${result.processed}, newLeads=${result.newLeads}, skipped=${result.skipped}` +
              (result.errors.length ? `, errors=${result.errors.length}` : '')
          );
        } catch (error: any) {
          summary.errors++;
          console.error(
            `[IndiaMART AutoSync] ${platform} business=${integration.businessId} failed:`,
            error?.message || error
          );
        } finally {
          SchedulerService.emailAutoSyncInFlight.delete(integration.id);
        }
      }

      SchedulerService.lastEmailAutoSyncAt = Date.now();
      if (!onlyIntegrationId && integrations.length === 0) {
        // Quiet by design — nothing connected yet.
      }
    } catch (error: any) {
      summary.errors++;
      console.error('[IndiaMART AutoSync] scheduler query failed:', error?.message || error);
    }

    return summary;
  }

  /**
   * Immediately run auto-sync for one integration in the background (used
   * right after a user saves email settings so the first fetch starts fast).
   */
  static kickEmailAutoSync(integrationId: string): void {
    void SchedulerService.runEmailLeadAutoSync(integrationId).catch((err) => {
      console.error('[IndiaMART AutoSync] kick failed:', err?.message || err);
    });
  }

  /**
   * Manual trigger for email auto-sync (useful for testing)
   */
  static async triggerEmailAutoSync(integrationId?: string): Promise<{
    synced: number;
    skipped: number;
    leads: number;
    errors: number;
  }> {
    return SchedulerService.runEmailLeadAutoSync(integrationId);
  }

  /**
   * Get scheduler status for monitoring
   */
  static getStatus(): { running: boolean; lastRun: number; lastEmailAutoSyncAt: number } {
    return {
      running: SchedulerService.isRunning,
      lastRun: SchedulerService.lastRun,
      lastEmailAutoSyncAt: SchedulerService.lastEmailAutoSyncAt,
    };
  }

  /**
   * Manual trigger for follow-up cron (useful for testing)
   */
  static async triggerFollowUpCron(): Promise<{ scheduled: number; sent: number; errors: number }> {
    return SchedulerService.runFollowUpCron();
  }

  /**
   * Manual trigger for drip queue (useful for testing)
   */
  static async triggerDripQueue(): Promise<{ sent: number; errors: number }> {
    return SchedulerService.processDripQueue();
  }
}

export default SchedulerService;