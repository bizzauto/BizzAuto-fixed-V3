# Facebook Leads & Instagram Leads Integration Audit
**Date:** Dec 27, 2026  
**Status:** ⚠️ **PARTIAL** - Backend fully functional, UI needs enhancement for proper captioning and display

---

## Executive Summary

**The Good:** ✅
- Facebook and Instagram lead capture services are **fully implemented and working**
- Leads flow into the CRM system correctly
- Auto-reply via WhatsApp and Email works
- Lead filtering by source works in backend
- Leads appear in CRM contacts list

**The Problems:** ⚠️
- **Facebook/Instagram leads not prominently CAPTIONED in UI** - no badges/icons showing source
- **Lead source columns not highlighted** in key pages (CRM, Dashboard, Reports)
- **Campaign-specific metadata not displayed** (Facebook Form ID, Ad ID, Campaign ID, Instagram username)
- **Dashboard doesn't show lead breakdown by source** - all sources lumped together
- **Reports page has mock data**, not real Facebook/Instagram lead stats
- **Source filter not accessible** in all views where it should be

---

## Detailed Audit Findings

### 1. ✅ Backend - Lead Capture Works Perfectly

**File:** `src/server/services/lead-capture.service.ts`

**Status:** ✅ **FULLY FUNCTIONAL**

```typescript
// Facebook Leads Capture (Lines 199-266)
static async captureFacebookLead(businessId, leadData) {
  ✅ Creates contact with source: 'facebook_ads'
  ✅ Captures formId, adId, campaignId in metadata
  ✅ Sends WhatsApp welcome message
  ✅ Sends email notification
  ✅ Creates activity log
  ✅ Triggers workflows
  ✅ Tags contact with 'Facebook', 'Lead', 'Paid Ad'
}

// Instagram Leads Capture (Lines 271-336)
static async captureInstagramLead(businessId, leadData) {
  ✅ Creates contact with source: 'instagram_ads'
  ✅ Captures username, formId, adId in metadata
  ✅ Sends WhatsApp welcome message
  ✅ Sends email notification
  ✅ Creates activity log
  ✅ Triggers workflows
  ✅ Tags contact with 'Instagram', 'Lead', 'Paid Ad'
}
```

**Data Captured:**
- Facebook: `{ name, phone, email, formId, adId, campaignId, customFields }`
- Instagram: `{ name, phone, email, username, formId, adId }`

---

### 2. ⚠️ API Routes - Webhooks Work, But Need Better Error Handling

**File:** `src/server/routes/leads.ts`

**Status:** ✅ **WORKS** | ⚠️ **Could be better**

```typescript
// Facebook Webhook (Lines 101-143)
router.post('/facebook/:businessId', leadCaptureLimiter, validateWebhook, async (req, res) => {
  ✅ Receives leads from Facebook
  ✅ Rate limited
  ✅ Webhook validated
  ⚠️ Error handling basic - should log to analytics
  ⚠️ No duplicate detection (relies on LeadCaptureService)
});

// Instagram Webhook (Lines 139-175)
router.post('/instagram/:businessId', leadCaptureLimiter, validateWebhook, async (req, res) => {
  ✅ Receives leads from Instagram
  ✅ Rate limited
  ✅ Webhook validated
  ⚠️ Error handling basic
});

// Get All Leads (Lines 259-327)
router.get('/', authenticate, async (req, res) => {
  ✅ Filters by source (?source=facebook_ads)
  ✅ Paginates results
  ✅ Returns contact data
  ✅ Includes metadata with campaign info
});

// Lead Stats (Lines 330-375)
router.get('/stats', authenticate, async (req, res) => {
  ✅ Groups leads by source
  ✅ Shows month-by-month breakdown
  ⚠️ Returns raw data, frontend needs to format
});
```

**Issues Found:**
- No real-time source breakdown query - frontend must do post-processing
- Stats endpoint doesn't return lead quality metrics per source

---

### 3. ⚠️ Lead Display - Missing Source Captions

**File:** `src/components/LeadGenerationPage.tsx`

**Status:** ✅ **Leads Display** | ⚠️ **Missing Captions**

**What Works:**
```typescript
// Line 10: Source colors defined
const SC = {
  indiamart: '#FF6B00',
  justdial: '#FFD700',
  facebook_ads: '#1877F2',    // ✅ Blue for Facebook
  instagram_ads: '#E4405F',   // ✅ Pink for Instagram
  whatsapp: '#25D366',
  manual: '#6B7280',
  website: '#8B5CF6',
  referral: '#10B981',
  google_ads: '#4285F4'
};

// Line 37: Filter by source works
const [fSrc, setFSrc] = useState('all');
if(fSrc !== 'all') p.set('source', fSrc);
```

**What's Missing:**
```typescript
// ❌ NO source badge/icon in lead row display
// ❌ NO campaign/form ID shown in table
// ❌ NO "From Facebook Ad Campaign X" caption
// ❌ NO source filter dropdown in UI

// Current table shows:
// Name | Phone | Email | Company | Location | Product | Supplier | Source(?) | Tags | Deal Value | Date

// Should show:
// [FB Badge] Name | Phone | Email | Company | Campaign: "Summer Sale" | Tags | Action
```

**Missing UI Elements:**
1. Source badge with icon in each row
2. Campaign name from metadata
3. Form name from metadata
4. Ad name from metadata
5. Quick filter buttons (Instagram | Facebook | WhatsApp | etc.)

---

### 4. ⚠️ CRM Page - Leads Show But Source Not Prominent

**File:** `src/components/CRMPage.tsx`

**Status:** ✅ **Leads appear in CRM** | ⚠️ **Source field hidden**

**What Works:**
```typescript
// Contacts fetched and displayed
// Leads have source field in data
// Can filter by tags (which include 'Facebook', 'Instagram')
```

**What's Missing:**
```typescript
// ❌ Source column not shown in contacts table
// ❌ No source badge on contact cards
// ❌ No "From Facebook Lead Ad" indicator
// ❌ No campaign/ad info tooltip

// Contact card should show:
// [Facebook] John Doe | 9999999999
//  From: "Summer Sale Ad" | Form: "Lead Magnet"
//  Tags: Facebook, Lead, Paid Ad
```

---

### 5. ⚠️ Dashboard - Lead Stats Don't Show Source Breakdown

**File:** `src/components/DashboardPage.tsx`

**Status:** ✅ **Shows total leads** | ❌ **No source breakdown**

```typescript
// Lines 262-264: Shows total leads today
const [dashboardRes, leadsRes] = await Promise.all([
  analyticsAPI.dashboard(),
  leadsAPI.list({ limit: 4 })  // ✅ Fetches recent leads
]);

// ❌ PROBLEM: Doesn't break down by source
// Shows: "22 leads today"
// Should show: "5 from Facebook | 3 from Instagram | 7 from WhatsApp | 7 from IndiaMART"
```

**Missing:**
1. Lead source pie chart on dashboard
2. "Top lead source" indicator
3. Lead quality metrics per source (conversion rate, response rate)
4. Real-time lead alerts showing source

---

### 6. ⚠️ Reports Page - Mock Data Only

**File:** `src/components/ReportsPage.tsx`

**Status:** ⚠️ **Has mock data** | ❌ **Not using real Facebook/Instagram leads**

```typescript
// Lines 63-66: MOCK data
const mockData = [
  { source: 'WhatsApp', spend: 5000, revenue: 125000, roi: 2400 },
  { source: 'Instagram', spend: 8000, revenue: 85000, roi: 963 },  // ⚠️ MOCK
  { source: 'Google Ads', spend: 15000, revenue: 180000, roi: 1100 },
  { source: 'Facebook', spend: 10000, revenue: 95000, roi: 850 },   // ⚠️ MOCK
  { source: 'Email', spend: 2000, revenue: 65000, roi: 3150 },
];

// ❌ Should fetch real lead data grouped by source
const sourceStats = await leadsAPI.stats(); // Returns real data
```

**Missing Implementation:**
1. Real source breakdown query in backend
2. Lead quality metrics (conversion rate, avg deal value, response time)
3. ROI calculation per source (revenue from deals ÷ lead acquisition cost)
4. Trend analysis (this month vs last month per source)

---

### 7. ⚠️ Database Schema - Metadata Exists But Underutilized

**File:** `prisma/schema.prisma`

**Current Contact Model:**
```prisma
model Contact {
  id          String     @id @default(cuid())
  businessId  String
  name        String
  phone       String
  email       String?
  company     String?
  source      String     // ✅ 'facebook_ads', 'instagram_ads', etc.
  tags        String[]   // ✅ 'Facebook', 'Lead', 'Paid Ad'
  metadata    Json?      // ✅ Stores: formId, adId, campaignId, username
  ...
}
```

**What's Being Stored:**
```json
// Facebook Lead metadata
{
  "formId": "12345",
  "adId": "67890",
  "campaignId": "campaign_name",
  "customFields": { ... },
  "capturedAt": "2026-12-27T13:00:00Z"
}

// Instagram Lead metadata
{
  "username": "@prospectname",
  "formId": "12345",
  "adId": "67890",
  "capturedAt": "2026-12-27T13:00:00Z"
}
```

**What's NOT Being Used:**
- Form name (only formId stored)
- Campaign name display (stored but not shown)
- Lead quality scoring by source
- Facebook/Instagram specific metrics

---

## Issues Summary

| Issue | Severity | Location | Impact |
|-------|----------|----------|--------|
| **Lead source not captioned in UI** | 🔴 High | LeadGenerationPage, CRM | Users can't see which leads from Facebook/Instagram |
| **No source badge/icon** | 🟡 Medium | All lead displays | Confusing which source each lead came from |
| **Campaign info not displayed** | 🟡 Medium | LeadGenerationPage, CRM | Can't see which campaign generated the lead |
| **Dashboard no source breakdown** | 🟡 Medium | Dashboard | Can't see which source is most effective |
| **Reports uses mock data** | 🟡 Medium | Reports | No real ROI analysis per source |
| **No source filter UI** | 🟡 Medium | LeadGenerationPage | Hard to find Facebook/Instagram leads specifically |
| **Metadata underutilized** | 🟢 Low | Database | Data exists but not displayed |

---

## Fix Checklist

### Phase 1: Quick Wins (High Impact, Low Effort)
- [ ] Add source badge/icon to each lead row in LeadGenerationPage
- [ ] Add source column to CRM page contact table
- [ ] Show campaign name in lead cards (from metadata)
- [ ] Add quick filter buttons: "Facebook | Instagram | WhatsApp | All"
- [ ] Show source color dot next to contact name

### Phase 2: Dashboard Enhancement (Medium Effort)
- [ ] Add "Lead Source Breakdown" pie chart to dashboard
- [ ] Show "Top lead source this week" indicator
- [ ] Add "New leads by source" chart
- [ ] Show conversion rate per source

### Phase 3: Reports Integration (Medium Effort)
- [ ] Replace mock data with real lead statistics
- [ ] Query actual leads grouped by source
- [ ] Calculate conversion metrics per source
- [ ] Show trend comparison (month over month)
- [ ] Add ROI calculation if deal data available

### Phase 4: Advanced (Nice to Have)
- [ ] Lead quality scoring per source
- [ ] Source-specific campaign performance
- [ ] Lead response time by source
- [ ] Cost per lead calculation
- [ ] Export leads filtered by source

---

## Code Examples for Fixes

### Fix 1: Add Source Badge to Lead Row

**File:** `src/components/LeadGenerationPage.tsx`

```typescript
// Add after line 300 in lead display table
const sourceIcon = {
  facebook_ads: '📘',
  instagram_ads: '📷',
  indiamart: '🏪',
  justdial: '📞',
  whatsapp: '💬',
  website: '🌐'
};

const sourceLabel = {
  facebook_ads: 'Facebook Ad',
  instagram_ads: 'Instagram Ad',
  indiamart: 'IndiaMART',
  justdial: 'JustDial',
  whatsapp: 'WhatsApp',
  website: 'Website'
};

// In table row:
<td className="px-4 py-2">
  <div className="flex items-center gap-2">
    <span className="text-lg">{sourceIcon[lead.source] || '📌'}</span>
    <div>
      <p className="font-medium">{sourceLabel[lead.source]}</p>
      {lead.metadata?.campaignId && (
        <p className="text-xs text-gray-500">{lead.metadata.campaignId}</p>
      )}
    </div>
  </div>
</td>
```

### Fix 2: Add Source Filter Buttons

**File:** `src/components/LeadGenerationPage.tsx`

```typescript
// Add after line 200 (before leads table)
const sourceButtons = [
  { id: 'all', label: 'All Leads', count: leads.length },
  { id: 'facebook_ads', label: '📘 Facebook', count: leads.filter(l => l.source === 'facebook_ads').length },
  { id: 'instagram_ads', label: '📷 Instagram', count: leads.filter(l => l.source === 'instagram_ads').length },
  { id: 'whatsapp', label: '💬 WhatsApp', count: leads.filter(l => l.source === 'whatsapp').length },
  { id: 'indiamart', label: '🏪 IndiaMART', count: leads.filter(l => l.source === 'indiamart').length },
];

// Render buttons:
<div className="flex gap-2 mb-4 overflow-x-auto pb-2">
  {sourceButtons.map(btn => (
    <button
      key={btn.id}
      onClick={() => setFSrc(btn.id)}
      className={`px-4 py-2 rounded-lg whitespace-nowrap font-medium transition-all ${
        fSrc === btn.id
          ? 'bg-blue-500 text-white'
          : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
      }`}
    >
      {btn.label} ({btn.count})
    </button>
  ))}
</div>
```

### Fix 3: Backend - Real Source Stats Query

**File:** `src/server/routes/leads.ts`

```typescript
// Update /stats endpoint (line 333)
router.get('/stats', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const businessId = req.user.businessId;

    const [totalLeads, leadsBySource, leadsByMonth] = await Promise.all([
      prisma.contact.count({ where: { businessId } }),
      prisma.contact.groupBy({
        by: ['source'],
        where: { businessId },
        _count: true,
        _sum: { dealValue: true },  // ✅ ADD: Sum deal values by source
        orderBy: { _count: { source: 'desc' } },
      }),
      prisma.contact.groupBy({
        by: ['createdAt'],
        where: { businessId },
        _count: true,
      }),
    ]);

    // ✅ NEW: Get conversion metrics per source
    const sourceMetrics = await Promise.all(
      leadsBySource.map(async (src) => {
        const deals = await prisma.deal.count({
          where: {
            businessId,
            contact: { source: src.source }
          }
        });
        return {
          source: src.source,
          totalLeads: src._count,
          deals,
          conversionRate: src._count > 0 ? ((deals / src._count) * 100).toFixed(2) : 0,
          totalValue: src._sum.dealValue || 0,
          avgDealValue: src._count > 0 ? (src._sum.dealValue || 0) / src._count : 0,
        };
      })
    );

    res.json({
      success: true,
      data: {
        totalLeads,
        leadsBySource: sourceMetrics,  // ✅ CHANGED: Now includes metrics
        leadsByMonth: leadsByMonthAggregated,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});
```

---

## Testing Checklist

After implementing fixes, verify:

### LeadGenerationPage
- [ ] Facebook leads show with 📘 badge and "Facebook Ad" label
- [ ] Instagram leads show with 📷 badge and "Instagram Ad" label
- [ ] Campaign name visible under source label
- [ ] Click "📘 Facebook" button filters to only Facebook leads
- [ ] Lead count shows correct numbers per source
- [ ] Source column is sortable and filterable

### CRM Page
- [ ] New contacts show source badge
- [ ] Can filter contacts by source
- [ ] Campaign info visible in contact details
- [ ] "From Facebook Ad" indicator shows

### Dashboard
- [ ] Pie chart shows lead breakdown by source
- [ ] Facebook and Instagram leads counted correctly
- [ ] "Top lead source" shows which source has most leads
- [ ] Numbers match LeadGenerationPage counts

### Reports
- [ ] Real data shown instead of mock
- [ ] Facebook/Instagram ROI calculated
- [ ] Conversion rate per source displayed
- [ ] Trend comparison works

---

## Migration Plan

**Step 1:** Add UI badges (1-2 hours)
- LeadGenerationPage source badge
- CRM page source column
- Filter buttons

**Step 2:** Enhance Dashboard (2-3 hours)
- Add pie chart
- Add trend indicators
- Real data queries

**Step 3:** Update Reports (2-3 hours)
- Replace mock data
- Add source metrics
- Conversion calculations

**Step 4:** Testing & QA (1-2 hours)
- Verify all source filtering works
- Check data accuracy
- Mobile responsiveness

**Total:** 6-10 hours

---

## Deployment Notes

**Database:** No schema changes needed - all data already exists in `metadata` field

**API:** Minimal changes - just enhanced /stats endpoint

**Frontend:** UI improvements only - no breaking changes

**Backward Compatibility:** ✅ Full - existing leads continue to work

---

## Summary

**Current State:** ✅ Facebook and Instagram leads ARE being captured and stored correctly

**Problem:** ⚠️ Users can't easily SEE and MANAGE these leads because:
1. No source captions/badges in UI
2. Campaign info not displayed
3. Dashboard doesn't break down by source
4. Reports use mock data

**Solution:** Add proper UI captioning and source breakdown throughout the app

**Priority:** 🟡 Medium - Functionality works but discoverability is poor

**Effort:** 🟢 Low-Medium (6-10 hours)

---

## Contact Data Flow

```
Facebook Lead Webhook
  ↓
LeadCaptureService.captureFacebookLead()
  ↓
Contact created: { source: 'facebook_ads', tags: ['Facebook', 'Lead'], metadata: { campaignId, formId, adId } }
  ↓
Activity logged + WhatsApp/Email sent
  ↓
Workflow triggered
  ↓
Contact appears in:
  ✅ CRM Contacts list
  ✅ LeadGenerationPage
  ✅ Dashboard (but not broken down by source)
  ⚠️ Reports (mock data only)
  ✅ Export/Bulk Reply
  
✅ User can filter by: source, tags, search
⚠️ User CANNOT see: campaign name, source badge, source-specific stats
```

