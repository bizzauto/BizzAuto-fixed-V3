import { prisma } from '../db.js';
import { authenticate } from '../middleware/auth.js';
import { AIService } from '../services/ai.service.js';
import { hasActiveProviderKey, completeWithUserKey, getAiConnectionStatus } from '../services/ai-provider.service.js';
import axios from 'axios';
import express, { Request, Response } from 'express';

const router = express.Router();

/**
 * Masked AI connection status — which key (BYOK or platform) is serving AI
 * requests for this business. Never returns key material.
 */
router.get('/status', authenticate, async (req: any, res: any) => {
  try {
    const status = await getAiConnectionStatus(req.user.businessId);
    res.json({ success: true, data: status });
  } catch (error) {
    console.error('AI status error:', error);
    res.status(500).json({ success: false, error: 'Failed to get AI status' });
  }
});

/**
 * Generate text using BYOK key if available, otherwise fall back to platform.
 * Returns { text, byokUsed } so caller can skip credit deduction for BYOK.
 */
async function generateWithByokOrPlatform(
  businessId: string,
  prompt: string,
  platformModel: { provider: string; model: string }
): Promise<{ text: string; byokUsed: boolean }> {
  const hasByok = await hasActiveProviderKey(businessId);
  
  if (hasByok) {
    // Use customer's saved key — no platform credits consumed
    const text = await completeWithUserKey(businessId, [{ role: 'user', content: prompt }], {
      maxTokens: 500,
    });
    return { text, byokUsed: true };
  }
  
  // No BYOK key — use platform path (existing behavior)
  const response = await callAIProvider(platformModel, prompt);
  return { text: response.text, byokUsed: false };
}

router.post('/generate', authenticate, async (req: any, res: any) => {
  try {
    const { type, prompt, context } = req.body;

    if (!prompt) {
      return res.status(400).json({ success: false, error: 'Prompt is required' });
    }

    const sanitizedPrompt = prompt.replace(/\b(hack|exploit|bypass|crack)\b/gi, '[filtered]');

    const model = getOptimalModel(type);
    const { text, byokUsed } = await generateWithByokOrPlatform(req.user.businessId, sanitizedPrompt, model);
    
    let tokensUsed = 0;
    let creditCost = 0;
    
    if (!byokUsed) {
      tokensUsed = estimateTokens(sanitizedPrompt, text);
      creditCost = Math.ceil(tokensUsed / 1000);
      const credited = await AIService.useCredit(req.user.businessId, creditCost);
      if (!credited) {
        return res.status(429).json({
          success: false,
          error: 'AI credits exhausted. Please upgrade your plan or purchase more credits.',
        });
      }
    }

    res.json({
      success: true,
      data: {
        text,
        model: byokUsed ? 'byok' : model.model,
        tokensUsed: byokUsed ? 0 : tokensUsed,
        creditsDeducted: byokUsed ? 0 : creditCost,
      },
    });
  } catch (error: any) {
    console.error('AI generation error:', error);
    if (error.message === 'Your saved key failed; update it in Settings') {
      return res.status(422).json({ success: false, error: error.message });
    }
    res.status(500).json({ success: false, error: 'AI generation failed' });
  }
});

router.post('/caption', authenticate, async (req: any, res: Response) => {
  try {
    const { topic, businessType, platform, language = 'en' } = req.body;

    const prompt = `Generate a ${platform} caption for a ${businessType} in India. Topic: ${topic}. Include emojis and relevant hashtags. Keep it engaging and under 280 characters for Twitter, or appropriate length for ${platform}.`;
    const { text, byokUsed } = await generateWithByokOrPlatform(
      req.user.businessId,
      prompt,
      { provider: 'openrouter', model: 'meta-llama/llama-3.1-8b-instruct:free' }
    );

    if (!byokUsed) {
      const credited = await AIService.useCredit(req.user.businessId);
      if (!credited) {
        return res.status(429).json({ success: false, error: 'AI credits exhausted' });
      }
    }

    res.json({ success: true, data: { caption: text } });
  } catch (error: any) {
    if (error.message === 'Your saved key failed; update it in Settings') {
      return res.status(422).json({ success: false, error: error.message });
    }
    res.status(500).json({ success: false, error: 'Failed to generate caption' });
  }
});

router.post('/hashtags', authenticate, async (req: any, res: Response) => {
  try {
    const { topic, platform } = req.body;

    const prompt = `Generate 15-20 relevant hashtags for ${topic} on ${platform}. Mix of popular and niche hashtags. Return as JSON array.`;
    const { text, byokUsed } = await generateWithByokOrPlatform(
      req.user.businessId,
      prompt,
      { provider: 'openrouter', model: 'meta-llama/llama-3.1-8b-instruct:free' }
    );

    if (!byokUsed) {
      const credited = await AIService.useCredit(req.user.businessId);
      if (!credited) {
        return res.status(429).json({ success: false, error: 'AI credits exhausted' });
      }
    }

    res.json({ success: true, data: { hashtags: text } });
  } catch (error: any) {
    if (error.message === 'Your saved key failed; update it in Settings') {
      return res.status(422).json({ success: false, error: error.message });
    }
    res.status(500).json({ success: false, error: 'Failed to generate hashtags' });
  }
});

router.post('/review-reply', authenticate, async (req: any, res: Response) => {
  try {
    const { reviewText, rating, businessType, businessName } = req.body;

    const prompt = `Generate a professional reply to this ${rating}-star review for ${businessName}, a ${businessType} in India. Review: "${reviewText}". Keep it under 100 words, thank the customer, and address their concerns. Use Indian English tone.`;
    const { text, byokUsed } = await generateWithByokOrPlatform(
      req.user.businessId,
      prompt,
      { provider: 'grok', model: 'grok-3-mini' }
    );

    if (!byokUsed) {
      const credited = await AIService.useCredit(req.user.businessId);
      if (!credited) {
        return res.status(429).json({ success: false, error: 'AI credits exhausted' });
      }
    }

    res.json({ success: true, data: { reply: text } });
  } catch (error: any) {
    if (error.message === 'Your saved key failed; update it in Settings') {
      return res.status(422).json({ success: false, error: error.message });
    }
    res.status(500).json({ success: false, error: 'Failed to generate review reply' });
  }
});

router.post('/smart-replies', authenticate, async (req: any, res: Response) => {
  try {
    const { conversation, tone = 'professional', context } = req.body;

    const prompt = `Generate 3-5 smart reply suggestions for this customer message: "${conversation}". The tone should be ${tone}. Consider the context: ${context}. Each reply should be concise, helpful, and appropriate for customer service. Return as JSON array.`;
    const { text, byokUsed } = await generateWithByokOrPlatform(
      req.user.businessId,
      prompt,
      { provider: 'openrouter', model: 'meta-llama/llama-3.1-8b-instruct:free' }
    );

    if (!byokUsed) {
      const credited = await AIService.useCredit(req.user.businessId);
      if (!credited) {
        return res.status(429).json({ success: false, error: 'AI credits exhausted' });
      }
    }

    res.json({ success: true, data: { replies: text } });
  } catch (error: any) {
    if (error.message === 'Your saved key failed; update it in Settings') {
      return res.status(422).json({ success: false, error: error.message });
    }
    res.status(500).json({ success: false, error: 'Failed to generate smart replies' });
  }
});

router.post('/content-calendar', authenticate, async (req: any, res: Response) => {
  try {
    const { businessType, city, month, year } = req.body;

    const prompt = `Generate a ${month} ${year} content calendar for a ${businessType} in ${city}, India. Include 30 posts with: date, topic, caption, hashtags, and post_type (promotional, educational, engagement, festival). Return as JSON array.`;
    const { text, byokUsed } = await generateWithByokOrPlatform(
      req.user.businessId,
      prompt,
      { provider: 'openrouter', model: 'meta-llama/llama-3.1-70b-instruct' }
    );

    if (!byokUsed) {
      const credited = await AIService.useCredit(req.user.businessId);
      if (!credited) {
        return res.status(429).json({ success: false, error: 'AI credits exhausted' });
      }
    }

    res.json({ success: true, data: { calendar: text } });
  } catch (error: any) {
    if (error.message === 'Your saved key failed; update it in Settings') {
      return res.status(422).json({ success: false, error: error.message });
    }
    res.status(500).json({ success: false, error: 'Failed to generate content calendar' });
  }
});

router.post('/backup', authenticate, async (req: Request, res: Response) => {
  try {
    const { type = 'full', include = ['contacts', 'leads', 'appointments'] } = req.body;
    const businessId = (req as any).user.businessId;
    const backupData: any = { businessId, timestamp: new Date().toISOString(), type, data: {} };

    if (include.includes('contacts')) {
      backupData.data.contacts = await prisma.contact.findMany({ where: { businessId } });
    }
    if (include.includes('leads')) {
      backupData.data.leads = await (prisma as any).lead.findMany({ where: { businessId } });
    }
    if (include.includes('appointments')) {
      backupData.data.appointments = await prisma.appointment.findMany({ where: { businessId } });
    }

    res.json({ success: true, data: { backup: backupData } });
  } catch (error: any) {
    res.status(500).json({ success: false, error: 'Failed to create backup' });
  }
});

router.post('/restore', authenticate, async (req: Request, res: Response) => {
  try {
    const { backupId } = req.body;
    if (!backupId) {
      return res.status(400).json({ success: false, error: 'Backup ID is required' });
    }
    const backup = await prisma.auditLog.findUnique({ where: { id: backupId } });
    if (!backup) {
      return res.status(404).json({ success: false, error: 'Backup not found' });
    }
    res.json({ success: true, data: { backup } });
  } catch (error: any) {
    res.status(500).json({ success: false, error: 'Failed to restore backup' });
  }
});

function getOptimalModel(type: string) {
  const models: any = {
    simple: { provider: 'grok', model: 'grok-3-mini' },
    medium: { provider: 'openrouter', model: 'meta-llama/llama-3.1-70b-instruct' },
    heavy: { provider: 'openrouter', model: 'google/gemini-flash-1.5' },
    caption: { provider: 'openrouter', model: 'meta-llama/llama-3.1-8b-instruct:free' },
    hashtags: { provider: 'openrouter', model: 'meta-llama/llama-3.1-8b-instruct:free' },
    review: { provider: 'grok', model: 'grok-3-mini' },
    calendar: { provider: 'openrouter', model: 'meta-llama/llama-3.1-70b-instruct' },
  };
  return models[type] || models.medium;
}

async function callAIProvider(model: any, prompt: string) {
  try {
    if (model.provider === 'openrouter') {
      const apiKey = process.env.OPENROUTER_API_KEY;
      if (!apiKey || apiKey === 'your_openrouter_api_key') {
        throw new Error('AI service not configured');
      }
      const response = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        { model: model.model, messages: [{ role: 'user', content: prompt }], max_tokens: 500, temperature: 0.7 },
        { headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://yoursaas.in', 'X-Title': 'YourSaaS' } }
      );
      return { text: response.data.choices[0].message.content };
    }

    if (model.provider === 'grok') {
      const grokKey = process.env.GROK_API_KEY;
      if (!grokKey || grokKey === 'your_grok_api_key') {
        const openrouterKey = process.env.OPENROUTER_API_KEY;
        if (!openrouterKey || openrouterKey === 'your_openrouter_api_key') {
          throw new Error('AI service not configured');
        }
        const response = await axios.post(
          'https://openrouter.ai/api/v1/chat/completions',
          { model: 'meta-llama/llama-3.1-8b-instruct:free', messages: [{ role: 'user', content: prompt }], max_tokens: 500, temperature: 0.7 },
          { headers: { Authorization: `Bearer ${openrouterKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://yoursaas.in', 'X-Title': 'YourSaaS' } }
        );
        return { text: response.data.choices[0].message.content };
      }
      const response = await axios.post(
        'https://api.x.ai/v1/chat/completions',
        { model: model.model, messages: [{ role: 'user', content: prompt }], max_tokens: 300 },
        { headers: { Authorization: `Bearer ${grokKey}`, 'Content-Type': 'application/json' } }
      );
      return { text: response.data.choices[0].message.content };
    }

    throw new Error('Unknown provider');
  } catch (error: any) {
    console.error('AI provider error:', error.response?.data || error.message);
    throw error;
  }
}

function estimateTokens(prompt: string, response: string): number {
  return Math.ceil((prompt.length + response.length) / 4);
}

export default router;