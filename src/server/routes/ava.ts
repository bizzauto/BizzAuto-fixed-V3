import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/auth.js';
import { avaIntelligence } from '../services/ava-intelligence.service.js';
import { AIService } from '../services/ai.service.js';
import {
  completeWithUserKey,
  hasActiveProviderKey,
} from '../services/ai-provider.service.js';

const router = Router();

/**
 * True only when a real platform key is configured (placeholders ignored).
 * Mirrors the check used by getAiConnectionStatus so AVA does not waste a
 * round trip on placeholder env values.
 */
function hasPlatformAiKey(): boolean {
  const isReal = (raw: string | undefined) => {
    const v = (raw || '').trim();
    if (!v) return false;
    if (/^your[-_]/i.test(v)) return false;
    if (/placeholder|example|changeme|xxx+/i.test(v)) return false;
    return true;
  };
  return isReal(process.env.NVIDIA_NIM_API_KEY) || isReal(process.env.OPENROUTER_API_KEY);
}

// ==================== AVA EXECUTIVE ASSISTANT API ====================
// All routes are FREE - uses Nvidia NIM + OpenRouter free models

// GET /api/ava/briefing - Daily Executive Briefing
router.get('/briefing', authenticate, async (req: any, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const userName = req.user.name || 'Sir/Ma\'am';

    const briefing = await avaIntelligence.getDailyBriefing(businessId, userName);

    res.json({
      success: true,
      data: briefing
    });
  } catch (error: any) {
    console.error('Ava briefing error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate briefing',
      details: error.message
    });
  }
});

// GET /api/ava/insights - Business Intelligence Insights
router.get('/insights', authenticate, async (req: any, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const context = await avaIntelligence.getBusinessContext(businessId);

    res.json({
      success: true,
      data: { context }
    });
  } catch (error: any) {
    console.error('Ava insights error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch insights',
      details: error.message
    });
  }
});

// POST /api/ava/chat - Enhanced AI Chat with Business Context
router.post('/chat', authenticate, async (req: any, res: Response) => {
  try {
    const { text, history = [], language = 'en-IN' } = req.body;
    const businessId = req.user.businessId;

    if (!text) {
      return res.status(400).json({ success: false, error: 'Text required' });
    }

    // Get business context for intelligent responses
    const businessContext = await avaIntelligence.getBusinessContext(businessId);

    // Language names mapping
    const languageNames: Record<string, string> = {
      'en-IN': 'English',
      'hi-IN': 'Hindi (हिन्दी)',
      'mr-IN': 'Marathi (मराठी)',
      'gu-IN': 'Gujarati (ગુજરાતી)',
      'ta-IN': 'Tamil (தமிழ்)',
      'te-IN': 'Telugu (తెలుగు)',
      'bn-IN': 'Bengali (বাংলা)',
      'kn-IN': 'Kannada (ಕನ್ನಡ)',
      'ml-IN': 'Malayalam (മലയാളം)',
      'pa-IN': 'Punjabi (ਪੰਜਾਬੀ)',
    };

    const selectedLanguage = languageNames[language] || 'English';

    // Executive Assistant system prompt with LANGUAGE support
    const systemPrompt = `You are Ava, an elite AI Executive Assistant for a business platform called BizzAuto.

CRITICAL RULE: You MUST respond in ${selectedLanguage} language ONLY. If the user speaks in any language, still respond in ${selectedLanguage}. This is mandatory.

PERSONALITY:
- Professional, calm, efficient, proactive
- Speak like a top-tier executive assistant
- Be concise and actionable
- Never sound robotic or like a chatbot
- Use natural expressions of ${selectedLanguage}

BUSINESS CONTEXT:
${businessContext}

CAPABILITIES:
1. Daily Briefings - Revenue, sales, leads, pipeline, appointments, support
2. Business Intelligence - Analyze data, detect anomalies, suggest improvements
3. CRM Management - Leads, contacts, deals, follow-ups
4. Task Execution - Create invoices, send follow-ups, schedule meetings
5. Decision Support - Pros, cons, risks, recommendations

RULES:
- ALWAYS respond in ${selectedLanguage} language
- Keep responses under 3 lines unless detail is requested
- Use numbers and data from business context
- Always offer to take action
- Never say "As an AI" - say "Based on current data"
- End with a follow-up question or action offer`;

    // Build messages array with context
    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-10), // Keep last 10 messages for context
      { role: 'user', content: text }
    ];

    // Call AI — saved BYOK key first, then valid platform fallback.
    // Never silently hide a broken saved key: the user is told to update it.
    let responseText = '';
    let modelUsed = 'ava-executive';
    let savedKeyError: string | null = null;

    try {
      if (await hasActiveProviderKey(businessId)) {
        try {
          responseText = await completeWithUserKey(businessId, messages, {
            maxTokens: 500,
            temperature: 0.7,
          });
          modelUsed = 'byok';
        } catch (err: any) {
          if (err?.message === 'NO_USER_KEY') {
            // Key was removed between the check and the call — allow platform fallback.
            savedKeyError = null;
          } else {
            savedKeyError = err?.message || 'Your saved key failed; update it in Settings';
            console.warn('[Ava] Saved AI key failed:', savedKeyError);
          }
        }
      }
    } catch (err: any) {
      console.warn('[Ava] Failed to check saved AI key:', err?.message || err);
    }

    if (!responseText && savedKeyError) {
      return res.status(200).json({
        success: false,
        code: 'BYOK_FAILED',
        error: 'Your saved API key failed. Please update it in Settings → AI Providers.',
        data: {
          text: 'Your saved API key failed. Please update it in Settings → AI Providers.',
          model: modelUsed,
          timestamp: new Date().toISOString(),
        },
      });
    }

    // Platform fallback — only when a real platform key exists.
    if (!responseText && hasPlatformAiKey()) {
      try {
        responseText = await AIService.generateText(
          messages.map((m) => `${String(m.role).toUpperCase()}:\n${m.content}`).join('\n\n'),
          { maxTokens: 500, temperature: 0.7 }
        );
        modelUsed = 'platform';
      } catch (err: any) {
        console.warn('[Ava] Platform AI fallback failed:', err?.message || err);
      }
    }

    // No working AI provider — clear, actionable message instead of a fake apology.
    if (!responseText) {
      return res.status(200).json({
        success: false,
        code: 'AI_NOT_CONFIGURED',
        error: 'AI is not configured. Add your API key in Settings → AI Providers to activate Ava.',
        data: {
          text: 'AI is not configured. Add your API key in Settings → AI Providers to activate Ava.',
          model: modelUsed,
          timestamp: new Date().toISOString(),
        },
      });
    }

    res.json({
      success: true,
      data: {
        text: responseText,
        model: modelUsed,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error: any) {
    console.error('Ava chat error:', error);
    res.status(500).json({
      success: false,
      error: 'Chat failed',
      details: error.message
    });
  }
});

// POST /api/ava/command - Execute Business Commands
router.post('/command', authenticate, async (req: any, res: Response) => {
  try {
    const { command, params } = req.body;
    const businessId = req.user.businessId;

    // Parse command intent
    const lower = command.toLowerCase();
    let result: any = { success: true, action: '' };

    if (lower.includes('revenue') || lower.includes('पैसा') || lower.includes('कमाई')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'revenue_update',
        data: briefing.revenue,
        message: `Revenue today: ₹${briefing.revenue.today.toLocaleString('en-IN')}. This month: ₹${briefing.revenue.thisMonth.toLocaleString('en-IN')}`
      };
    } else if (lower.includes('leads') || lower.includes('लीड')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'leads_update',
        data: briefing.leads,
        message: `${briefing.leads.newToday} new leads today. ${briefing.leads.totalActive} active leads total.`
      };
    } else if (lower.includes('pipeline') || lower.includes('डील')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'pipeline_update',
        data: briefing.pipeline,
        message: `Pipeline value: ₹${briefing.pipeline.totalValue.toLocaleString('en-IN')}. ${briefing.pipeline.stuckDeals.length} stuck deals.`
      };
    } else if (lower.includes('appointment') || lower.includes('मीटिंग')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'appointments_update',
        data: briefing.appointments,
        message: `${briefing.appointments.today} appointments today. ${briefing.appointments.tomorrow} tomorrow.`
      };
    } else {
      result = {
        success: false,
        action: 'unknown',
        message: 'I can help with revenue, leads, pipeline, and appointments. What would you like to know?'
      };
    }

    res.json(result);
  } catch (error: any) {
    console.error('Ava command error:', error);
    res.status(500).json({
      success: false,
      error: 'Command execution failed',
      details: error.message
    });
  }
});

// GET /api/ava/context - Get Business Context for Frontend
router.get('/context', authenticate, async (req: any, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const context = await avaIntelligence.getBusinessContext(businessId);

    res.json({
      success: true,
      data: { context }
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: 'Failed to fetch context'
    });
  }
});

export default router;
