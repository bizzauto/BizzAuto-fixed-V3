import { Router, Request, Response } from 'express';
import { prisma } from '../db.js';
import crypto from 'crypto';
import { timingSafeEqual } from 'crypto';
import { authenticate, AuthRequest } from '../middleware/auth.js';
import { generateRefreshToken, generateToken, getJwtSecret } from '../utils/auth.js';

const router = Router();

type Provider = 'google' | 'github' | 'microsoft' | 'okta' | 'auth0';
const VALID_PROVIDERS: Provider[] = ['google', 'github', 'microsoft', 'okta', 'auth0'];
const STATE_TTL_MS = 10 * 60 * 1000;

interface SSOStatePayload {
  businessId: string;
  provider: Provider;
  exp: number;
  nonce: string;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function signState(payload: SSOStatePayload): string {
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getJwtSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyState(state: string, provider: string): SSOStatePayload | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getJwtSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(body)) as SSOStatePayload;
    if (!payload.businessId || payload.provider !== provider) return null;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function getRedirectUri(req: Request, provider: string): string {
  return `${req.protocol}://${req.get('host')}/api/sso/callback/${provider}`;
}

interface ProviderEndpoints {
  authorize: string;
  token: string;
  userinfo: string;
}

function getProviderEndpoints(provider: Provider, domain?: string | null): ProviderEndpoints {
  switch (provider) {
    case 'google':
      return {
        authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        userinfo: 'https://www.googleapis.com/oauth2/v3/userinfo',
      };
    case 'github':
      return {
        authorize: 'https://github.com/login/oauth/authorize',
        token: 'https://github.com/login/oauth/access_token',
        userinfo: 'https://api.github.com/user',
      };
    case 'microsoft':
      return {
        authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        userinfo: 'https://graph.microsoft.com/oidc/userinfo',
      };
    case 'okta':
    case 'auth0': {
      const cleanDomain = (domain || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
      if (!cleanDomain) throw new Error(`${provider} SSO requires a configured domain`);
      return provider === 'okta'
        ? {
            authorize: `https://${cleanDomain}/oauth2/v1/authorize`,
            token: `https://${cleanDomain}/oauth2/v1/token`,
            userinfo: `https://${cleanDomain}/oauth2/v1/userinfo`,
          }
        : {
            authorize: `https://${cleanDomain}/authorize`,
            token: `https://${cleanDomain}/oauth/token`,
            userinfo: `https://${cleanDomain}/userinfo`,
          };
    }
  }
}

async function fetchJson(url: string, init: RequestInit): Promise<any> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Unexpected response from identity provider (HTTP ${response.status})`);
    }
    if (!response.ok) {
      throw new Error(data?.error_description || data?.error || `Identity provider returned HTTP ${response.status}`);
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

// GET /api/sso - List SSO configs
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const configs = await prisma.sSOConfig.findMany({
      where: { businessId },
      select: { id: true, provider: true, clientId: true, domain: true, enabled: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: { configs } });
  } catch (err) {
    console.error('Get SSO configs error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch SSO configs' });
  }
});

// POST /api/sso - Create SSO config
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const businessId = req.user.businessId;
    if (!businessId) return res.status(403).json({ success: false, error: 'No business associated with this account' });
    const { provider, clientId, clientSecret, domain } = req.body;

    if (!provider) return res.status(400).json({ success: false, error: 'Provider is required' });
    if (!clientId) return res.status(400).json({ success: false, error: 'Client ID is required' });
    if (!clientSecret) return res.status(400).json({ success: false, error: 'Client Secret is required' });

    if (!VALID_PROVIDERS.includes(provider)) {
      return res.status(400).json({ success: false, error: `Invalid provider. Must be one of: ${VALID_PROVIDERS.join(', ')}` });
    }

    const existing = await prisma.sSOConfig.findFirst({ where: { businessId, provider } });
    if (existing) return res.status(409).json({ success: false, error: `${provider} SSO already configured. Update or delete it.` });

    const config = await prisma.sSOConfig.create({
      data: { businessId, provider, clientId, clientSecret, domain: domain || null },
    });

    res.status(201).json({
      success: true,
      data: {
        config: { id: config.id, provider: config.provider, clientId: config.clientId, domain: config.domain, enabled: config.enabled },
      },
    });
  } catch (err) {
    console.error('Create SSO config error:', err);
    res.status(500).json({ success: false, error: 'Failed to create SSO config' });
  }
});

// PUT /api/sso/:id - Update SSO config
router.put('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const { clientId, clientSecret, domain, enabled } = req.body;

    const existing = await prisma.sSOConfig.findFirst({ where: { id: req.params.id, businessId } });
    if (!existing) return res.status(404).json({ success: false, error: 'SSO config not found' });

    const config = await prisma.sSOConfig.update({
      where: { id: existing.id },
      data: {
        ...(clientId !== undefined && { clientId }),
        ...(clientSecret !== undefined && { clientSecret }),
        ...(domain !== undefined && { domain }),
        ...(enabled !== undefined && { enabled }),
      },
    });

    res.json({
      success: true,
      data: {
        config: { id: config.id, provider: config.provider, clientId: config.clientId, domain: config.domain, enabled: config.enabled },
      },
    });
  } catch (err) {
    console.error('Update SSO config error:', err);
    res.status(500).json({ success: false, error: 'Failed to update SSO config' });
  }
});

// DELETE /api/sso/:id - Delete SSO config
router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const existing = await prisma.sSOConfig.findFirst({ where: { id: req.params.id, businessId } });
    if (!existing) return res.status(404).json({ success: false, error: 'SSO config not found' });

    await prisma.sSOConfig.delete({ where: { id: existing.id } });
    res.json({ success: true, message: 'SSO config deleted' });
  } catch (err) {
    console.error('Delete SSO config error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete SSO config' });
  }
});

// GET /api/sso/auth/:provider - Initiate SSO login (generates redirect URL)
router.get('/auth/:provider', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const provider = req.params.provider as Provider;
    if (!VALID_PROVIDERS.includes(provider)) {
      return res.status(400).json({ success: false, error: `OAuth flow not implemented for ${provider}` });
    }

    const config = await prisma.sSOConfig.findFirst({
      where: { businessId, provider, enabled: true },
    });
    if (!config) return res.status(404).json({ success: false, error: `${provider} SSO not configured or disabled` });

    let endpoints: ProviderEndpoints;
    try {
      endpoints = getProviderEndpoints(provider, config.domain);
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err.message });
    }

    const state = signState({ businessId, provider, exp: Date.now() + STATE_TTL_MS, nonce: crypto.randomBytes(16).toString('hex') });
    const redirectUri = getRedirectUri(req, provider);

    const scopes: Record<Provider, string> = {
      google: 'openid email profile',
      github: 'read:user user:email',
      microsoft: 'openid email profile',
      okta: 'openid email profile',
      auth0: 'openid email profile',
    };

    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes[provider],
      state,
    });
    if (provider === 'google') params.set('access_type', 'offline');
    if (provider === 'microsoft') params.set('response_mode', 'query');

    res.json({ success: true, data: { authUrl: `${endpoints.authorize}?${params.toString()}`, state } });
  } catch (err) {
    console.error('SSO auth error:', err);
    res.status(500).json({ success: false, error: 'Failed to initiate SSO' });
  }
});

// GET /api/sso/callback/:provider - OAuth callback handler
router.get('/callback/:provider', async (req: Request, res: Response) => {
  try {
    const provider = req.params.provider as Provider;
    if (!VALID_PROVIDERS.includes(provider)) {
      return res.status(400).json({ success: false, error: `Unsupported SSO provider: ${provider}` });
    }

    const { code, state } = req.query;
    if (typeof state !== 'string' || !state) {
      return res.status(400).json({ success: false, error: 'Missing OAuth state' });
    }

    const payload = verifyState(state, provider);
    if (!payload) {
      return res.status(400).json({ success: false, error: 'Invalid or expired OAuth state' });
    }
    if (typeof code !== 'string' || !code) {
      return res.status(400).json({ success: false, error: 'Authorization code not received' });
    }
    if (req.query.error) {
      return res.status(400).json({ success: false, error: String(req.query.error_description || req.query.error) });
    }

    const config = await prisma.sSOConfig.findFirst({
      where: { businessId: payload.businessId, provider, enabled: true },
    });
    if (!config) {
      return res.status(404).json({ success: false, error: `${provider} SSO not configured or disabled` });
    }

    let endpoints: ProviderEndpoints;
    try {
      endpoints = getProviderEndpoints(provider, config.domain);
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err.message });
    }

    const redirectUri = getRedirectUri(req, provider);
    const tokenBody: Record<string, string> = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    };

    const tokenResponse = await fetchJson(endpoints.token, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(tokenBody).toString(),
    });
    const accessToken = tokenResponse?.access_token;
    if (!accessToken || typeof accessToken !== 'string') {
      return res.status(401).json({ success: false, error: 'Failed to obtain provider access token' });
    }

    let profile: any = await fetchJson(endpoints.userinfo, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'User-Agent': 'BizzAuto-SSO',
      },
    });

    // GitHub /user only returns the public email; fetch primary verified email explicitly.
    if (provider === 'github' && !profile?.email) {
      const emails = await fetchJson('https://api.github.com/user/emails', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'BizzAuto-SSO',
        },
      });
      const primary = Array.isArray(emails) ? emails.find((e: any) => e.primary && e.verified) : null;
      if (primary?.email) profile = { ...profile, email: primary.email };
    }

    const email = (profile?.email || profile?.preferred_username || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ success: false, error: 'Identity provider did not return a valid email address' });
    }

    if (config.domain) {
      const allowed = config.domain.trim().toLowerCase().replace(/^@/, '');
      const emailDomain = email.split('@')[1];
      if (emailDomain !== allowed && !emailDomain.endsWith(`.${allowed}`)) {
        return res.status(403).json({ success: false, error: `Email domain is not allowed for this SSO configuration` });
      }
    }

    const providerIdField = provider === 'github' ? 'githubId' : provider === 'google' ? 'googleId' : null;
    const providerId = profile?.sub || (profile?.id != null ? String(profile.id) : null);
    const name = (profile?.name || profile?.login || email.split('@')[0] || '').toString().trim();

    const userWhere: any = providerIdField && providerId
      ? { OR: [{ email }, { [providerIdField]: providerId }] }
      : { email };

    let user = await prisma.user.findFirst({ where: userWhere });
    if (user && !user.isActive) {
      return res.status(403).json({ success: false, error: 'Your account has been suspended. Contact support.' });
    }

    if (!user) {
      user = await prisma.user.create({
        data: {
          email,
          name,
          businessId: payload.businessId,
          role: 'USER',
          isActive: true,
          isVerified: true,
          ...(providerIdField && providerId ? { [providerIdField]: providerId } : {}),
        },
      });
    } else {
      const updateData: any = { lastLoginAt: new Date(), isVerified: true };
      if (providerIdField && providerId && !user[providerIdField]) updateData[providerIdField] = providerId;
      if (!user.name && name) updateData.name = name;
      user = await prisma.user.update({ where: { id: user.id }, data: updateData });
    }

    const tokenPayload = { id: user.id, email: user.email, businessId: user.businessId, role: user.role };
    const token = generateToken(tokenPayload);
    const refreshToken = generateRefreshToken(tokenPayload);

    // Return tokens in the response body (never in a redirect URL) to avoid leaking them
    // through browser history, Referer headers, or reverse-proxy access logs.
    res.json({
      success: true,
      message: 'SSO authentication successful',
      data: {
        provider,
        token,
        refreshToken,
        user: { id: user.id, email: user.email, name: user.name, role: user.role, businessId: user.businessId },
      },
    });
  } catch (err: any) {
    console.error('SSO callback error:', err);
    res.status(401).json({ success: false, error: err?.message || 'SSO callback failed' });
  }
});

export default router;
