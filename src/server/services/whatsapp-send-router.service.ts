import { prisma } from '../db.js';
import { decrypt } from '../utils/auth.js';
import axios from 'axios';
import { EvolutionApiService } from './evolution.service.js';

const WHATSAPP_API_BASE = 'https://graph.facebook.com/v18.0';

export interface WhatsAppChannel {
  channel: 'meta' | 'evolution' | null;
  businessId: string;
  phoneNumberId?: string;
  instanceName?: string;
  baseUrl?: string;
  accessToken?: string;
  apiKey?: string;
}

export interface SendMessageResult {
  success: boolean;
  messageId?: string;
  channel: string;
  error?: string;
}

export interface ChannelResolution {
  channel: 'meta' | 'evolution' | null;
  reason: string;
}

export interface SendOptions {
  /** Legacy alias for contactId (callers historically passed contact.id here) */
  messageId?: string;
  contactId?: string;
  useProxy?: boolean;
}

/**
 * WhatsApp Send Router
 *
 * Centralized router for all outbound WhatsApp messages.
 * Prefers Meta Cloud API if configured, falls back to Evolution API.
 * All user-facing sends MUST go through this service.
 */
export class WhatsAppSendRouter {
  private static channelCache = new Map<string, { channel: WhatsAppChannel; resolvedAt: number }>();
  private static CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  /**
   * Resolve all configured channels for a business (bypasses cache).
   * Priority: Meta Cloud API > Evolution API integration > Evolution env fallback.
   */
  private static async getAvailableChannels(businessId: string): Promise<Array<{ channel: WhatsAppChannel; reason: string }>> {
    const available: Array<{ channel: WhatsAppChannel; reason: string }> = [];

    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: {
        waPhoneNumberId: true,
        waAccessToken: true,
        waPhoneNumber: true,
      }
    });

    if (business?.waPhoneNumberId && business?.waAccessToken) {
      available.push({
        channel: {
          channel: 'meta',
          businessId,
          phoneNumberId: business.waPhoneNumberId,
          accessToken: decrypt(business.waAccessToken!),
        },
        reason: 'meta_configured',
      });
    }

    try {
      const integration = await prisma.integration.findFirst({
        where: { businessId, type: 'evolution_api', isActive: true },
      });

      if (integration) {
        const config = integration.config as any;
        if (config?.baseUrl && config?.apiKey && config?.instanceName) {
          available.push({
            channel: {
              channel: 'evolution',
              businessId,
              baseUrl: config.baseUrl,
              apiKey: config.apiKey,
              instanceName: config.instanceName,
            },
            reason: 'evolution_configured',
          });
        }
      }
    } catch (error) {
      console.error('[WhatsAppSendRouter] Error checking Evolution config:', error);
    }

    if (!available.some(a => a.channel.channel === 'evolution') &&
        process.env.EVOLUTION_API_URL && process.env.EVOLUTION_API_KEY) {
      available.push({
        channel: {
          channel: 'evolution',
          businessId,
          baseUrl: process.env.EVOLUTION_API_URL,
          apiKey: process.env.EVOLUTION_API_KEY,
          instanceName: process.env.EVOLUTION_INSTANCE_NAME || `biz_${businessId.slice(-8)}`,
        },
        reason: 'evolution_env_fallback',
      });
    }

    return available;
  }

  /**
   * Resolve the best available WhatsApp channel for a business
   * Priority: Meta Cloud API (if waPhoneNumberId + waAccessToken set) > Evolution API (if integration exists) > null
   */
  static async resolveChannel(businessId: string): Promise<ChannelResolution> {
    const cached = this.channelCache.get(businessId);
    if (cached && Date.now() - cached.resolvedAt < this.CACHE_TTL) {
      return {
        channel: cached.channel.channel,
        reason: 'cached'
      };
    }

    const available = await this.getAvailableChannels(businessId);
    if (available.length === 0) {
      return { channel: null, reason: 'no_channel_configured' };
    }

    this.channelCache.set(businessId, { channel: available[0].channel, resolvedAt: Date.now() });
    return { channel: available[0].channel.channel, reason: available[0].reason };
  }

  /**
   * Send text message via the best available channel, falling back to the other
   * configured channel when the primary send fails.
   */
  static async sendTextMessage(
    businessId: string,
    to: string,
    message: string,
    options: SendOptions = {}
  ): Promise<SendMessageResult> {
    const available = await this.getAvailableChannels(businessId);

    if (available.length === 0) {
      const error = 'No WhatsApp channel configured for this business';
      console.error(`[WhatsAppSendRouter] ${error} for business ${businessId}`);
      return { success: false, channel: 'none', error };
    }

    let lastError: any;
    for (const entry of available) {
      try {
        if (entry.channel.channel === 'meta') {
          return await this.sendViaMeta(entry.channel, businessId, to, message, options);
        }
        return await this.sendViaEvolution(businessId, to, message);
      } catch (error: any) {
        lastError = error;
        console.error(`[WhatsAppSendRouter] Send failed via ${entry.channel.channel}:`, error.message);
      }
    }

    return {
      success: false,
      channel: available[0].channel.channel || 'none',
      error: lastError?.response?.data?.error?.message || lastError?.message || 'Failed to send message',
    };
  }

  /**
   * Send via Meta Cloud API
   */
  private static async sendViaMeta(
    channel: WhatsAppChannel,
    businessId: string,
    to: string,
    message: string,
    options: SendOptions
  ): Promise<SendMessageResult> {
    if (!channel.phoneNumberId || !channel.accessToken) {
      throw new Error('Meta channel not properly configured');
    }

    const url = `${WHATSAPP_API_BASE}/${channel.phoneNumberId}/messages`;
    const payload = {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: message },
    };

    const config: any = {
      headers: {
        Authorization: `Bearer ${channel.accessToken}`,
        'Content-Type': 'application/json',
      },
    };

    if (options.useProxy) {
      const proxy = await this.getAvailableProxy(businessId);
      if (proxy) {
        const { HttpsProxyAgent } = await import('https-proxy-agent');
        config.httpsAgent = new HttpsProxyAgent(proxy.url);
      }
    }

    const response = await axios.post(url, payload, config);

    // Save message to database
    await prisma.message.create({
      data: {
        businessId,
        contactId: options.contactId ?? options.messageId,
        direction: 'outbound',
        type: 'text',
        content: message,
        waMessageId: response.data.messages?.[0]?.id,
        status: 'sent',
      },
    });

    // Update business stats
    await prisma.business.update({
      where: { id: businessId },
      data: { totalMessages: { increment: 1 } },
    });

    return {
      success: true,
      messageId: response.data.messages?.[0]?.id,
      channel: 'meta',
    };
  }

  /**
   * Send via Evolution API
   */
  private static async sendViaEvolution(
    businessId: string,
    to: string,
    message: string
  ): Promise<SendMessageResult> {
    const result = await EvolutionApiService.sendText(businessId, to, message);
    
    return {
      success: true,
      messageId: result.data?.key?.id,
      channel: 'evolution',
    };
  }

  /**
   * Send template message via the best available channel
   */
  static async sendTemplate(
    businessId: string,
    to: string,
    templateName: string,
    language: string = 'en',
    variables: any[] = [],
    options: SendOptions & { components?: any[] } = {}
  ): Promise<SendMessageResult> {
    const available = await this.getAvailableChannels(businessId);

    if (available.length === 0) {
      const error = 'No WhatsApp channel configured for this business';
      return { success: false, channel: 'none', error };
    }

    let lastError: any;
    for (const entry of available) {
      try {
        if (entry.channel.channel === 'meta') {
          return await this.sendTemplateViaMeta(
            entry.channel, businessId, to, templateName, language, variables, options
          );
        }
        return await this.sendTemplateViaEvolution(businessId, to, templateName, language, variables, options.components);
      } catch (error: any) {
        lastError = error;
        console.error(`[WhatsAppSendRouter] Template send failed via ${entry.channel.channel}:`, error.message);
      }
    }

    return {
      success: false,
      channel: available[0].channel.channel || 'none',
      error: lastError?.response?.data?.error?.message || lastError?.message || 'Failed to send template',
    };
  }

  /**
   * Send template via Meta Cloud API
   */
  private static async sendTemplateViaMeta(
    channel: WhatsAppChannel,
    businessId: string,
    to: string,
    templateName: string,
    language: string,
    variables: any[],
    options: SendOptions & { components?: any[] }
  ): Promise<SendMessageResult> {
    if (!channel.phoneNumberId || !channel.accessToken) {
      throw new Error('Meta channel not properly configured');
    }

    const url = `${WHATSAPP_API_BASE}/${channel.phoneNumberId}/messages`;
    const payload: any = {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: language },
        components: options.components || [],
      },
    };

    if (variables.length > 0 && !options.components) {
      payload.template.components.push({
        type: 'body',
        parameters: variables.map((v) => ({ type: 'text', text: v })),
      });
    }

    const config: any = {
      headers: {
        Authorization: `Bearer ${channel.accessToken}`,
        'Content-Type': 'application/json',
      },
    };

    if (options.useProxy) {
      const proxy = await this.getAvailableProxy(businessId);
      if (proxy) {
        const { HttpsProxyAgent } = await import('https-proxy-agent');
        config.httpsAgent = new HttpsProxyAgent(proxy.url);
      }
    }

    const response = await axios.post(url, payload, config);

    await prisma.message.create({
      data: {
        businessId,
        direction: 'outbound',
        type: 'template',
        content: `Template: ${templateName}`,
        waMessageId: response.data.messages?.[0]?.id,
        status: 'sent',
      },
    });

    await prisma.business.update({
      where: { id: businessId },
      data: { totalMessages: { increment: 1 } },
    });

    return {
      success: true,
      messageId: response.data.messages?.[0]?.id,
      channel: 'meta',
    };
  }

  /**
   * Send template via Evolution API
   */
  private static async sendTemplateViaEvolution(
    businessId: string,
    to: string,
    templateName: string,
    language: string,
    variables: any[],
    components?: any[]
  ): Promise<SendMessageResult> {
    const config = await EvolutionApiService['getConfig'](businessId);
    const formattedNumber = EvolutionApiService['formatPhone'](to);

    // Evolution API v2 uses `name` (not `templateName`) for registered Meta templates
    const response = await axios.post(
      `${config.baseUrl}/message/sendTemplate/${config.instanceName}`,
      {
        number: formattedNumber,
        name: templateName,
        language,
        components: components || (variables.length > 0 ? [{
          type: 'body',
          parameters: variables.map(v => ({ type: 'text', text: v }))
        }] : []),
      },
      { headers: { apikey: config.apiKey }, timeout: 15000 }
    );

    await prisma.message.create({
      data: {
        businessId,
        direction: 'outbound',
        type: 'template',
        content: `Template: ${templateName}`,
        waMessageId: response.data?.key?.id,
        status: 'sent',
      },
    });
    await prisma.business.update({
      where: { id: businessId },
      data: { totalMessages: { increment: 1 } },
    });

    return {
      success: true,
      messageId: response.data?.key?.id,
      channel: 'evolution',
    };
  }

  /**
   * Send media message via the best available channel
   */
  static async sendMedia(
    businessId: string,
    to: string,
    mediaUrl: string,
    mediaType: 'image' | 'video' | 'document' | 'audio',
    caption?: string,
    options: { delay?: number } = {}
  ): Promise<SendMessageResult> {
    const available = await this.getAvailableChannels(businessId);

    if (available.length === 0) {
      const error = 'No WhatsApp channel configured for this business';
      return { success: false, channel: 'none', error };
    }

    let lastError: any;
    for (const entry of available) {
      try {
        if (entry.channel.channel === 'meta') {
          return await this.sendMediaViaMeta(entry.channel, businessId, to, mediaUrl, mediaType, caption, options);
        }
        return await this.sendMediaViaEvolution(businessId, to, mediaUrl, mediaType, caption, options);
      } catch (error: any) {
        lastError = error;
        console.error(`[WhatsAppSendRouter] Media send failed via ${entry.channel.channel}:`, error.message);
      }
    }

    return {
      success: false,
      channel: available[0].channel.channel || 'none',
      error: lastError?.response?.data?.error?.message || lastError?.message || 'Failed to send media',
    };
  }

  /**
   * Send media via Meta Cloud API
   */
  private static async sendMediaViaMeta(
    channel: WhatsAppChannel,
    businessId: string,
    to: string,
    mediaUrl: string,
    mediaType: 'image' | 'video' | 'document' | 'audio',
    caption?: string,
    options: { delay?: number } = {}
  ): Promise<SendMessageResult> {
    if (!channel.phoneNumberId || !channel.accessToken) {
      throw new Error('Meta channel not properly configured');
    }

    const url = `${WHATSAPP_API_BASE}/${channel.phoneNumberId}/messages`;
    
    // Meta uses different field names for media types
    const mediaTypeMap: Record<string, string> = {
      image: 'image',
      video: 'video',
      document: 'document',
      audio: 'audio',
    };

    const payload: any = {
      messaging_product: 'whatsapp',
      to,
      type: mediaTypeMap[mediaType],
      [mediaTypeMap[mediaType]]: { link: mediaUrl },
    };

    if (caption && (mediaType === 'image' || mediaType === 'video' || mediaType === 'document')) {
      payload[mediaTypeMap[mediaType]].caption = caption;
    }

    const config = {
      headers: {
        Authorization: `Bearer ${channel.accessToken}`,
        'Content-Type': 'application/json',
      },
    };

    const response = await axios.post(url, payload, config);

    await prisma.message.create({
      data: {
        businessId,
        direction: 'outbound',
        type: mediaType,
        content: caption || `Media: ${mediaType}`,
        waMessageId: response.data.messages?.[0]?.id,
        status: 'sent',
      },
    });

    await prisma.business.update({
      where: { id: businessId },
      data: { totalMessages: { increment: 1 } },
    });

    return {
      success: true,
      messageId: response.data.messages?.[0]?.id,
      channel: 'meta',
    };
  }

  /**
   * Send media via Evolution API
   */
  private static async sendMediaViaEvolution(
    businessId: string,
    to: string,
    mediaUrl: string,
    mediaType: 'image' | 'video' | 'document' | 'audio',
    caption?: string,
    options: { delay?: number } = {}
  ): Promise<SendMessageResult> {
    const result = await EvolutionApiService.sendMedia(businessId, to, mediaUrl, mediaType, caption, options);
    
    return {
      success: true,
      messageId: result.data?.key?.id,
      channel: 'evolution',
    };
  }

  /**
   * Get available proxy for business (placeholder - implement as needed)
   */
  private static async getAvailableProxy(businessId: string): Promise<{ url: string } | null> {
    // Implementation depends on your proxy setup
    // Return proxy configuration if available
    return null;
  }

  /**
   * Clear channel cache for a business (call when config changes)
   */
  static clearCache(businessId: string): void {
    this.channelCache.delete(businessId);
  }

  /**
   * Check if business has any WhatsApp channel configured
   */
  static async hasChannel(businessId: string): Promise<boolean> {
    const resolution = await this.resolveChannel(businessId);
    return resolution.channel !== null;
  }

  /**
   * Get current channel info for a business (for status/debugging)
   */
  static async getChannelInfo(businessId: string): Promise<ChannelResolution & { metaConfigured: boolean; evolutionConfigured: boolean }> {
    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: { waPhoneNumberId: true, waAccessToken: true },
    });

    const integration = await prisma.integration.findFirst({
      where: { businessId, type: 'evolution_api', isActive: true },
    });

    const resolution = await this.resolveChannel(businessId);
    const integrationConfigured = !!(integration?.config &&
      (integration.config as any).baseUrl &&
      (integration.config as any).apiKey &&
      (integration.config as any).instanceName);
    const envConfigured = !!(process.env.EVOLUTION_API_URL && process.env.EVOLUTION_API_KEY);

    return {
      ...resolution,
      metaConfigured: !!(business?.waPhoneNumberId && business?.waAccessToken),
      evolutionConfigured: integrationConfigured || envConfigured,
    };
  }
}