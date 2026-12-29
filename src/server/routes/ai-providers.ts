import { Router, Request, Response } from 'express';
import { prisma } from '../db.js';
import { authenticatedCsrf } from '../middleware/authenticated-csrf.js';
import { requireRole } from '../middleware/auth.js';
import { decryptField } from '../services/secrets.service.js';
import {
  PROVIDERS,
  listProviders,
  listProviderKeys,
  testProviderKey,
  persistProviderKey,
  deleteProviderKey,
  validateKeyInput,
} from '../services/ai-provider.service.js';

const router = Router();

/**
 * BYOK AI provider keys.
 * Mounted at /api/ai/providers.
 *
 * - GET  /                 → saved keys (masked keyHint only; apiKeyEnc never leaves the server)
 * - POST /:provider        → test the key, and only persist it if the test succeeds
 * - POST /:provider/test   → re-test an already-saved key
 * - DELETE /:provider      → remove a key (idempotent)
 *
 * All reads require authentication. Writes require OWNER/ADMIN and a CSRF token.
 */

// GET /api/ai/providers
router.get('/', authenticatedCsrf, async (req: any, res: Response) => {
  try {
    const [keys, providers] = await Promise.all([
      listProviderKeys(req.user.businessId),
      Promise.resolve(listProviders()),
    ]);
    res.json({ success: true, data: { keys, providers, hasAny: keys.length > 0 } });
  } catch (error) {
    console.error('[BYOK] Failed to list provider keys:', error);
    res.status(500).json({ success: false, error: 'Failed to list AI provider keys' });
  }
});

// POST /api/ai/providers/:provider/test — re-test a saved key
router.post('/:provider/test', authenticatedCsrf, requireRole('OWNER', 'ADMIN', 'USER'), async (req: any, res: Response) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!PROVIDERS[provider as keyof typeof PROVIDERS]) {
      return res.status(400).json({ success: false, error: `Unknown provider: ${provider}` });
    }

    const config = await prisma.aiProviderConfig.findFirst({
      where: { businessId: req.user.businessId, provider, isActive: true },
    });
    if (!config) {
      return res.status(404).json({ success: false, error: 'No saved key found for this provider' });
    }

    const plainKey = decryptField(config.apiKeyEnc);
    if (!plainKey) {
      return res.status(500).json({ success: false, error: 'Saved key could not be decrypted; please re-add it' });
    }

    const test = await testProviderKey(provider, plainKey, config.defaultModel || undefined);
    if (!test.success) {
      return res.status(422).json({ success: false, error: test.error || 'Key test failed' });
    }

    await prisma.aiProviderConfig.update({
      where: { id: config.id },
      data: { lastValidatedAt: new Date() },
    });

    res.json({
      success: true,
      data: { tested: true, provider, model: test.model, latencyMs: test.latencyMs },
    });
  } catch (error) {
    console.error('[BYOK] Key test failed:', error);
    res.status(500).json({ success: false, error: 'Key test failed' });
  }
});

// POST /api/ai/providers/:provider — test first, persist only on success
router.post('/:provider', authenticatedCsrf, requireRole('OWNER', 'ADMIN', 'USER'), async (req: any, res: Response) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!PROVIDERS[provider as keyof typeof PROVIDERS]) {
      return res.status(400).json({ success: false, error: `Unknown provider: ${provider}` });
    }

    const { key, defaultModel, baseUrl } = req.body || {};
    if (typeof key !== 'string' || !key.trim()) {
      return res.status(400).json({ success: false, error: 'API key is required' });
    }

    const validation = validateKeyInput({ provider, key, baseUrl, defaultModel });
    if (!validation.valid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    // 1) Test the key BEFORE touching the database.
    const test = await testProviderKey(provider, key, defaultModel);
    if (!test.success) {
      // Nothing is persisted on failure. Return a clear, actionable error.
      return res.status(422).json({
        success: false,
        error: test.error || 'Key test failed',
        details: { provider, model: test.model },
      });
    }

    // 2) Persist the key that just passed the test.
    const saved = await persistProviderKey(
      req.user.businessId,
      provider,
      key,
      defaultModel,
      baseUrl
    );

    res.status(201).json({
      success: true,
      data: { ...saved, tested: true, latencyMs: test.latencyMs },
    });
  } catch (error: any) {
    if (String(error?.message || '').startsWith('Unknown provider')) {
      return res.status(400).json({ success: false, error: error.message });
    }
    console.error('[BYOK] Failed to save provider key:', error);
    res.status(500).json({ success: false, error: 'Failed to save AI provider key' });
  }
});

// DELETE /api/ai/providers/:provider — idempotent
router.delete('/:provider', authenticatedCsrf, requireRole('OWNER', 'ADMIN', 'USER'), async (req: any, res: Response) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!PROVIDERS[provider as keyof typeof PROVIDERS]) {
      return res.status(400).json({ success: false, error: `Unknown provider: ${provider}` });
    }

    const deleted = await deleteProviderKey(req.user.businessId, provider);
    // Idempotent: removing a non-existent key still returns success.
    res.json({ success: true, data: { deleted } });
  } catch (error) {
    console.error('[BYOK] Failed to remove provider key:', error);
    res.status(500).json({ success: false, error: 'Failed to remove AI provider key' });
  }
});

export default router;