import rateLimit from 'express-rate-limit';
import { Request, Response, NextFunction } from 'express';
import { createHybridStore } from './rate-limit-store.js';

const speedTracker: Record<string, { count: number; windowStart: number }> = {};

/**
 * Paths that must never be caught by the global API limiter:
 * health probes, third-party webhooks (Meta/WhatsApp/Evolution/Razorpay/
 * lead providers) and browser CORS preflights.
 */
function isExemptFromGlobalLimit(req: Request): boolean {
  // Normalize whether the middleware is mounted under /api or invoked directly.
  const p = (req.path || '').replace(/^\/api(?=\/|$)/, '');
  if (p.startsWith('/health')) return true;
  // Public webhook receivers (WhatsApp/Evolution/Dograh/Razorpay/reviews).
  // Deliberately does NOT match authenticated CRUD paths like /webhooks or
  // /leads/webhook-secret.
  if (/\/webhook(\/|$)/.test(p)) return true;
  // Public lead-capture webhooks: /leads/{indiamart,justdial,facebook,instagram}/:businessId
  if (/^\/leads\/(indiamart|justdial|facebook|instagram)\//.test(p)) return true;
  if (req.method === 'OPTIONS') return true;
  return false;
}

/**
 * Global Rate Limiter - Prevents brute force & DDoS while leaving enough
 * headroom for dashboard polling, office NATs and normal API traffic.
 * 3000 requests per 15 minutes per IP.
 */
export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3000,
  message: { success: false, error: 'Too many requests. Please try again later.', code: 'RATE_LIMIT_EXCEEDED' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('global'),
  skip: isExemptFromGlobalLimit,
});

/**
 * Write/mutation limiter for high-volume business data routes.
 * 1500 mutations per 15 minutes per IP.
 */
export const writeRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1500,
  message: { success: false, error: 'Too many write requests. Please slow down.', code: 'WRITE_RATE_LIMIT_EXCEEDED' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('write'),
  skip: isExemptFromGlobalLimit,
});

/**
 * Auth Rate Limiter - General auth endpoint protection.
 * 300 requests per 15 minutes per IP; sensitive auth routes in auth.ts apply
 * their own strict limiters.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { success: false, error: 'Too many auth attempts. Please try again in 15 minutes.', code: 'AUTH_RATE_LIMIT_EXCEEDED' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('auth'),
  skip: (req) => {
    // Skip rate limiting for SUPER_ADMIN and OWNER roles
    const userRole = (req as any).user?.role;
    const exemptRoles = ['SUPER_ADMIN', 'OWNER'];
    return exemptRoles.includes(userRole);
  },
});

/**
 * Login Specific Rate Limiter - Strict (used on login route).
 * 20 attempts per 15 minutes per IP; account lockout handles failed logins.
 */
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success: false, error: 'Too many login attempts. Please try again later.', code: 'LOGIN_LOCKED' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('login'),
  skip: (req) => {
    const userRole = (req as any).user?.role;
    const exemptRoles = ['SUPER_ADMIN', 'OWNER'];
    return exemptRoles.includes(userRole);
  },
});

/**
 * API Rate Limiter - For public APIs
 * 300 requests per minute per IP
 */
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  message: { success: false, error: 'Too many API requests. Please slow down.', code: 'API_RATE_LIMIT_EXCEEDED' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('api'),
});

/**
 * File Upload Rate Limiter
 * 120 uploads per hour
 */
export const uploadRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 120,
  message: { success: false, error: 'Upload limit reached. Please try again later.', code: 'UPLOAD_LIMIT_EXCEEDED' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('upload'),
});

/**
 * Speed Limiter - Only affects very aggressive request bursts (>30 req/sec
 * from a single IP). Normal dashboard/API traffic is never delayed.
 */
export const speedLimiter = (req: Request, res: Response, next: NextFunction) => {
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const windowMs = 1000; // 1 second window

  if (!speedTracker[ip]) {
    speedTracker[ip] = { count: 0, windowStart: now };
  }

  const tracker = speedTracker[ip];
  if (now - tracker.windowStart > windowMs) {
    tracker.count = 0;
    tracker.windowStart = now;
  }

  tracker.count++;

  if (tracker.count > 30) {
    const delay = Math.min((tracker.count - 30) * 100, 300);
    setTimeout(next, delay);
  } else {
    next();
  }
};

/**
 * Webhook Rate Limiter - For external webhooks
 * 600 requests per minute
 */
export const webhookRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  message: { success: false, error: 'Webhook rate limit exceeded.', code: 'WEBHOOK_RATE_LIMIT' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('webhook'),
  keyGenerator: (req) => req.body?.webhookSecret || 'unknown',
});

/**
 * Password Reset Rate Limiter - Strict
 */
export const passwordResetRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  message: { success: false, error: 'Password reset limit reached. Try again in an hour.', code: 'PASSWORD_RESET_LIMIT' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('password-reset'),
});

/**
 * OTP Rate Limiter - Strict
 */
export const otpRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: { success: false, error: 'OTP request limit reached. Try again in 10 minutes.', code: 'OTP_LIMIT' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('otp'),
});

/**
 * AI API Rate Limiter - Guards expensive AI calls.
 * 120 requests per minute per IP.
 */
export const aiApiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: { success: false, error: 'AI request limit reached. Please wait.', code: 'AI_RATE_LIMIT' },
  standardHeaders: true,
  legacyHeaders: false,
  store: createHybridStore('ai'),
});

/**
 * Create dynamic rate limiter
 */
export const createDynamicRateLimiter = (max: number, windowMs: number, prefix = 'dynamic') => {
  return rateLimit({
    windowMs,
    max,
    message: { success: false, error: 'Too many requests. Try again later.', code: 'DYNAMIC_RATE_LIMIT' },
    standardHeaders: true,
    legacyHeaders: false,
    store: createHybridStore(prefix),
  });
};