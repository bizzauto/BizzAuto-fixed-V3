import { prisma } from '../db.js';
import { triggerWorkflows } from './workflow-execution.service.js';
import { WhatsAppSendRouter } from './whatsapp-send-router.service.js';

const autoReplyRateMap = new Map<string, number[]>();

interface AutoReplyResult {
  replied: boolean;
  response?: string;
  channel?: string;
  error?: string;
  workflowTriggered?: boolean;
}

// Main entry: handle incoming message with AI auto-reply + workflow triggers
export async function handleIncomingMessage(
  businessId: string,
  senderPhone: string,
  messageText: string,
  messageId?: string,
  metadata?: Record<string, any>
): Promise<AutoReplyResult> {
  const result: AutoReplyResult = { replied: false, workflowTriggered: false };

  if (metadata?.autoReply) {
    return result;
  }

  const rateKey = `${businessId}:${senderPhone}`;
  const now = Date.now();
  const recentReplies = autoReplyRateMap.get(rateKey) || [];
  const recentHour = recentReplies.filter((t) => now - t < 3600000);
  if (recentHour.length >= 5) {
    result.error = 'Auto-reply rate limit exceeded for this contact';
    return result;
  }

  try {
    // Find or create contact
    const normalizedPhone = senderPhone.replace(/\D/g, '');
    let contact = await prisma.contact.findFirst({
      where: {
        businessId,
        phone: { contains: normalizedPhone.slice(-10) },
      },
    });

    if (!contact) {
      contact = await prisma.contact.create({
        data: {
          businessId,
          phone: senderPhone,
          name: `Customer ${normalizedPhone.slice(-4)}`,
          source: 'whatsapp',
          status: 'lead',
          tags: ['auto-captured'],
        },
      });
    }

    // Store inbound message (webhook may already have persisted it with full media metadata)
    if (!metadata?.skipInboundSave) {
      if (messageId) {
        const existing = await prisma.message.findFirst({
          where: { businessId, waMessageId: messageId },
          select: { id: true },
        });
        if (!existing) {
          await prisma.message.create({
            data: {
              businessId,
              contactId: contact.id,
              direction: 'inbound',
              type: 'text',
              content: messageText,
              status: 'received',
              waMessageId: messageId,
              metadata: { phone: senderPhone },
            },
          });
        }
      } else {
        await prisma.message.create({
          data: {
            businessId,
            contactId: contact.id,
            direction: 'inbound',
            type: 'text',
            content: messageText,
            status: 'received',
            metadata: { phone: senderPhone },
          },
        });
      }
    }

    // Update contact activity
    await prisma.contact.update({
      where: { id: contact.id },
      data: { lastMessageAt: new Date(), lastActivity: new Date() },
    });

    // 1. Load automation settings + business config
    const autopilot = await prisma.autopilotSettings.findFirst({
      where: { businessId },
    });

    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: {
        autoReplyEnabled: true,
        autoReplyMessage: true,
        businessHours: true,
        timezone: true,
        name: true,
      },
    });

    const normalizedText = (messageText || '').trim().toLowerCase();

    // 2. Check keyword-based auto-replies first.
    // NOTE: AutoReply.keyword is a plain String column (not JSON), so fetch active
    // rules and match in JS using the rule's matchType.
    const autoReplyRules = await prisma.autoReply.findMany({
      where: { businessId, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    const keywordReply = autoReplyRules.find((rule) => {
      const keyword = (rule.keyword || '').trim().toLowerCase();
      if (!keyword) return false;
      const matchType = (rule.matchType || 'exact').toLowerCase();
      if (matchType === 'contains') return normalizedText.includes(keyword);
      if (matchType === 'startswith' || matchType === 'starts_with') return normalizedText.startsWith(keyword);
      return normalizedText === keyword;
    });

    const sendReply = async (replyType: string, replyText: string) => {
      const sent = await sendAutoReply(businessId, senderPhone, replyText, contact.id);
      result.replied = sent.success;
      result.response = replyText;
      result.channel = replyType;
      if (sent.success) {
        console.log(`[AutoReply] Sent ${replyType} reply via ${sent.channel || 'unknown'} for business ${businessId}`);
      } else {
        result.error = sent.error || `Failed to send ${replyType} reply`;
        console.error(`[AutoReply] Failed to send ${replyType} reply for business ${businessId}: ${result.error}`);
      }
      return sent;
    };

    if (keywordReply) {
      await sendReply('keyword', keywordReply.response);
    } else {
      // 3. Check business hours (AutopilotSettings.businessHoursOnly OR Business.businessHours.enabled)
      const businessHours = (business?.businessHours && typeof business.businessHours === 'object')
        ? (business.businessHours as any)
        : null;
      const businessHoursEnabled = autopilot?.businessHoursOnly === true || businessHours?.enabled === true;
      const outsideBusinessHours = businessHoursEnabled
        ? isOutsideBusinessHours(businessHours, business?.timezone)
        : false;

      if (outsideBusinessHours) {
        // Outside business hours — send away/after-hours response when configured
        const awayMessage = (typeof businessHours?.awayMessage === 'string' && businessHours.awayMessage.trim())
          ? businessHours.awayMessage
          : autopilot?.welcomeMessage
            ? `Thanks for reaching out! Our business hours are 9 AM - 6 PM. We'll get back to you soon.\n\n${autopilot.welcomeMessage}`
            : null;
        if (awayMessage) {
          await sendReply('after_hours', awayMessage);
        }
      } else {
        // 4. AI auto-reply only when explicitly enabled for the business
        const aiEnabled = autopilot?.aiEnabled === true && business?.autoReplyEnabled === true;
        if (aiEnabled) {
          const aiResponse = await generateAIResponse(businessId, contact, messageText, autopilot);
          if (aiResponse) {
            await sendReply('ai', aiResponse);
          }
        }

        // 5. Static auto-reply: primary when AI is off, fallback when AI returns nothing
        if (!result.response && business?.autoReplyEnabled && business?.autoReplyMessage) {
          const reply = business.autoReplyMessage
            .replace(/{{name}}/g, contact.name || 'Customer')
            .replace(/{{business}}/g, business.name || 'Business');
          await sendReply('static', reply);
        }
      }
    }

    // 6. Trigger workflows
    try {
      const conversationHistory = await prisma.message.findMany({
        where: { contactId: contact.id, businessId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { direction: true, content: true, createdAt: true },
      });

      const triggerData = {
        contact: {
          id: contact.id,
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          source: contact.source,
          tags: contact.tags,
        },
        message: messageText,
        phone: senderPhone,
        contactId: contact.id,
        messageId,
        conversationHistory: conversationHistory.reverse().map((m) => ({
          role: m.direction === 'inbound' ? 'user' : 'assistant',
          content: m.content || '',
        })),
      };

      const workflowResults = await triggerWorkflows(businessId, 'message_received', triggerData);
      result.workflowTriggered = workflowResults.length > 0;
    } catch (err: any) {
      console.error('[AutoReply] Workflow trigger failed:', err.message);
    }

    if (result.replied) {
      const timestamps = autoReplyRateMap.get(rateKey) || [];
      timestamps.push(Date.now());
      autoReplyRateMap.set(rateKey, timestamps.filter((t) => Date.now() - t < 3600000));
    }

    return result;
  } catch (err: any) {
    console.error('[AutoReply] Error:', err.message);
    result.error = err.message;
    return result;
  }
}

// Generate AI response using the business's AI service
async function generateAIResponse(
  businessId: string,
  contact: any,
  messageText: string,
  autopilot: any
): Promise<string | null> {
  try {
    const { AIService } = await import('./ai.service.js');
    const { hasActiveProviderKey } = await import('./ai-provider.service.js');

    // BYOK keys don't consume platform credits. Only spend credits on the platform path.
    if (!(await hasActiveProviderKey(businessId))) {
      const hasCredits = await AIService.checkCredits(businessId);
      if (!hasCredits) {
        return 'Thank you for your message. Our team will get back to you shortly.';
      }
      await AIService.useCredit(businessId, 1);
    }

    const business = await prisma.business.findUnique({ where: { id: businessId } });
    const tone = autopilot?.aiTone || 'professional';
    const language = autopilot?.aiLanguage || 'english';

    const systemPrompt =
      `You are a ${tone} customer service representative for ${business?.name || 'this business'}. ` +
      `Reply in ${language}. ` +
      `Keep your response under 250 characters (WhatsApp friendly). ` +
      `Do NOT use markdown formatting. Be helpful, concise, and natural. ` +
      `If you don't know something, say you'll connect them with the team.`;

    // Get recent conversation context
    const recentMessages = await prisma.message.findMany({
      where: { contactId: contact.id, businessId },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: { direction: true, content: true },
    });

    const conversationContext = recentMessages.reverse().map((m) => ({
      role: (m.direction === 'inbound' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: m.content || '',
    }));

    const messages = [
      { role: 'system' as const, content: systemPrompt },
      ...conversationContext.slice(0, -1), // exclude current message
      { role: 'user' as const, content: messageText },
    ];

    const response = await AIService.generateTextForBusiness(businessId, messages, { maxTokens: 300 });
    return response;
  } catch (err: any) {
    console.error('[AutoReply] AI generation failed:', err.message);
    return null;
  }
}

// Check whether the current time falls outside the configured business hours
function isOutsideBusinessHours(businessHours: any, timezone?: string | null): boolean {
  const parseTime = (value: any, fallback: number): number => {
    if (typeof value !== 'string') return fallback;
    const match = value.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return fallback;
    return Math.min(23, parseInt(match[1], 10)) * 60 + Math.min(59, parseInt(match[2], 10));
  };
  const start = parseTime(businessHours?.start, 9 * 60);
  const end = parseTime(businessHours?.end, 18 * 60);
  if (start === end) return false; // 24-hour schedule

  let minutes = new Date().getHours() * 60 + new Date().getMinutes();
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(new Date());
      const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN) % 24;
      const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
      if (!Number.isNaN(hour) && !Number.isNaN(minute)) minutes = hour * 60 + minute;
    } catch {
      // Fall back to server local time on invalid timezone
    }
  }

  if (start < end) return minutes < start || minutes >= end;
  return minutes < start && minutes >= end; // overnight schedule
}

// Send auto-reply via WhatsApp
async function sendAutoReply(
  businessId: string,
  to: string,
  message: string,
  contactId: string
): Promise<{ success: boolean; channel?: string; error?: string }> {
  try {
    const result = await WhatsAppSendRouter.sendTextMessage(businessId, to, message, { messageId: contactId });
    if (!result.success) {
      console.error(`[AutoReply] Send failed: ${result.error || 'unknown error'}`);
    }
    return { success: result.success, channel: result.channel, error: result.error };
  } catch (err: any) {
    console.error('[AutoReply] Send failed:', err.message);
    return { success: false, error: err.message };
  }
}

// Handle lead capture events — trigger workflows + optional auto-reply
export async function handleLeadCapture(
  businessId: string,
  contactId: string,
  source: string,
  leadData: Record<string, any>
): Promise<void> {
  try {
    // Load the full contact + business so workflow nodes can interpolate
    // {{contact.*}} and {{business.*}} correctly.
    const [contact, business] = await Promise.all([
      prisma.contact.findUnique({ where: { id: contactId } }),
      prisma.business.findUnique({
        where: { id: businessId },
        select: { name: true, phone: true, autoReplyEnabled: true },
      }),
    ]);

    const contactVars = contact
      ? {
          id: contact.id,
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          company: contact.company,
          city: contact.city,
          source: contact.source,
          tags: contact.tags,
          ...(contact.metadata as any),
        }
      : leadData;

    // Trigger lead_created workflows
    await triggerWorkflows(businessId, 'lead_created', {
      ...leadData,
      contact: contactVars,
      contactId,
      source,
      business,
    });

    // Send welcome message if phone available and auto-reply is enabled.
    // Skip when the pipeline already sent one, or when an active lead_created
    // workflow owns the welcome message (prevents duplicate greetings).
    const autopilot = await prisma.autopilotSettings.findFirst({ where: { businessId } });
    if (
      !leadData.__welcomeSent &&
      autopilot?.welcomeMessage &&
      leadData.phone &&
      business?.autoReplyEnabled
    ) {
      const workflows = await prisma.workflow.findMany({
        where: { businessId, triggerType: 'lead_created', isActive: true },
        select: { nodes: true },
      });
      const workflowSendsWelcome = workflows.some((w: any) =>
        Array.isArray(w.nodes) &&
        w.nodes.some((n: any) => {
          const t = n?.data?.nodeType || n?.type || n?.data?.type;
          return t === 'send_whatsapp' || t === 'send_message';
        })
      );

      if (!workflowSendsWelcome) {
        const welcomeMsg = autopilot.welcomeMessage
          .replace(/{{name}}/g, leadData.name || 'there')
          .replace(/{{business}}/g, business.name || '');

        const sent = await sendAutoReply(businessId, leadData.phone, welcomeMsg, contactId);
        if (sent.success) {
          console.log(`[LeadCapture] Welcome WhatsApp sent via ${sent.channel || 'unknown'} for ${source}`);
        } else {
          console.error(`[LeadCapture] Welcome WhatsApp failed for ${source}: ${sent.error || 'unknown error'}`);
        }
      }
    }
  } catch (err: any) {
    console.error('[LeadCapture] Workflow trigger failed:', err.message);
  }
}
