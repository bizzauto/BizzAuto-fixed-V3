import { Queue, Worker } from 'bullmq';
import { prisma } from '../db.js';
import { EvolutionApiService } from '../services/evolution.service.js';
import { UnofficialWhatsAppService } from '../services/unofficial-whatsapp.service.js';
import redis from '../services/redis.service.js';

const HEALTH_CHECK_QUEUE = new Queue('whatsapp-health-check', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
  },
});

/**
 * WhatsApp Health Check Worker
 * Periodically checks connection status and logs issues
 */
export const whatsappHealthCheckWorker = new Worker(
  'whatsapp-health-check',
  async (job) => {
    const { businessId, mode } = job.data;

    try {
      if (mode === 'evolution') {
        const status = await EvolutionApiService.getConnectionStatus(businessId);
        if (status.status !== 'connected') {
          console.warn(`[WhatsApp Health] Evolution API disconnected for business ${businessId}`);
          // Could trigger auto-reconnect here if desired
          return { status: 'disconnected', mode: 'evolution' };
        }
        return { status: 'connected', mode: 'evolution', phone: status.phone };
      } else if (mode === 'unofficial') {
        const status = await UnofficialWhatsAppService.getStatus(businessId);
        if (!status.connected) {
          console.warn(`[WhatsApp Health] Unofficial gateway disconnected for business ${businessId}`);
          return { status: 'disconnected', mode: 'unofficial' };
        }
        return { status: 'connected', mode: 'unofficial', phone: status.phone };
      }
      // Meta: just log that it was checked (no real way to check without sending a message)
      return { status: 'checked', mode: 'meta' };
    } catch (error: any) {
      console.error(`[WhatsApp Health] Error checking ${mode} for business ${businessId}:`, error.message);
      throw error;
    }
  },
  { connection: redis }
);

/**
 * Schedule health checks for all active businesses
 */
export async function scheduleHealthChecks() {
  try {
    const businesses = await prisma.business.findMany({
      where: {
        OR: [
          { waPhoneNumberId: { not: null } }, // Meta configured
          { integrations: { some: { type: 'evolution_api', isActive: true } } }, // Evolution
          { integrations: { some: { type: 'unofficial_whatsapp', isActive: true } } }, // Unofficial
        ],
      },
      select: { id: true, whatsappConnectionMode: true },
    });

    for (const business of businesses) {
      const mode = business.whatsappConnectionMode || 'meta';
      await HEALTH_CHECK_QUEUE.add(
        'check',
        { businessId: business.id, mode },
        { repeat: { pattern: '*/5 * * * *' } } // Every 5 minutes
      );
    }

    console.log(`[WhatsApp Health] Scheduled health checks for ${businesses.length} businesses`);
  } catch (error: any) {
    console.error('[WhatsApp Health] Failed to schedule checks:', error.message);
  }
}

export { HEALTH_CHECK_QUEUE };
