import { prisma } from '../db.js';
import { decrypt } from '../utils/auth.js';
import axios from 'axios';
import { EvolutionApiService } from './evolution.service.js';
import { UnofficialWhatsAppService } from './unofficial-whatsapp.service.js';

const WHATSAPP_API_BASE = 'https://graph.facebook.com/v18.0';

export interface WhatsAppChannel {
  channel: 'meta' | 'evolution' | 'unofficial' | null;
  businessId: string;
  phoneNumberId?: string;
  instanceName?: string;
  baseUrl?: string;
  accessToken?: string;
  apiKey?: string;
  provider?: string;  // For unofficial gateway
}

export interface SendMessageResult {
  success: boolean;
  messageId?: string;
  channel: string;
  error?: string;
}

export interface ChannelResolution {
  channel: 'meta' | 'evolution' | 'unofficial' | null;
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
   * Respects whatsappConnectionMode preference set by user
   * Fallback: Meta > Evolution > Unofficial
   */
  private static async getAvailableChannels(businessId: string): Promise<Array<{ channel: WhatsAppChannel; reason: string }>> {
    const available: Array<{ channel: WhatsAppChannel; reason: string }> = [];

    // Get business config including connection mode preference
    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: {
        whatsappConnectionMode: true,
        waPhoneNumberId: true,
        waAccessToken: true,
        waPhoneNumber: true,
      }
    });

    const preferredMode = business?.whatsappConnectionMode || 'meta';

    // Check Meta API
    if (business?.waPhoneNumberId && business?.waAccessToken) {
      available.push({
        channel: {
          channel: 'meta',
          businessId,
          phoneNumberId: business.waPhoneNumberId,
          accessToken: decrypt(business.waAccessToken!),
        },
        reason: preferredMode === 'meta' ? 'preferred_meta' : 'meta_configured',
      });
    }

    // Check Evolution API
    try {
      const integration = await prisma.integration.findFirst({
        where: { businessId, type: 'evolution_api', isActive: true },
      });

      if (integration) {
        const config = integration.config as any;
        let apiKey = config.apiKey;
        // Try to decrypt if encrypted
        try {
          if (apiKey && apiKey.length > 50) {
            apiKey = decrypt(apiKey);
          }
        } catch {
          // Keep as-is if not encrypted (backward compat)
        }
        
        if (config?.baseUrl && apiKey && config?.instanceName) {
          available.push({
            channel: {
              channel: 'evolution',
              businessId,
              baseUrl: config.baseUrl,
              apiKey: apiKey,
              instanceName: config.instanceName,
            },
            reason: preferredMode === 'evolution' ? 'preferred_evolution' : 'evolution_configured',
          });
        }
      }
    } catch (error) {
      console.error('[WhatsAppSendRouter] Error checking Evolution config:', error);
    }

    // Evolution env fallback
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

    // Check Unofficial WhatsApp Gateway
    try {
      const unofficialIntegration = await prisma.integration.findFirst({
        where: { businessId, type: 'unofficial_whatsapp', isActive: true },
      });

      if (unofficialIntegration) {
        const config = unofficialIntegration.config as any;
        if (config?.enabled && config?.baseUrl && config?.session) {
          let apiKey = config.apiKey;
          // Try to decrypt if encrypted
          try {
            if (apiKey && apiKey.length > 50) {
              apiKey = decrypt(apiKey);
            }
          } catch {
            // Keep as-is if not encrypted
          }

          available.push({
            channel: {
              channel: 'unofficial',
              businessId,
              baseUrl: config.baseUrl,
              apiKey: apiKey,
              provider: config.provider,
            },
            reason: preferredMode === 'unofficial' ? 'preferred_unofficial' : 'unofficial_configured',
          });
        }
      }
    } catch (error) {
      console.error('[WhatsAppSendRouter] Error checking Unofficial config:', error);
    }

    // Sort by preference: preferred mode first, then fallbacks
    available.sort((a, b) => {
      const aIsPreferred = a.reason.includes('preferred');
      const bIsPreferred = b.reason.includes('preferred');
      if (aIsPreferred !== bIsPreferred) return aIsPreferred ? -1 : 1;
      return 0;
    });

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
        if (entry.channel.channel === 'evolution') {
          return await this.sendViaEvolution(businessId, to, message, options);
        }
        if (entry.channel.channel === 'unofficial') {
          return await this.sendViaUnofficial(businessId, to, message, options);
        }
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
    message: string,
    options: SendOptions = {}
  ): Promise<SendMessageResult> {
    const result = await EvolutionApiService.sendText(businessId, to, message, {
      contactId: options.contactId ?? options.messageId,
    });

    return {
      success: true,
      messageId: result.data?.key?.id,
      channel: 'evolution',
    };
  }

  /**
   * Send via Unofficial WhatsApp Gateway
   */
  private static async sendViaUnofficial(
    businessId: string,
    to: string,
    message: string,
    options: SendOptions
  ): Promise<SendMessageResult> {
    const result = await UnofficialWhatsAppService.send(businessId, {
      to,
      body: message,
      contactId: options.contactId ?? options.messageId,
    });

    if (!result.success) {
      throw new Error(result.error || 'Failed to send via unofficial gateway');
    }

    // Save message to database
    await prisma.message.create({
      data: {
        businessId,
        contactId: options.contactId ?? options.messageId,
        direction: 'outbound',
        type: 'text',
        content: message,
        waMessageId: result.providerMessageId,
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
      messageId: result.providerMessageId,
      channel: 'unofficial',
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
        if (entry.channel.channel === 'evolution') {
          return await this.sendTemplateViaEvolution(businessId, to, templateName, language, variables, options.components);
        }
        if (entry.channel.channel === 'unofficial') {
          // Unofficial gateways may not support templates, treat as text message
          const templateText = `[Template: ${templateName}]`;
          return await this.sendViaUnofficial(businessId, to, templateText, options);
        }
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
        if (entry.channel.channel === 'evolution') {
          return await this.sendMediaViaEvolution(businessId, to, mediaUrl, mediaType, caption, options);
        }
        if (entry.channel.channel === 'unofficial') {
          return await this.sendMediaViaUnofficial(businessId, to, mediaUrl, mediaType, caption, options);
        }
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
   * Send media via Unofficial WhatsApp Gateway
   */
  private static async sendMediaViaUnofficial(
    businessId: string,
    to: string,
    mediaUrl: string,
    mediaType: 'image' | 'video' | 'document' | 'audio',
    caption?: string,
    options: { delay?: number } = {}
  ): Promise<SendMessageResult> {
    const result = await UnofficialWhatsAppService.send(businessId, {
      to,
      body: caption || `Media: ${mediaType}`,
      mediaUrl,
      mediaType: mediaType === 'audio' ? 'audio' : mediaType,
      caption,
    });

    if (!result.success) {
      throw new Error(result.error || 'Failed to send media via unofficial gateway');
    }

    // Save message to database
    await prisma.message.create({
      data: {
        businessId,
        direction: 'outbound',
        type: mediaType,
        content: caption || `Media: ${mediaType}`,
        waMessageId: result.providerMessageId,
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
      messageId: result.providerMessageId,
      channel: 'unofficial',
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
  static async getChannelInfo(businessId: string): Promise<ChannelResolution & { metaConfigured: boolean; evolutionConfigured: boolean; unofficialConfigured: boolean }> {
    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: { waPhoneNumberId: true, waAccessToken: true },
    });

    const evolutionIntegration = await prisma.integration.findFirst({
      where: { businessId, type: 'evolution_api', isActive: true },
    });

    const unofficialIntegration = await prisma.integration.findFirst({
      where: { businessId, type: 'unofficial_whatsapp', isActive: true },
    });

    const resolution = await this.resolveChannel(businessId);
    
    const evolutionConfigured = !!(evolutionIntegration?.config &&
      (evolutionIntegration.config as any).baseUrl &&
      (evolutionIntegration.config as any).apiKey &&
      (evolutionIntegration.config as any).instanceName) ||
      !!(process.env.EVOLUTION_API_URL && process.env.EVOLUTION_API_KEY);
    
    const unofficialConfigured = !!(unofficialIntegration?.config &&
      (unofficialIntegration.config as any).enabled &&
      (unofficialIntegration.config as any).baseUrl &&
      (unofficialIntegration.config as any).session &&
      (unofficialIntegration.config as any).provider);

    return {
      ...resolution,
      metaConfigured: !!(business?.waPhoneNumberId && business?.waAccessToken),
      evolutionConfigured,
      unofficialConfigured,
    };
  }
}