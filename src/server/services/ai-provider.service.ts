import axios from 'axios';
import { prisma } from '../db.js';
import { encryptField, decryptField } from './secrets.service.js';

/**
 * BYOK (Bring Your Own Key) AI service.
 *
 * Customers store their own provider keys (Groq / NVIDIA NIM / OpenRouter).
 * Keys are encrypted at rest with secrets.service (AES via ENCRYPTION_KEY) and
 * are NEVER returned by the API — only a masked hint (last 4 chars).
 *
 * If a saved key exists and fails, requests throw a clear error. There is NO
 * silent fallback to platform keys for BYOK requests.
 */

export type ByokProvider = 'groq' | 'nvidia' | 'openrouter';

interface ProviderMeta {
  name: ByokProvider;
  baseUrl: string;
  defaultModel: string;
  keyPattern: RegExp;
  hint: string; // where the customer gets the key (UI only, never logged)
}

export const PROVIDERS: Record<ByokProvider, ProviderMeta> = {
  groq: {
    name: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    keyPattern: /^gsk_[A-Za-z0-9_-]{20,}$/i,
    hint: 'console.groq.com → API Keys (gsk_...)',
  },
  nvidia: {
    name: 'nvidia',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'openai/gpt-oss-120b',
    keyPattern: /^nvapi-[A-Za-z0-9_-]{20,}$/i,
    hint: 'build.nvidia.com → API Keys (nvapi-...)',
  },
  openrouter: {
    name: 'openrouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.1-8b-instruct:free',
    keyPattern: /^sk-or-[A-Za-z0-9_-]{20,}$/i,
    hint: 'openrouter.ai/keys (sk-or-...)',
  },
};

export interface ProviderMetaInfo {
  name: ByokProvider;
  defaultModel: string;
  hint: string;
  requiresBaseUrl: boolean;
}

export interface SavedProviderKey {
  provider: string;
  keyHint: string | null;
  baseUrl: string | null;
  defaultModel: string | null;
  isActive: boolean;
  isDefault: boolean;
  lastValidatedAt: string | null;
}

export function listProviders(): ProviderMetaInfo[] {
  return Object.values(PROVIDERS).map((p) => ({
    name: p.name,
    defaultModel: p.defaultModel,
    hint: p.hint,
    requiresBaseUrl: false,
  }));
}

// ------------------- Validation -------------------

export function validateKeyInput(input: {
  provider: string;
  key: string;
  baseUrl?: string;
  defaultModel?: string;
}): { valid: boolean; error?: string } {
  const provider = String(input.provider || '').toLowerCase();
  const meta = PROVIDERS[provider as ByokProvider];
  if (!meta) return { valid: false, error: `Unknown provider: ${input.provider}` };

  const key = String(input.key || '').trim();
  if (!key) return { valid: false, error: 'API key is required' };
  if (key.length < 8) return { valid: false, error: 'API key too short' };

  if (meta.keyPattern && !meta.keyPattern.test(key)) {
    return { valid: false, error: `Invalid ${provider} key format. Expected: ${meta.hint}` };
  }
  if (input.defaultModel && input.defaultModel.length > 120) {
    return { valid: false, error: 'Model name too long' };
  }
  return { valid: true };
}

function maskKey(key: string): string {
  const last4 = key.slice(-4);
  return `••••${last4}`;
}

/**
 * Remove the secret itself from any provider error body before it can reach
 * a response or log. Providers rarely echo keys, but never risk it.
 */
function sanitizeDetail(detail: string, secret: string): string {
  if (!secret) return detail;
  return detail.split(secret).join('***');
}

// ------------------- Provider calls (OpenAI-compatible) -------------------

class ProviderCallError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ProviderCallError';
    this.status = status;
  }
}

async function callOpenAICompatible(
  baseUrl: string,
  plainKey: string,
  model: string,
  messages: Array<{ role: string; content: string }>,
  opts: { maxTokens?: number; temperature?: number }
): Promise<string> {
  const started = Date.now();
  let response;
  try {
    response = await axios.post(
      `${baseUrl.replace(/\/$/, '')}/chat/completions`,
      {
        model,
        messages,
        max_tokens: opts.maxTokens ?? 1000,
        temperature: opts.temperature ?? 0.4,
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${plainKey}`,
        },
        timeout: 30000,
        validateStatus: () => true,
      }
    );
  } catch (error: any) {
    if (error?.code === 'ECONNABORTED') {
      throw new ProviderCallError('Provider request timed out');
    }
    throw new ProviderCallError('Could not reach the AI provider');
  }

  if (response.status < 200 || response.status >= 300) {
    let detail = '';
    try {
      detail = response.data?.error?.message || JSON.stringify(response.data).slice(0, 300);
    } catch {
      detail = String(response.data).slice(0, 300);
    }
    throw new ProviderCallError(
      `Provider HTTP ${response.status}${detail ? ': ' + sanitizeDetail(detail, plainKey) : ''}`,
      response.status
    );
  }

  const data = response.data;
  const choice = data?.choices?.[0];
  let text = choice?.message?.content;
  // Some reasoning models (DeepSeek-R1, etc.) put the answer in reasoning_content
  // and leave content empty/null. Fall back gracefully.
  if (typeof text !== 'string' || !text.trim()) {
    const reasoning =
      choice?.message?.reasoning_content ||
      choice?.message?.reasoning ||
      choice?.text ||
      data?.output ||
      data?.response;
    if (typeof reasoning === 'string' && reasoning.trim()) {
      text = reasoning;
    }
  }
  if (typeof text !== 'string' || !text.trim()) {
    throw new ProviderCallError('Provider returned no content');
  }
  return text;
}

// --------------------- Test a key before persisting ---------------------

export interface TestResult {
  success: boolean;
  model: string;
  latencyMs: number;
  error?: string;
}

export async function testProviderKey(
  provider: string,
  apiKey: string,
  model?: string
): Promise<TestResult> {
  const meta = PROVIDERS[provider as ByokProvider];
  if (!meta) {
    return { success: false, model: model || '', latencyMs: 0, error: `Unknown provider: ${provider}` };
  }

  const validation = validateKeyInput({ provider, key: apiKey, defaultModel: model });
  if (!validation.valid) {
    return {
      success: false,
      model: model || meta.defaultModel,
      latencyMs: 0,
      error: validation.error,
    };
  }

  const targetModel = model?.trim() || meta.defaultModel;
  const started = Date.now();
  try {
    await callOpenAICompatible(
      meta.baseUrl,
      apiKey.trim(),
      targetModel,
      [{ role: 'user', content: 'Say OK in one word.' }],
      { maxTokens: 30, temperature: 0 }
    );
    return { success: true, model: targetModel, latencyMs: Date.now() - started };
  } catch (error: any) {
    if (error instanceof ProviderCallError) {
      return {
        success: false,
        model: targetModel,
        latencyMs: Date.now() - started,
        error: error.message,
      };
    }
    return {
      success: false,
      model: targetModel,
      latencyMs: Date.now() - started,
      error: 'Connection failed',
    };
  }
}

// ------------------- Config lookup / CRUD ---------------------

export async function getActiveProviderConfig(businessId: string) {
  const configs = await prisma.aiProviderConfig.findMany({
    where: { businessId, isActive: true },
  });
  if (configs.length === 0) return null;
  return (
    configs.find((c) => c.isDefault) ||
    [...configs].sort(
      (a, b) => (b.lastValidatedAt?.getTime() ?? 0) - (a.lastValidatedAt?.getTime() ?? 0)
    )[0]
  );
}

export function serializeProviderKey(row: any): SavedProviderKey {
  return {
    provider: row.provider,
    keyHint: row.keyHint,
    baseUrl: row.baseUrl,
    defaultModel: row.defaultModel,
    isActive: row.isActive,
    isDefault: row.isDefault,
    lastValidatedAt: row.lastValidatedAt ? row.lastValidatedAt.toISOString() : null,
  };
}

export async function listProviderKeys(businessId: string): Promise<SavedProviderKey[]> {
  const rows = await prisma.aiProviderConfig.findMany({
    where: { businessId },
    orderBy: [{ isDefault: 'desc' }, { lastValidatedAt: 'desc' }],
  });
  return rows.map(serializeProviderKey);
}

/**
 * Persist a key that was already tested successfully. Sets it as the default
 * (the schema has no priority/failCount, so isDefault + lastValidatedAt is
 * the selection signal: default, else most recently validated).
 */
export async function persistProviderKey(
  businessId: string,
  provider: string,
  apiKey: string,
  defaultModel?: string,
  baseUrl?: string
): Promise<SavedProviderKey> {
  const meta = PROVIDERS[provider as ByokProvider];
  if (!meta) throw new Error('Unknown provider');

  const plain = apiKey.trim();
  const encrypted = encryptField(plain);
  if (!encrypted) throw new Error('Failed to encrypt key');

  const existing = await prisma.aiProviderConfig.findUnique({
    where: { businessId_provider: { businessId, provider } },
  });

  const data = {
    apiKeyEnc: encrypted,
    keyHint: maskKey(plain),
    baseUrl: baseUrl?.trim() || meta.baseUrl,
    defaultModel: defaultModel?.trim() || meta.defaultModel,
    isActive: true,
    isDefault: true,
    lastValidatedAt: new Date(),
  };

  const saved = await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.aiProviderConfig.updateMany({
        where: { businessId, isDefault: true, id: { not: existing.id } },
        data: { isDefault: false },
      });
      return tx.aiProviderConfig.update({ where: { id: existing.id }, data });
    }
    await tx.aiProviderConfig.updateMany({
      where: { businessId, isDefault: true },
      data: { isDefault: false },
    });
    return tx.aiProviderConfig.create({ data: { businessId, provider, ...data } });
  });

  return serializeProviderKey(saved);
}

export async function deleteProviderKey(businessId: string, provider: string): Promise<boolean> {
  const existing = await prisma.aiProviderConfig.findUnique({
    where: { businessId_provider: { businessId, provider } },
  });
  if (!existing) return false; // idempotent

  await prisma.aiProviderConfig.delete({ where: { id: existing.id } });

  // If we removed the default, promote the most recently validated key.
  const next = await prisma.aiProviderConfig.findFirst({
    where: { businessId, isDefault: false },
    orderBy: [{ lastValidatedAt: 'desc' }, { createdAt: 'desc' }],
  });
  if (next) {
    await prisma.aiProviderConfig.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  return true;
}

export async function hasActiveProviderKey(businessId: string): Promise<boolean> {
  const count = await prisma.aiProviderConfig.count({
    where: { businessId, isActive: true },
  });
  return count > 0;
}

// ------------------- Runtime: use saved key (no fallback) ---------------------

async function callProviderChat(
  config: {
    provider: string;
    baseUrl: string | null;
    defaultModel: string | null;
    apiKeyEnc: string;
  },
  messages: Array<{ role: string; content: string }>,
  opts: { maxTokens?: number; temperature?: number; model?: string }
): Promise<string> {
  const meta = PROVIDERS[config.provider as ByokProvider];
  const baseUrl = config.baseUrl || meta?.baseUrl;
  if (!baseUrl) throw new ProviderCallError('Provider base URL is missing');

  const plainKey = decryptField(config.apiKeyEnc);
  if (!plainKey) throw new ProviderCallError('Saved key could not be decrypted');

  const model = opts.model || config.defaultModel || meta?.defaultModel || 'default';
  return callOpenAICompatible(baseUrl, plainKey, model, messages, {
    maxTokens: opts.maxTokens,
    temperature: opts.temperature,
  });
}

/**
 * Generate using the business's saved provider key.
 * Throws 'NO_USER_KEY' when nothing is saved (caller decides) and a clear
 * "saved key failed" error when a saved key cannot serve the request.
 */
export async function completeWithUserKey(
  businessId: string,
  messages: Array<{ role: string; content: string }>,
  opts: { maxTokens?: number; temperature?: number; model?: string } = {}
): Promise<string> {
  const config = await getActiveProviderConfig(businessId); // DB errors propagate
  if (!config) throw new Error('NO_USER_KEY');

  try {
    return await callProviderChat(config, messages, opts);
  } catch (error: any) {
    if (error instanceof ProviderCallError) {
      throw new Error('Your saved key failed; update it in Settings');
    }
    throw error;
  }
}

// ------------------- Connection status (masked, never the key) ---------------------

export interface AiConnectionStatus {
  connected: boolean;
  source: 'byok' | 'platform' | 'none';
  byok: {
    provider: string;
    keyHint: string | null;
    defaultModel: string | null;
    lastValidatedAt: string | null;
  } | null;
  platformConfigured: { openrouter: boolean; nvidia: boolean; grok: boolean };
}

function envKeySet(name: string): boolean {
  const v = (process.env[name] || '').trim();
  if (!v) return false;
  // Placeholder values (e.g. "your_openrouter_key", "your-openrouter-key") are not real keys
  if (/^your[-_]/i.test(v)) return false;
  if (/placeholder|example|changeme|xxx+/i.test(v)) return false;
  return true;
}

/**
 * Masked AI connection status for a business — used by the AI chatbot page to
 * show a durable "AI connected via your key / platform / not configured" state.
 * Never includes the key itself.
 */
export async function getAiConnectionStatus(businessId: string): Promise<AiConnectionStatus> {
  const platformConfigured = {
    openrouter: envKeySet('OPENROUTER_API_KEY'),
    nvidia: envKeySet('NVIDIA_NIM_API_KEY'),
    grok: envKeySet('GROK_API_KEY'),
  };

  let byok: AiConnectionStatus['byok'] = null;
  try {
    const cfg = await getActiveProviderConfig(businessId);
    if (cfg) {
      byok = {
        provider: cfg.provider,
        keyHint: cfg.keyHint,
        defaultModel: cfg.defaultModel,
        lastValidatedAt: cfg.lastValidatedAt ? cfg.lastValidatedAt.toISOString() : null,
      };
    }
  } catch {
    // DB lookup failed — treat as "no saved key", platform info still valid
  }

  const platformReady = platformConfigured.openrouter || platformConfigured.nvidia || platformConfigured.grok;
  return {
    connected: Boolean(byok) || platformReady,
    source: byok ? 'byok' : platformReady ? 'platform' : 'none',
    byok,
    platformConfigured,
  };
}

// ------------------- Poster/image generation with the saved key ---------------------

/**
 * Try to serve a poster image with the business's saved BYOK key.
 * - openrouter: call the OpenRouter image API with the customer's own key.
 * - groq/nvidia (chat-only providers): use the saved key to design an enhanced
 *   image prompt; the caller renders it with its image service.
 * Returns null when no key is saved or both paths fail — caller falls back to
 * the platform chain (Pollinations → env OpenRouter → placeholder).
 */
export async function posterImageWithUserKey(
  businessId: string,
  prompt: string,
  opts: { size?: string } = {}
): Promise<{ imageUrl?: string; enhancedPrompt?: string; source: string } | null> {
  const cfg = await getActiveProviderConfig(businessId);
  if (!cfg) return null;

  if (cfg.provider === 'openrouter') {
    const plainKey = decryptField(cfg.apiKeyEnc);
    if (plainKey) {
      try {
        const resp = await axios.post(
          'https://openrouter.ai/api/v1/images/generations',
          { model: 'google/gemini-2.5-flash-image', prompt },
          {
            headers: {
              Authorization: `Bearer ${plainKey}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': 'https://bizzautoai.com',
              'X-Title': 'BizzAuto',
            },
            timeout: 120000,
            validateStatus: () => true,
          }
        );
        const url = resp.data?.data?.[0]?.url;
        if (resp.status >= 200 && resp.status < 300 && url) {
          return { imageUrl: url, source: 'byok-openrouter-image' };
        }
        const detail = resp.data?.error?.message || JSON.stringify(resp.data).slice(0, 200);
        console.warn('[BYOK] OpenRouter image gen failed:', resp.status, sanitizeDetail(detail, plainKey));
      } catch (e: any) {
        console.warn('[BYOK] OpenRouter image gen error:', e.message);
      }
    }
  }

  // Chat-only provider (groq/nvidia): use the saved key to craft a strong image prompt
  try {
    const enhanced = await completeWithUserKey(businessId, [
      {
        role: 'system',
        content:
          'You rewrite poster ideas into concise AI image-generation prompts. Reply with ONLY the final prompt (max 60 words) describing scene, style, colors, composition and text placement. No quotes, no preamble, no thinking process, no numbered steps, no markdown — just the prompt text.',
      },
      { role: 'user', content: prompt },
    ], { maxTokens: 300, temperature: 0.7 });
    const trimmed = (enhanced || '').trim();
    if (trimmed) {
      // Strip common LLM preambles/markdown (some models prepend "Here's a thinking
      // process: 1. **Analyze...**" despite instructions) — keep only prompt content.
      const dePreambled = trimmed
        .replace(/```[a-z]*|```/g, '')
        .replace(/\*\*|__|~/g, '')
        .replace(/^here'?s[^.]*\.\s*/i, '')
        .replace(/^the user (wants|asks|requested|needs|prefers)[^.]*\.\s*/i, '')
        .replace(/^(final|revised|optimized)?\s*(image\s*)?prompt\s*:\s*/i, '')
        .replace(/^\s*\d+[.)]\s+/gm, '')
        .replace(/^[-*]\s+/gm, '')
        .trim();
      // ASCII-safe: strip accents and replace non-ASCII chars (e.g. U+2011 non-breaking
      // hyphen from LLM output) — Pollinations 400s on some unicode in prompts.
      const ascii = dePreambled
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      // Keep it short — the free image renderer (Pollinations) 429s on long prompts
      if (ascii) {
        // Safety net: free chat models sometimes echo the task instead of following
        // it ("The user wants a concise AI image-generation prompt describing...").
        // If meta-still-left, skip enhancement — caller uses the user's original prompt.
        const metaLeft = /image-generation prompt|prompt describing|thinking process|user (wants|asks|requests)/i.test(ascii);
        if (!metaLeft) {
          return { enhancedPrompt: ascii.slice(0, 220).replace(/[,;\s]+$/, ''), source: `byok-${cfg.provider}-prompt` };
        }
        console.warn('[BYOK] poster prompt enhancement returned meta text, using original prompt');
      }
    }
  } catch (e: any) {
    console.warn('[BYOK] poster prompt enhancement failed:', e.message);
  }

  return null;
}