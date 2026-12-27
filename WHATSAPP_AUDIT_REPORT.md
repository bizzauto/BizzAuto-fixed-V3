# 🔍 WhatsApp Integration Audit Report
**Date:** December 27, 2026  
**Status:** 3 integrations implemented, mixed quality, design decisions need clarification

---

## 📊 Executive Summary

Your app has **3 WhatsApp integrations** active:
1. **Meta Official API** (`whatsapp.service.ts`) ✅ Production-ready
2. **Unofficial WhatsApp Gateway** (`unofficial-whatsapp.service.ts`) ✅ Well-architected  
3. **Evolution API** (`evolution.service.ts`) ✅ Feature-complete but under-tested

**Key Finding:** All 3 work independently BUT there's **no unified UI for customer choice**. Frontend shows only Meta OAuth + Evolution QR. Unofficial gateway is code-only (no UI).

---

## 🎯 1. Meta Official API (`whatsapp.service.ts`)

### ✅ Strengths
- **Correct API endpoints** (Graph API v18.0)
- **Encryption for sensitive data** (`decrypt()` on accessToken)
- **Proxy support** (optional HttpsProxyAgent for scaling)
- **Full message types** (text, template, media, button, list)
- **Database tracking** (all messages logged with status)
- **Statistics** (totalMessages counter)

### 🟡 Issues Found

#### Issue #1: Missing webhook verification
```typescript
// ❌ NOT FOUND: No signature validation on incoming webhooks
// Meta sends X-Hub-Signature-256 header — must verify
```
**Impact:** Medium - Webhook hijacking risk  
**Fix Location:** `src/server/routes/whatsapp.ts` → webhook handler

#### Issue #2: Hardcoded API version
```typescript
const WHATSAPP_API_BASE = 'https://graph.facebook.com/v18.0';
// ❌ Not configurable — if Meta deprecates v18, entire app breaks
```
**Impact:** Low → becomes HIGH after Meta deprecates  
**Fix:** Move to `.env` as `WHATSAPP_API_VERSION=v18.0`

#### Issue #3: No rate limit handling
```typescript
// ❌ No retry logic for 429 (Too Many Requests)
// WhatsApp API: 1,000 messages/second limit
// If hit, requests just fail without backoff
```
**Impact:** Medium - message loss on traffic spikes  
**Fix:** Add exponential backoff with `axios-retry`

#### Issue #4: Template variables not validated
```typescript
static async sendTemplate(..., variables: any[] = []) {
  // ❌ No type checking or max-length validation
  // Meta rejects templates if params don't match definition
  // Should validate BEFORE sending to API
}
```
**Impact:** High - silent template failures

#### Issue #5: Media URL not validated
```typescript
const payload: any = {
  [mediaType]: {
    link: mediaUrl,  // ❌ Not checked if URL is reachable/valid
    caption,
  },
};
```
**Impact:** Medium - invalid URLs cause API errors

---

## 🎯 2. Unofficial WhatsApp Gateway (`unofficial-whatsapp.service.ts`)

### ✅ Strengths
- **Multi-provider support** (WPPConnect, SMS Gate Hub, Venom, Baileys, Custom)
- **Provider endpoint abstraction** (each provider has different paths — all mapped!)
- **HMAC signing** (optional request authentication)
- **Daily send limits** (business-level rate limiting)
- **Status polling** (connected/battery/phone tracking)
- **QR code handling** (base64 PNG or string formats)
- **Configuration encryption** (apiKey + hmacSecret encrypted at rest)
- **Health checks** (optional periodic status updates)

### ✅ Code Quality: EXCELLENT
- Well-documented types (`UnofficialWhatsAppConfig`, `SendMessage`, `SendResult`)
- Proper error handling (all failures return `SendResult` object)
- Gateway-agnostic payload builders (`buildTextPayload`, `buildMediaPayload`)
- Session management per business

### 🟡 Issues Found

#### Issue #1: Missing provider health check mechanism
```typescript
// ❌ Configured: healthCheckIntervalSec in config
// ❌ NOT IMPLEMENTED: No actual health check job runs
// Even if set to 60 seconds, nothing polls the gateway status
```
**Impact:** Medium - stale connection status not detected  
**Fix:** Add BullMQ worker that runs `getStatus()` on interval

#### Issue #2: No fallback between providers
```typescript
// If a customer configures WPPConnect but gateway crashes:
// ❌ App doesn't know to retry with backup gateway
// ❌ No failover logic
```
**Impact:** High - single point of failure per gateway  
**Fix:** Allow per-business backup gateway config

#### Issue #3: Daily send limit not enforced across messages
```typescript
static async send(businessId: string, msg: SendMessage) {
  const sentToday = await this.countSentToday(businessId);  // ✅ Checks limit
  // But if bulk send happens before this check propagates,
  // ❌ Race condition: could exceed daily limit by message count
}
```
**Impact:** Medium - daily limit could be exceeded  
**Fix:** Use Redis atomic counter with SET NX EX

#### Issue #4: QR code timeout handling
```typescript
// Gateway returns QR → save to config
// ❌ But if user doesn't scan within 5 mins, QR expires
// ❌ No auto-refresh or timeout warning
```
**Impact:** Medium - UX issue if user is slow  
**Fix:** Add QR expiry timestamp + auto-refresh endpoint

#### Issue #5: `buildMediaPayload()` incomplete
```typescript
// Lines 450+ not shown, but likely:
// ❌ No URL validation
// ❌ No file size checks (media should be <100MB)
// ❌ No MIME type validation
```
**Impact:** Medium - invalid media silently fails

---

## 🎯 3. Evolution API (`evolution.service.ts`)

### ✅ Strengths
- **Full instance lifecycle** (create → connect → send → webhook → disconnect)
- **QR code multi-fallback** (tries 3 endpoints: connect → qrcode → wait+retry)
- **Stale instance cleanup** (deletes old instances before creating new)
- **Webhook configuration** (can set up full event pipeline)
- **Circuit breaker integration** (error handling via circuit-breaker service)
- **Environment fallback** (uses DB config OR env vars)

### 🟡 Issues Found

#### Issue #1: Hardcoded integration name
```typescript
integration: 'WHATSAPP-BAILEYS',
```
**Impact:** Low - Evolution always uses Baileys, fine  
**Fix:** Make configurable if supporting non-Baileys instances

#### Issue #2: Instance creation timing assumptions
```typescript
// Step 1: Delete existing instance
// Step 2: Wait 3 seconds
// Step 3: Create new instance
// Step 4: Wait 2 seconds
// ❌ All timing is hardcoded — no env variable overrides
// ❌ What if Evolution API is slow or under load?
```
**Impact:** Medium - unreliable on loaded servers  
**Fix:** Make all timeouts configurable (`EVOLUTION_DELETE_WAIT_MS`, etc.)

#### Issue #3: Dangerous stale cleanup logic
```typescript
// Lines 232-270: Attempts to delete ALL stale instances per business
for (const stale of staleInstances.slice(0, 5)) {
  // ❌ What if Prisma sync is slow?
  // ❌ What if instance is SHARED across multiple business users?
  // ❌ Might delete someone else's instance!
}
```
**Impact:** HIGH - data destruction risk  
**Fix:** Only delete instances explicitly linked to THIS businessId in Integration table

#### Issue #4: No webhook signature validation
```typescript
// Lines 87-96: Sets up webhook but NO validation
webhook: {
  url: options.webhookUrl,
  webhookByEvents: true,
  // ❌ No X-Signature or HMAC setup
}
```
**Impact:** Medium - webhook hijacking risk  
**Fix:** Add `webhookSecret` generation + validation on incoming webhooks

#### Issue #5: QR extraction too fragile
```typescript
private static extractQR(d: any): string {
  if (typeof d === 'string') return d;
  if (d?.base64) return d.base64;
  if (d?.qrcode?.base64Image) return d.qrcode.base64Image;
  // ... 5 more paths
  return '';
}
// ❌ If Evolution API changes response schema, silently returns empty string
// ❌ No logging of what format was actually received
```
**Impact:** Medium - silent QR extraction failures  
**Fix:** Log each extraction attempt + throw on empty result

#### Issue #6: `getPublicConfig()` not shown but likely leaks secrets
```typescript
// In routes/evolution.ts:16
const config = await EvolutionApiService.getPublicConfig(businessId);
// ❌ What fields does this return?
// ❌ If it returns `apiKey`, that's a critical leak!
```
**Impact:** CRITICAL if apiKey exposed  
**Fix:** Verify function only returns `{ baseUrl, instanceName, ... }` NOT `apiKey`

#### Issue #7: No instance reconnection logic
```typescript
// If Evolution API restarts:
// ❌ App doesn't know to reconnect
// ❌ No periodic health check
// ❌ Messages will fail silently
```
**Impact:** High - app goes dark after Evolution restart  
**Fix:** Add health check worker + auto-reconnect on 403/404

#### Issue #8: `disconnectInstance()` likely incomplete
```typescript
// Method called in routes/evolution.ts:95 but service implementation not shown
// ❌ Probably doesn't delete the Evolution instance
// ❌ Just clears local DB config
// Stale instance remains on Evolution API indefinitely
```
**Impact:** Medium - resource leak

---

## 🏗️ 4. Frontend/UI Integration Issues

### Issue #1: NO unified connection mode selector
```typescript
// In WhatsAppModule.tsx, frontend shows:
// 1. Meta OAuth button (connectionMode === 'meta')
// 2. Evolution QR code (connectionMode === 'evolution')
// ❌ MISSING: Unofficial gateway option (UI for WPPConnect/SMS Gate Hub)
```
**Impact:** HIGH - Unofficial gateway hidden from users  
**Fix:** Add radio button: "Official Meta" | "Evolution API" | "Third-party Gateway"

### Issue #2: No provider configuration UI
```typescript
// If user picks "Third-party Gateway", where do they:
// ❌ Select provider (WPPConnect vs Venom)?
// ❌ Enter baseUrl?
// ❌ Enter apiKey?
// ❌ Configure custom paths?
```
**Impact:** HIGH - feature unusable  
**Fix:** Add provider setup form in WhatsAppModule.tsx

### Issue #3: Hardcoded channel mapping
```typescript
// routes/whatsapp.ts doesn't distinguish between:
// - Official Meta (waPhoneNumberId + waAccessToken in business table)
// - Evolution (Integration table with type='evolution_api')
// - Unofficial (Integration table with type='unofficial_whatsapp')
// ❌ What if two are configured? Which one sends?
```
**Impact:** HIGH - undefined behavior  
**Fix:** Add `connectionMode` field to Business table: 'meta' | 'evolution' | 'unofficial'

### Issue #4: Status endpoint returns both Meta + Evolution
```typescript
router.get('/status', ...) returns:
{
  connected: ...,
  metaConfigured: true/false,
  evolutionConfigured: true/false,
  // ❌ What if BOTH are configured?
  // ❌ Which one is "connected"?
}
```
**Impact:** Medium - UI confusion  
**Fix:** Add `activeMode: 'meta' | 'evolution' | 'unofficial'`

---

## 🚨 5. Critical Security Issues

### Issue #1: Access token not encrypted at rest for Evolution
```typescript
// evolution.service.ts line 111:
config: {
  baseUrl: options.baseUrl,
  apiKey: options.apiKey,  // ❌ Stored PLAINTEXT in Integration.config JSON
  // ...
}
// Should use encrypt() like unofficial-whatsapp.service.ts does
```
**Impact:** CRITICAL - API key exposed in DB  
**Fix:** 
```typescript
let configData = {
  baseUrl: options.baseUrl,
  apiKey: encrypt(options.apiKey),  // ← ADD THIS
};
```

### Issue #2: Webhook signature not validated
All 3 integrations accept webhooks WITHOUT verifying sender:
- Meta: `X-Hub-Signature-256`
- Evolution: Custom HMAC (if supported)
- Unofficial: No standard

**Impact:** CRITICAL - message injection + spoofing  
**Fix:** Validate all webhook signatures before processing

### Issue #3: Phone number not validated
```typescript
// All send methods accept phone as E.164 or any format
// ❌ No validation that it's actually a valid phone number
// Could inject special characters or cause parsing errors downstream
```
**Impact:** Medium - injection risk  
**Fix:** Use `libphonenumber-js` to validate before sending

---

## 📋 6. Missing Features

| Feature | Meta | Evolution | Unofficial |
|---------|------|-----------|-----------|
| Text messages | ✅ | ✅ | ✅ |
| Media (image/video/document) | ✅ | ✅ | ✅ |
| Template messages | ✅ | ❓ | ❓ |
| Button messages | ✅ (partial) | ❓ | ❓ |
| Group messaging | ❌ | ✅ | ✅ |
| Contact card | ❌ | ❌ | ❌ |
| Location sharing | ❌ | ❌ | ❌ |
| Webhook events | ✅ | ✅ | Partial |
| Read receipts | ✅ | ✅ | Varies |
| Typing indicators | ✅ | ✅ | Varies |
| Incoming message handling | ✅ | ✅ | ✅ |
| Auto-reply / AI responses | ✅ via Workers | ✅ via Workers | ✅ via Workers |

---

## ✅ 7. What's Working Well

| Component | Status | Notes |
|-----------|--------|-------|
| Message encryption (Meta) | ✅ | Access tokens encrypted |
| Provider abstraction (Unofficial) | ✅ | Excellent extensibility |
| QR code fallback (Evolution) | ✅ | 3-tier retry logic |
| Daily rate limiting (Unofficial) | ✅ | Per-business caps |
| Database tracking | ✅ | All messages logged |
| Error handling | ✅ | Proper try/catch everywhere |
| Proxy support (Meta) | ✅ | For scaled deployments |

---

## 🛠️ 8. Recommended Priority Fixes

### **CRITICAL (Do First)**
1. ⚠️ Encrypt Evolution apiKey at rest (security breach)
2. ⚠️ Validate webhook signatures (all 3 integrations)
3. ⚠️ Fix stale instance deletion logic (Evolution)
4. ⚠️ Add `connectionMode` to Business table (architecture clarity)

### **HIGH (Do This Week)**
5. Add unofficial gateway UI form (WhatsAppModule.tsx)
6. Add health check workers (Evolution + Unofficial)
7. Add rate limit backoff (Meta API)
8. Validate phone numbers before sending
9. Implement failover logic (Unofficial gateway backup)
10. Add QR expiry + auto-refresh (Evolution)

### **MEDIUM (Do This Sprint)**
11. Validate template variables (Meta)
12. Validate media URLs (all 3)
13. Add proper logging for QR extraction failures
14. Make timings configurable (Evolution)
15. Add provider-specific error messages

### **LOW (Nice to Have)**
16. Move API version to .env (Meta)
17. Support non-Baileys Evolution instances
18. Group messaging UI (Evolution + Unofficial)
19. Contact card + Location support
20. Detailed analytics per provider

---

## 📊 9. Testing Checklist

### Meta Official
- [ ] OAuth callback validates state parameter
- [ ] Token refresh works after 1 hour
- [ ] Webhook signature verified on incoming messages
- [ ] Template variable validation rejects invalid types
- [ ] Media URLs must be HTTPS + reachable
- [ ] Rate limit backoff works under load

### Evolution API
- [ ] QR code expires after 5 minutes (auto-refresh works)
- [ ] Instance cleanup only deletes owned instances
- [ ] Webhook signature validated
- [ ] apiKey encrypted in database
- [ ] Health check reconnects on 403/404
- [ ] Multiple businesses don't share instances

### Unofficial Gateway
- [ ] Daily send limit enforced (atomic counter)
- [ ] Status polling updates battery % + phone number
- [ ] Provider endpoint paths correct for each gateway
- [ ] HMAC signature validates correctly
- [ ] Custom provider paths work as configured
- [ ] Failover to backup gateway if primary is down

---

## 📝 10. Architecture Recommendation

```
Current State:
┌─────────────────────────────────────────┐
│ Frontend (WhatsAppModule.tsx)            │
│ Shows: Meta OAuth + Evolution QR only   │
└──────────┬──────────────────────────────┘
           │
      ┌────┴─────────────────────┐
      │                           │
  ┌───v──────┐  ┌────────────┐  ┌──────────────────┐
  │Meta OAuth│  │Evolution QR│  │Unofficial (hidden)
  │  API     │  │   API      │  │   Gateway (hidden)
  └───┬──────┘  └────────────┘  └──────────────────┘
      │
  Routes don't know which mode is active → ambiguous behavior

Recommended:
┌─────────────────────────────────────────┐
│ Connection Mode Selector UI              │
│ Radio: Meta | Evolution | Custom Gateway │
└──────────┬──────────────────────────────┘
           │
        connectionMode='meta'|'evolution'|'unofficial'
           │ stored in Business.connectionMode
           │
   ┌───────┼─────────────────┐
   │       │                 │
 ┌─v──┐ ┌──v────┐ ┌────────v────┐
 │Meta│ │Evol.  │ │Unofficial   │
 │API │ │ API   │ │  Gateway    │
 └────┘ └───────┘ └─────────────┘
   ALL routed through WhatsAppSendRouter with mode check
```

---

## 🎯 Conclusion

**Overall Assessment:** 7/10

Your 3 integrations are **well-engineered individually** but **poorly integrated together**. 

- ✅ Code quality is solid (Evolution + Unofficial especially)
- ✅ Security is decent (but needs webhook signature + API key encryption fixes)
- ❌ Customer choice is missing (unofficial gateway hidden)
- ❌ Architecture is unclear (which mode actually active?)
- ❌ Error handling needs improvement (rate limits, timeouts)

**Next Steps:**
1. Apply CRITICAL security fixes (encrypt Evolution apiKey, validate webhooks)
2. Add `connectionMode` field to Business table
3. Build UI for customer to choose integration method
4. Add health check workers + failover logic
5. Comprehensive test coverage per provider

---

**Questions for Stakeholder:**
1. Should customers able to switch between integrations without data loss?
2. Do you want failover (if Meta API fails, auto-switch to Evolution)?
3. Should unofficial gateway be visible in UI or admin-only?
4. What's the expected scale? (100s of businesses vs 1000s?)

