import axios from 'axios';
import { prisma } from '../db.js';
import { WhatsAppSendRouter } from './whatsapp-send-router.service.js';
import { EmailService } from './email.service.js';
import { handleLeadCapture as triggerLeadWorkflows } from './ai-auto-reply.service.js';

interface CapturePipelineOptions {
  /** Unique key (e.g. email messageId) to prevent double-processing */
  idempotencyKey?: string;
  /** Override source — used when a capture helper is reused for another platform */
  source?: string;
  /** Override tags — used when a capture helper is reused for another platform */
  tags?: string[];
  /** Spreadsheet id from the email integration config (Google Sheet row append) */
  spreadsheetId?: string;
}

/** First word of a display name — used in greeting messages. */
function firstName(name?: string | null): string {
  const n = String(name || 'there').trim();
  return n.split(/\s+/)[0] || 'there';
}

/** Human-readable source label for activity titles. */
function sourceLabel(source: string): string {
  const map: Record<string, string> = {
    indiamart: 'IndiaMART',
    tradeindia: 'TradeIndia',
    justdial: 'JustDial',
    facebook_ads: 'Facebook Ads',
    facebook: 'Facebook Ads',
    instagram_ads: 'Instagram Ads',
    instagram: 'Instagram Ads',
    website: 'Website',
    whatsapp: 'WhatsApp',
    gmail: 'Gmail',
    manual: 'Manual Entry',
  };
  return map[String(source || '').toLowerCase()] || String(source || 'Unknown');
}

/**
 * Lead Capture Service
 * Handles leads from IndiaMART, JustDial, Facebook Ads, Instagram Ads
 * with auto-reply via WhatsApp and Email
 *
 * Every capture runs through runLeadPipeline() — the ideal new-lead flow:
 *   capture/upsert → temperature score (hot/warm/cold) → Google Sheet row →
 *   auto-assign → follow-up activity + scheduled AIFollowUp →
 *   WhatsApp/Email auto-reply → lead_created workflows → n8n
 * Each step is non-fatal and logged, so one failure never blocks the rest.
 */
export class LeadCaptureService {
  /**
   * Shared post-capture pipeline — the ideal flow for every new lead.
   * Public so webhook/worker routes can run it after their own upserts.
   */
  static async runLeadPipeline(
    businessId: string,
    contact: any,
    source: string,
    leadData: any,
    opts: CapturePipelineOptions = {}
  ): Promise<void> {
    const effectiveSource = opts.source || source;
    const pipelineTags = opts.tags;

    // ── 1. Temperature scoring (hot / warm / cold) ──────────────────────
    let temperature = 'warm';
    try {
      const { AiLeadScoringService } = await import('./ai-lead-scoring.service.js');
      const scored = await AiLeadScoringService.scoreMarketplaceLead(businessId, contact.id, {
        source: effectiveSource,
        phone: leadData.phone || contact.phone,
        email: leadData.email || contact.email,
        name: leadData.name || contact.name,
        product: leadData.product || leadData.service,
        requirement: leadData.requirement || leadData.message,
        city: leadData.city || leadData.location || contact.city,
      });
      if (scored) temperature = scored.category;
    } catch (err: any) {
      console.error(`[LeadPipeline] Temperature scoring failed: ${err.message}`);
    }

    // ── 2. Append row to Google Sheet (if connected) ────────────────────
    try {
      const { GoogleSheetsService } = await import('./google-sheets.service.js');
      let spreadsheetId = opts.spreadsheetId;
      if (!spreadsheetId) {
        const gsIntegration = await prisma.integration.findFirst({
          where: { businessId, type: 'google_sheets', isActive: true },
          select: { config: true },
        });
        spreadsheetId = (gsIntegration?.config as any)?.spreadsheetId;
      }
      if (spreadsheetId && (await GoogleSheetsService.isConfigured(businessId))) {
        await GoogleSheetsService.appendLeadRow(businessId, contact, { spreadsheetId });
        console.log(`[LeadPipeline] Row appended to Google Sheet for ${contact.name || contact.id}`);
      } else {
        console.warn('[LeadPipeline] Google Sheets not connected — row append skipped (connect in Settings → Integrations)');
      }
    } catch (err: any) {
      console.error(`[LeadPipeline] Google Sheet append failed (non-fatal): ${err.message}`);
    }

    // ── 3. Auto-assign to a team member ─────────────────────────────────
    let assignedTo: string | null = null;
    try {
      assignedTo = await this.autoAssignLead(businessId, contact.id, { roundRobin: true });
      if (assignedTo) {
        await prisma.contact.update({
          where: { id: contact.id },
          data: { assignedTo },
        });
        await prisma.activity.create({
          data: {
            businessId,
            contactId: contact.id,
            type: 'lead_assigned',
            title: 'Lead auto-assigned',
            content: `Lead from ${effectiveSource} assigned to team member`,
            createdBy: 'system',
            metadata: { source: effectiveSource, assignedTo, temperature },
          },
        });
      }
    } catch (err: any) {
      console.error(`[LeadPipeline] Auto-assign failed (non-fatal): ${err.message}`);
    }

    // ── 4. Follow-up task (Activity) ────────────────────────────────────
    try {
      const dueDate = new Date(Date.now() + 24 * 60 * 60 * 1000); // tomorrow
      dueDate.setHours(10, 0, 0, 0);
      await prisma.activity.create({
        data: {
          businessId,
          contactId: contact.id,
          type: 'follow_up',
          title: `Follow up with ${leadData.name || contact.name || 'lead'}`,
          description: `Auto-created ${temperature} lead follow-up from ${effectiveSource}`,
          dueDate,
          completed: false,
          priority: temperature === 'hot' ? 'high' : temperature === 'warm' ? 'medium' : 'low',
          createdBy: 'system',
          metadata: { auto: true, source: effectiveSource, temperature, assignedTo },
        },
      });
    } catch (err: any) {
      console.error(`[LeadPipeline] Follow-up activity failed (non-fatal): ${err.message}`);
    }

    // ── 5. Scheduled AIFollowUp (sent later by the scheduler dispatcher) ─
    let delayMsOverride: number | null = null;
    try {
      const existingPending = await prisma.aIFollowUp.findFirst({
        where: {
          businessId,
          contactId: contact.id,
          status: 'pending',
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
        select: { id: true },
      });

      // If the active lead_created workflow contains a delay node, IT owns
      // follow-up timing (it schedules its own AIFollowUp after wait_delay) —
      // don't create a second, competing follow-up here.
      let workflowOwnsFollowUp = false;
      try {
        const workflows = await prisma.workflow.findMany({
          where: { businessId, triggerType: 'lead_created', isActive: true },
          select: { nodes: true, triggerConfig: true },
        });
        workflowOwnsFollowUp = workflows.some((w: any) =>
          Array.isArray(w.nodes) &&
          w.nodes.some((n: any) => {
            const t = n?.data?.nodeType || n?.type || n?.data?.type;
            return t === 'delay' || t === 'wait' || t === 'wait_delay';
          })
        );
        if (!workflowOwnsFollowUp && workflows.length > 0) {
          // No delay node — use the workflow's configured followUpDelay (minutes)
          const cfgDelay = Number((workflows[0].triggerConfig as any)?.followUpDelay);
          if (Number.isFinite(cfgDelay) && cfgDelay > 0) delayMsOverride = cfgDelay * 60 * 1000;
        }
      } catch {
        // ignore — default delay applies
      }

      if (!existingPending && !workflowOwnsFollowUp && (contact.phone || contact.email)) {
        // Default 2 hours, unless the workflow config specifies followUpDelay
        const delayMs = delayMsOverride ?? 2 * 60 * 60 * 1000;

        const firstName = String(leadData.name || contact.name || 'there').split(' ')[0];
        const message =
          `Hi ${firstName}! Just following up on your enquiry` +
          (leadData.product || leadData.service ? ` for ${leadData.product || leadData.service}` : '') +
          `. Our team is ready to help — reply here or call us anytime. 😊`;

        await prisma.aIFollowUp.create({
          data: {
            businessId,
            contactId: contact.id,
            triggerType: 'no_reply',
            channel: contact.phone ? 'whatsapp' : 'email',
            message,
            scheduledAt: new Date(Date.now() + delayMs),
            status: 'pending',
            nextAction: 'follow_up',
          },
        });
        console.log(`[LeadPipeline] Follow-up scheduled in ${Math.round(delayMs / 60000)}min for ${contact.name || contact.id}`);
      } else if (workflowOwnsFollowUp) {
        console.log(`[LeadPipeline] Follow-up owned by active workflow delay node — skipped duplicate for ${contact.name || contact.id}`);
      }
    } catch (err: any) {
      console.error(`[LeadPipeline] AIFollowUp creation failed (non-fatal): ${err.message}`);
    }

    // ── 6. Auto-reply (WhatsApp + Email) ────────────────────────────────
    let welcomeSent = false;
    try {
      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { name: true, phone: true, autoReplyMessage: true, autoReplyEnabled: true },
      });

      if (business?.autoReplyEnabled) {
        // If an active lead_created workflow has a WhatsApp node, the workflow
        // owns the welcome message — don't send a duplicate from here.
        const workflowSendsWelcome = await this.workflowWillSendWelcome(businessId);

        if (contact.phone && !workflowSendsWelcome) {
          const welcomeMessage =
            business.autoReplyMessage ||
            `Hi ${firstName(leadData.name || contact.name)}! 👋\n\nThank you for your inquiry${leadData.product || leadData.service ? ` about ${leadData.product || leadData.service}` : ''}.\n\nWe've received your requirement and our team will get back to you shortly.\n\nFor immediate assistance, please call us at ${business.phone || 'our office'}.\n\nBest regards,\n${business.name || 'Our Team'}`;

          const sendResult = await WhatsAppSendRouter.sendTextMessage(businessId, contact.phone, welcomeMessage, {
            contactId: contact.id,
          });
          if (sendResult.success) {
            welcomeSent = true;
            console.log(`[LeadPipeline] WhatsApp auto-reply sent via ${sendResult.channel}`);
          } else {
            console.error(`[LeadPipeline] WhatsApp auto-reply failed: ${sendResult.error}`);
          }
        } else if (contact.phone && workflowSendsWelcome) {
          console.log(`[LeadPipeline] Welcome WhatsApp handled by active lead_created workflow — skipped duplicate`);
        }

        // Email auto-reply (also gated on autoReplyEnabled)
        if (contact.email) {
          await EmailService.sendEmail(
            contact.email,
            `Thank you for your inquiry${leadData.product || leadData.service ? ` — ${leadData.product || leadData.service}` : ''}`,
            `
              <h2>Thank you for contacting us!</h2>
              <p>Dear ${firstName(leadData.name || contact.name)},</p>
              <p>We have received your inquiry${leadData.product || leadData.service ? ` about <strong>${leadData.product || leadData.service}</strong>` : ''}.</p>
              <p>Our team will review your requirement and get back to you within 24 hours.</p>
              <p>Best regards,<br/><strong>${business.name || 'Our Team'}</strong>${business.phone ? `<br/>${business.phone}` : ''}</p>
            `,
            undefined,
            undefined,
            businessId
          ).then((r) => {
            if (!r.success) console.error(`[LeadPipeline] Email auto-reply failed: ${r.error}`);
          });
        }
      }
    } catch (err: any) {
      console.error(`[LeadPipeline] Auto-reply failed (non-fatal): ${err.message}`);
    }

    // ── 7. Activity log (idempotency marker for email sync) ─────────────
    try {
      await prisma.activity.create({
        data: {
          businessId,
          contactId: contact.id,
          type: 'lead_captured',
          title: `New lead from ${sourceLabel(effectiveSource)}`,
          content: `Product: ${leadData.product || leadData.service || '-'}, Requirement: ${leadData.requirement || leadData.message || '-'}`,
          metadata: { source: effectiveSource, temperature, idempotencyKey: opts.idempotencyKey, ...leadData },
          createdBy: 'lead_capture_service',
        },
      });
    } catch (err: any) {
      console.error(`[LeadPipeline] lead_captured activity failed: ${err.message}`);
    }

    // ── 8. lead_created workflows (WhatsApp automation, tags, etc.) ─────
    try {
      await triggerLeadWorkflows(businessId, contact.id, effectiveSource, {
        ...leadData,
        contact: {
          id: contact.id,
          name: leadData.name || contact.name,
          phone: contact.phone,
          email: contact.email,
          company: contact.company,
          city: contact.city,
        },
        source: effectiveSource,
        contactId: contact.id,
        temperature,
        __welcomeSent: welcomeSent,
      });
    } catch (err: any) {
      console.error(`[LeadPipeline] Workflow trigger failed (non-fatal): ${err.message}`);
    }

    // ── 9. n8n external workflows ───────────────────────────────────────
    await this.triggerN8nWorkflow(businessId, { ...leadData, source: effectiveSource, contactId: contact.id });
  }

  /** True when an active lead_created workflow contains a WhatsApp send node. */
  private static async workflowWillSendWelcome(businessId: string): Promise<boolean> {
    try {
      const workflows = await prisma.workflow.findMany({
        where: { businessId, triggerType: 'lead_created', isActive: true },
        select: { nodes: true },
      });
      return workflows.some((w: any) =>
        Array.isArray(w.nodes) &&
        w.nodes.some((n: any) => {
          const t = n?.data?.nodeType || n?.type || n?.data?.type;
          return t === 'send_whatsapp' || t === 'send_message';
        })
      );
    } catch {
      return false;
    }
  }

  /**
   * Capture lead from IndiaMART
   */
  static async captureIndiaMARTLead(
    businessId: string,
    leadData: {
      name: string;
      phone: string;
      email?: string;
      company?: string;
      product?: string;
      requirement?: string;
      city?: string;
      state?: string;
    },
    idempotencyKey?: string,
    opts: CapturePipelineOptions = {}
  ): Promise<any> {
    // Idempotency: check if this lead was recently captured (within last 5 minutes)
    if (idempotencyKey) {
      const recent = await prisma.activity.findFirst({
        where: {
          businessId,
          type: 'lead_captured',
          metadata: { path: ['idempotencyKey'], equals: idempotencyKey },
          createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) },
        },
      });
      if (recent) {
        console.log(`[LeadCapture] Duplicate IndiaMART lead ignored: ${idempotencyKey}`);
        return { success: true, duplicate: true };
      }
    }

    // Create or update contact
    const contact = await this.upsertContact(businessId, {
      name: leadData.name,
      phone: leadData.phone,
      email: leadData.email,
      company: leadData.company,
      source: opts.source || 'indiamart',
      tags: opts.tags || ['IndiaMART', 'Lead'],
      city: leadData.city,
      state: leadData.state,
      metadata: {
        product: leadData.product,
        requirement: leadData.requirement,
        city: leadData.city,
        state: leadData.state,
        capturedAt: new Date().toISOString(),
      },
    });

    await this.runLeadPipeline(businessId, contact, opts.source || 'indiamart', leadData, {
      ...opts,
      idempotencyKey,
    });

    return contact;
  }

  /**
   * Capture lead from JustDial
   */
  static async captureJustDialLead(
    businessId: string,
    leadData: {
      name: string;
      phone: string;
      email?: string;
      service?: string;
      location?: string;
      message?: string;
    }
  ): Promise<any> {
    const contact = await this.upsertContact(businessId, {
      name: leadData.name,
      phone: leadData.phone,
      email: leadData.email,
      source: 'justdial',
      tags: ['JustDial', 'Lead'],
      city: leadData.location,
      metadata: {
        service: leadData.service,
        location: leadData.location,
        message: leadData.message,
        capturedAt: new Date().toISOString(),
      },
    });

    await this.runLeadPipeline(businessId, contact, 'justdial', leadData);

    return contact;
  }

  /**
   * Capture lead from Facebook Ads
   */
  static async captureFacebookLead(
    businessId: string,
    leadData: {
      name: string;
      phone?: string;
      email?: string;
      formId?: string;
      adId?: string;
      campaignId?: string;
      customFields?: any;
    }
  ): Promise<any> {
    const contact = await this.upsertContact(businessId, {
      name: leadData.name,
      phone: leadData.phone,
      email: leadData.email,
      source: 'facebook_ads',
      tags: ['Facebook', 'Lead', 'Paid Ad'],
      metadata: {
        formId: leadData.formId,
        adId: leadData.adId,
        campaignId: leadData.campaignId,
        customFields: leadData.customFields,
        capturedAt: new Date().toISOString(),
      },
    });

    await this.runLeadPipeline(businessId, contact, 'facebook_ads', leadData);

    return contact;
  }

  /**
   * Capture lead from Instagram Ads
   */
  static async captureInstagramLead(
    businessId: string,
    leadData: {
      name: string;
      phone?: string;
      email?: string;
      username?: string;
      formId?: string;
      adId?: string;
    }
  ): Promise<any> {
    const contact = await this.upsertContact(businessId, {
      name: leadData.name,
      phone: leadData.phone,
      email: leadData.email,
      source: 'instagram_ads',
      tags: ['Instagram', 'Lead', 'Paid Ad'],
      metadata: {
        username: leadData.username,
        formId: leadData.formId,
        adId: leadData.adId,
        capturedAt: new Date().toISOString(),
      },
    });

    await this.runLeadPipeline(businessId, contact, 'instagram_ads', leadData);

    return contact;
  }

  /**
   * Upsert contact (create or update)
   */
  static async upsertContact(
    businessId: string,
    data: {
      name?: string;
      phone?: string;
      email?: string;
      company?: string;
      city?: string;
      state?: string;
      source: string;
      tags: string[];
      metadata?: any;
    }
  ): Promise<any> {
    // Try to find existing contact by phone or email
    let contact = null;

    if (data.phone) {
      contact = await prisma.contact.findUnique({
        where: {
          businessId_phone: {
            phone: data.phone,
            businessId,
          },
        },
      });
    }

    if (!contact && data.email) {
      contact = await prisma.contact.findFirst({
        where: {
          email: data.email,
          businessId,
        },
      });
    }

    if (contact) {
      // Update existing contact
      const existingTags = contact.tags || [];
      const newTags = [...new Set([...existingTags, ...data.tags])];

      return prisma.contact.update({
        where: { id: contact.id },
        data: {
          name: data.name || contact.name,
          phone: data.phone || contact.phone,
          email: data.email || contact.email,
          company: data.company || contact.company,
          city: data.city || contact.city,
          state: data.state || contact.state,
          tags: newTags,
          source: data.source,
          lastActivity: new Date(),
          metadata: {
            ...(contact.metadata as any),
            ...data.metadata,
          },
        },
      });
    }

    // Create new contact.
    // phone/email must be null (not '') when absent — the schema has
    // @@unique([businessId, phone]) and @@unique([businessId, email]), and
    // Postgres treats '' as a real value, so a second phone-only lead would
    // collide on the empty string. NULL is exempt from unique constraints.
    return prisma.contact.create({
      data: {
        businessId,
        name: data.name || '',
        phone: data.phone || null,
        email: data.email || null,
        company: data.company,
        city: data.city,
        state: data.state,
        source: data.source,
        tags: data.tags,
        lastActivity: new Date(),
        metadata: data.metadata,
        whatsappOptIn: true,
        emailOptIn: !!data.email,
      },
    });
  }

  /**
   * Setup webhook for IndiaMART
   */
  static async setupIndiaMARTWebhook(
    businessId: string,
    webhookUrl: string
  ): Promise<string> {
    // Return webhook URL for IndiaMART to POST to
    return `${process.env.BASE_URL || 'http://localhost:4000'}/api/leads/indiamart/${businessId}`;
  }

  /**
   * Setup Facebook Lead Ads webhook
   */
  static async setupFacebookWebhook(
    businessId: string
  ): Promise<string> {
    return `${process.env.BASE_URL || 'http://localhost:4000'}/api/leads/facebook/${businessId}`;
  }

  /**
   * Auto-assign lead to sales rep
   */
  static async autoAssignLead(
    businessId: string,
    contactId: string,
    rules: {
      roundRobin?: boolean;
      byLocation?: boolean;
      byProduct?: boolean;
    } = {}
  ): Promise<string | null> {
    // Get team members — OWNER included (single-user accounts are OWNER-only)
    const users = await prisma.user.findMany({
      where: { businessId, role: { in: ['OWNER', 'ADMIN', 'MEMBER'] } },
      orderBy: { createdAt: 'asc' },
    });

    if (users.length === 0) return null;

    // Round robin assignment (simplified)
    if (rules.roundRobin) {
      const recentAssignments = await prisma.activity.findMany({
        where: { businessId, type: 'lead_assigned' },
        orderBy: { createdAt: 'desc' },
        take: 1,
      });

      const lastAssignedUserId = recentAssignments[0]?.createdBy;
      const lastIndex = users.findIndex((u) => u.id === lastAssignedUserId);
      const nextUser = users[(lastIndex + 1) % users.length];

      return nextUser.id;
    }

    // Default: assign to first admin
    return users[0].id;
  }

  /**
   * Trigger n8n workflow for new lead
   */
  static async triggerN8nWorkflow(businessId: string, leadData: any): Promise<void> {
    try {
      const n8nUrl = process.env.N8N_URL;
      if (!n8nUrl) return; // n8n not configured

      // Find active automation rules that trigger on lead capture
      const rules = await prisma.chatbotFlow.findMany({
        where: {
          businessId,
          isActive: true,
          trigger: 'new_lead',
        },
      });

      for (const rule of rules) {
        if ((rule as any).n8nWorkflowId) {
          try {
            await axios.post(`${n8nUrl}/webhook/${(rule as any).n8nWorkflowId}`, {
              event: 'new_lead',
              businessId,
              lead: leadData,
              timestamp: new Date().toISOString(),
            }, { timeout: 10000 });
            console.log(`[N8N] Triggered workflow ${(rule as any).n8nWorkflowId} for lead`);
          } catch (e: any) {
            console.error(`[N8N] Failed to trigger workflow:`, e.message);
          }
        }
      }
    } catch (error: any) {
      console.error(`[N8N] Error triggering workflows:`, error.message);
    }
  }
}

export default LeadCaptureService;
