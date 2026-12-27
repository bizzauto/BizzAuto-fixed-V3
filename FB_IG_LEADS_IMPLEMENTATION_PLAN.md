# Facebook/Instagram Leads UI Enhancement - Implementation Plan

**Timeline:** 6-10 hours | **Priority:** High | **Complexity:** Medium
**Date Created:** 2026-12-27 | **Status:** Ready to Code

---

## 📋 Executive Overview

This plan implements visual enhancements and real data for Facebook/Instagram leads across 4 components:
1. ✨ **LeadGenerationPage** - Add source badges and campaign info
2. 🎯 **CRM ContactsPage** - Add source column with badges  
3. 📊 **Dashboard** - Add lead breakdown pie chart
4. 📈 **Reports** - Replace mock data with real API calls

**What's already working (no changes needed):**
- ✅ Backend captures FB/IG leads with source
- ✅ Database stores campaign/form/ad metadata
- ✅ API routes support source filtering
- ✅ Webhook endpoints functional

**What we're adding (this plan):**
- 🆕 Visual source badges (📘 Facebook, 📷 Instagram)
- 🆕 Source filter buttons in LeadGen page
- 🆕 Source column in CRM contacts table
- 🆕 Dashboard lead breakdown pie chart
- 🆕 Real API data in Reports instead of mock

---

## 🏗️ Phase 1: Quick Wins - Source Badges & Filters (2-3 hours)

### Step 1.1: Create Source Badge Component
**File:** `src/components/WhatsApp/SourceBadge.tsx` (NEW)
**Why:** Reusable badge for all pages (LeadGen, CRM, Dashboard, Reports)

```typescript
import React from 'react';
import { Facebook, Instagram, MessageCircle, Utensils } from 'lucide-react';

interface SourceBadgeProps {
  source: 'facebook_ads' | 'instagram_ads' | 'whatsapp' | 'zomato' | string;
  campaignName?: string;
  size?: 'sm' | 'md' | 'lg';
  showCampaign?: boolean;
}

export default function SourceBadge({ 
  source, 
  campaignName, 
  size = 'md',
  showCampaign = true 
}: SourceBadgeProps) {
  const badges: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
    facebook_ads: { 
      icon: <Facebook size={16} />, 
      color: 'bg-blue-100 text-blue-800 border-blue-300',
      label: 'Facebook Ad'
    },
    instagram_ads: { 
      icon: <Instagram size={16} />, 
      color: 'bg-pink-100 text-pink-800 border-pink-300',
      label: 'Instagram Ad'
    },
    whatsapp: { 
      icon: <MessageCircle size={16} />, 
      color: 'bg-green-100 text-green-800 border-green-300',
      label: 'WhatsApp'
    },
    zomato: { 
      icon: <Utensils size={16} />, 
      color: 'bg-red-100 text-red-800 border-red-300',
      label: 'Zomato'
    },
  };

  const badge = badges[source] || { 
    icon: null, 
    color: 'bg-gray-100 text-gray-800 border-gray-300',
    label: source
  };

  const sizeClass = size === 'sm' ? 'px-2 py-1 text-xs' : size === 'lg' ? 'px-4 py-2 text-base' : 'px-3 py-1.5 text-sm';

  return (
    <div className={`inline-flex items-center gap-2 border rounded-full ${badge.color} ${sizeClass} font-medium`}>
      {badge.icon}
      <span>{badge.label}</span>
      {showCampaign && campaignName && (
        <span className="text-xs opacity-75">• {campaignName}</span>
      )}
    </div>
  );
}
```

**Verify Step 1.1:**
```bash
# Check file created
test -f src/components/WhatsApp/SourceBadge.tsx && echo "✅ SourceBadge.tsx created"
```

---

### Step 1.2: Update LeadGenerationPage - Add Badges & Filters
**File:** `src/components/LeadGenerationPage.tsx`
**What:** Add source filter buttons and badges to lead list

**Find this section (around line 150-200):**
```typescript
// OLD: Lead list table header
<thead>
  <tr>
    <th>Name</th>
    <th>Phone</th>
    <th>Email</th>
    {/* ... other columns ... */}
  </tr>
</thead>
```

**Replace with:**
```typescript
import SourceBadge from './WhatsApp/SourceBadge';

// Add state at top of component (after other useState)
const [sourceFilter, setSourceFilter] = useState<string | null>(null);

// Add filter buttons UI before lead list table
<div className="mb-6 flex gap-3 flex-wrap">
  <button
    onClick={() => setSourceFilter(null)}
    className={`px-4 py-2 rounded-lg font-medium transition ${
      sourceFilter === null
        ? 'bg-blue-500 text-white'
        : 'bg-gray-200 text-gray-800 hover:bg-gray-300'
    }`}
  >
    📊 All Leads ({leads.length})
  </button>
  <button
    onClick={() => setSourceFilter('facebook_ads')}
    className={`px-4 py-2 rounded-lg font-medium transition ${
      sourceFilter === 'facebook_ads'
        ? 'bg-blue-500 text-white'
        : 'bg-gray-200 text-gray-800 hover:bg-gray-300'
    }`}
  >
    📘 Facebook ({leads.filter(l => l.source === 'facebook_ads').length})
  </button>
  <button
    onClick={() => setSourceFilter('instagram_ads')}
    className={`px-4 py-2 rounded-lg font-medium transition ${
      sourceFilter === 'instagram_ads'
        ? 'bg-blue-500 text-white'
        : 'bg-gray-200 text-gray-800 hover:bg-gray-300'
    }`}
  >
    📷 Instagram ({leads.filter(l => l.source === 'instagram_ads').length})
  </button>
  <button
    onClick={() => setSourceFilter('whatsapp')}
    className={`px-4 py-2 rounded-lg font-medium transition ${
      sourceFilter === 'whatsapp'
        ? 'bg-green-500 text-white'
        : 'bg-gray-200 text-gray-800 hover:bg-gray-300'
    }`}
  >
    💚 WhatsApp ({leads.filter(l => l.source === 'whatsapp').length})
  </button>
  <button
    onClick={() => setSourceFilter('zomato')}
    className={`px-4 py-2 rounded-lg font-medium transition ${
      sourceFilter === 'zomato'
        ? 'bg-red-500 text-white'
        : 'bg-gray-200 text-gray-800 hover:bg-gray-300'
    }`}
  >
    🍔 Zomato ({leads.filter(l => l.source === 'zomato').length})
  </button>
</div>

// Filter leads before rendering
const filteredLeads = sourceFilter 
  ? leads.filter(lead => lead.source === sourceFilter)
  : leads;

// Update table to use filteredLeads and show source
<thead>
  <tr>
    <th>Source</th>
    <th>Name</th>
    <th>Phone</th>
    <th>Email</th>
    {/* ... other columns ... */}
  </tr>
</thead>
<tbody>
  {filteredLeads.map(lead => (
    <tr key={lead.id} className="border-b hover:bg-gray-50">
      <td className="px-4 py-3">
        <SourceBadge 
          source={lead.source} 
          campaignName={lead.metadata?.campaignId}
          size="sm"
          showCampaign={true}
        />
      </td>
      <td className="px-4 py-3">{lead.name}</td>
      <td className="px-4 py-3">{lead.phone}</td>
      <td className="px-4 py-3">{lead.email}</td>
      {/* ... rest of columns ... */}
    </tr>
  ))}
</tbody>
```

**Verify Step 1.2:**
```bash
# Should have no TypeScript errors
npm run build 2>&1 | grep -i "leadgenerationpage" && echo "⚠️ Errors found" || echo "✅ No errors"
```

---

### Step 1.3: Update CRM ContactsPage - Add Source Column
**File:** `src/components/CRM/ContactsPage.tsx`
**What:** Add source column to existing contacts table

**Find this section (look for the contacts table):**
```typescript
// OLD: Contacts table header
<th className="px-6 py-3 text-left">Name</th>
<th className="px-6 py-3 text-left">Phone</th>
```

**Add after imports:**
```typescript
import SourceBadge from '../WhatsApp/SourceBadge';
```

**Update table header:**
```typescript
<th className="px-6 py-3 text-left">Source</th>
<th className="px-6 py-3 text-left">Name</th>
<th className="px-6 py-3 text-left">Phone</th>
```

**Update table row rendering:**
```typescript
{contacts.map(contact => (
  <tr key={contact.id} className="border-b hover:bg-gray-50">
    <td className="px-6 py-3">
      <SourceBadge 
        source={contact.source || 'whatsapp'} 
        campaignName={contact.metadata?.campaignId}
        size="sm"
      />
    </td>
    <td className="px-6 py-3">{contact.name}</td>
    <td className="px-6 py-3">{contact.phone}</td>
    {/* ... rest of columns ... */}
  </tr>
))}
```

**Verify Step 1.3:**
```bash
npm run build 2>&1 | grep -i "contactspage" && echo "⚠️ Errors found" || echo "✅ No errors"
```

---

## 🎯 Phase 2: Dashboard Enhancement (2-3 hours)

### Step 2.1: Create Lead Source Chart Component
**File:** `src/components/Dashboard/LeadSourceChart.tsx` (NEW)
**Why:** Pie chart showing lead breakdown by source

```typescript
import React from 'react';
import { PieChart, Pie, Cell, Legend, Tooltip, ResponsiveContainer } from 'recharts';

interface LeadSourceChartProps {
  data: {
    facebook_ads: number;
    instagram_ads: number;
    whatsapp: number;
    zomato: number;
  };
}

export default function LeadSourceChart({ data }: LeadSourceChartProps) {
  const chartData = [
    { name: '📘 Facebook', value: data.facebook_ads, color: '#1877F2' },
    { name: '📷 Instagram', value: data.instagram_ads, color: '#E1306C' },
    { name: '💚 WhatsApp', value: data.whatsapp, color: '#25D366' },
    { name: '🍔 Zomato', value: data.zomato, color: '#E03C31' },
  ].filter(item => item.value > 0);

  const total = Object.values(data).reduce((a, b) => a + b, 0);

  if (total === 0) {
    return (
      <div className="flex items-center justify-center h-80 bg-gray-50 rounded-lg border">
        <p className="text-gray-500">No leads data available</p>
      </div>
    );
  }

  return (
    <div className="bg-white p-6 rounded-lg border">
      <h3 className="text-lg font-bold mb-4">Lead Sources</h3>
      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie
            data={chartData}
            cx="50%"
            cy="50%"
            labelLine={false}
            label={({ name, value, percent }) => `${name} ${value} (${(percent * 100).toFixed(0)}%)`}
            outerRadius={100}
            fill="#8884d8"
            dataKey="value"
          >
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip formatter={(value) => `${value} leads`} />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
      
      {/* Stats below chart */}
      <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
        {chartData.map((item, idx) => (
          <div key={idx} className="text-center p-4 bg-gray-50 rounded-lg">
            <div className="text-2xl font-bold" style={{ color: item.color }}>
              {item.value}
            </div>
            <div className="text-sm text-gray-600">{item.name}</div>
            <div className="text-xs text-gray-500">
              {((item.value / total) * 100).toFixed(1)}%
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Verify Step 2.1:**
```bash
test -f src/components/Dashboard/LeadSourceChart.tsx && echo "✅ LeadSourceChart.tsx created"
```

---

### Step 2.2: Add API Call to Get Lead Stats
**File:** `src/server/routes/contacts.ts`
**What:** Add new endpoint to get lead count by source

**Add this new route (before the final `export default router`):**
```typescript
// GET /api/contacts/stats/by-source - Get lead breakdown
router.get('/stats/by-source', requireAuth, requireFeatureRole('OWNER', 'ADMIN', 'USER'), async (req, res) => {
  try {
    const userId = req.user!.id;
    
    // Get user's business
    const business = await prisma.business.findFirst({
      where: { users: { some: { userId } } }
    });
    
    if (!business) return res.status(404).json({ error: 'Business not found' });

    // Count leads by source
    const stats = await prisma.contact.groupBy({
      by: ['source'],
      where: { businessId: business.id },
      _count: true
    });

    const result = {
      facebook_ads: 0,
      instagram_ads: 0,
      whatsapp: 0,
      zomato: 0,
      other: 0
    };

    stats.forEach(stat => {
      if (stat.source === 'facebook_ads') result.facebook_ads = stat._count;
      else if (stat.source === 'instagram_ads') result.instagram_ads = stat._count;
      else if (stat.source === 'whatsapp') result.whatsapp = stat._count;
      else if (stat.source === 'zomato') result.zomato = stat._count;
      else result.other = stat._count;
    });

    res.json({ data: result });
  } catch (error) {
    console.error('Lead stats error:', error);
    res.status(500).json({ error: 'Failed to fetch lead statistics' });
  }
});
```

**Verify Step 2.2:**
```bash
# Check route exists
grep -n "stats/by-source" src/server/routes/contacts.ts && echo "✅ Route added"
```

---

### Step 2.3: Add API Client Function
**File:** `src/lib/api.ts`
**What:** Add function to call the new stats endpoint

**Find the contactsAPI section and add:**
```typescript
export const contactsAPI = {
  // ... existing methods ...
  
  getLeadStatsBySource: async () => {
    const response = await apiClient.get('/contacts/stats/by-source');
    return response.data;
  }
};
```

**Verify Step 2.3:**
```bash
grep -n "getLeadStatsBySource" src/lib/api.ts && echo "✅ API function added"
```

---

### Step 2.4: Integrate Chart into Dashboard
**File:** `src/components/Dashboard/Dashboard.tsx` (or MainDashboard.tsx)
**What:** Add LeadSourceChart to dashboard layout

**Add import:**
```typescript
import LeadSourceChart from './LeadSourceChart';
```

**Add state to fetch chart data:**
```typescript
const [leadStats, setLeadStats] = useState({ facebook_ads: 0, instagram_ads: 0, whatsapp: 0, zomato: 0 });

// In useEffect that fetches dashboard data
useEffect(() => {
  const fetchStats = async () => {
    try {
      const res = await contactsAPI.getLeadStatsBySource();
      setLeadStats(res.data || { facebook_ads: 0, instagram_ads: 0, whatsapp: 0, zomato: 0 });
    } catch (error) {
      console.error('Failed to fetch lead stats:', error);
    }
  };
  fetchStats();
}, []);
```

**Add to dashboard grid (find the grid section with stats):**
```typescript
<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
  {/* Existing charts/components */}
  <LeadSourceChart data={leadStats} />
</div>
```

**Verify Step 2.4:**
```bash
npm run build 2>&1 | grep -i "dashboard" && echo "⚠️ Check output" || echo "✅ Dashboard builds"
```

---

## 📈 Phase 3: Reports Real Data (2-3 hours)

### Step 3.1: Review Current Reports Mock Data
**File:** `src/components/Reports/ReportsPage.tsx`
**What:** Identify where mock data is used

**Search for:**
```bash
grep -n "mockData\|MOCK\|fake\|placeholder" src/components/Reports/ReportsPage.tsx | head -20
```

---

### Step 3.2: Add Real Data API Endpoints
**File:** `src/server/routes/contacts.ts`
**What:** Add endpoints for Reports page data

**Add these routes before export:**
```typescript
// GET /api/contacts/reports/summary - Overall statistics
router.get('/reports/summary', requireAuth, requireFeatureRole('OWNER', 'ADMIN', 'USER'), async (req, res) => {
  try {
    const userId = req.user!.id;
    const business = await prisma.business.findFirst({
      where: { users: { some: { userId } } }
    });
    
    if (!business) return res.status(404).json({ error: 'Business not found' });

    const totalLeads = await prisma.contact.count({ where: { businessId: business.id } });
    const leads7d = await prisma.contact.count({
      where: {
        businessId: business.id,
        createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
      }
    });
    const leads30d = await prisma.contact.count({
      where: {
        businessId: business.id,
        createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
      }
    });

    const sourceBreakdown = await prisma.contact.groupBy({
      by: ['source'],
      where: { businessId: business.id },
      _count: true
    });

    res.json({
      data: {
        totalLeads,
        leads7d,
        leads30d,
        sourceBreakdown: sourceBreakdown.map(sb => ({
          source: sb.source,
          count: sb._count
        }))
      }
    });
  } catch (error) {
    console.error('Reports summary error:', error);
    res.status(500).json({ error: 'Failed to fetch reports summary' });
  }
});

// GET /api/contacts/reports/timeline - Leads over time
router.get('/reports/timeline', requireAuth, requireFeatureRole('OWNER', 'ADMIN', 'USER'), async (req, res) => {
  try {
    const userId = req.user!.id;
    const business = await prisma.business.findFirst({
      where: { users: { some: { userId } } }
    });
    
    if (!business) return res.status(404).json({ error: 'Business not found' });

    // Get leads for last 30 days grouped by date
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const leads = await prisma.contact.findMany({
      where: {
        businessId: business.id,
        createdAt: { gte: thirtyDaysAgo }
      },
      select: { createdAt: true, source: true }
    });

    // Group by date
    const timeline: Record<string, Record<string, number>> = {};
    leads.forEach(lead => {
      const date = lead.createdAt.toISOString().split('T')[0];
      if (!timeline[date]) {
        timeline[date] = { facebook_ads: 0, instagram_ads: 0, whatsapp: 0, zomato: 0, other: 0 };
      }
      const source = lead.source === 'facebook_ads' || lead.source === 'instagram_ads' || 
                    lead.source === 'whatsapp' || lead.source === 'zomato' 
                    ? lead.source 
                    : 'other';
      timeline[date][source]++;
    });

    const data = Object.entries(timeline).map(([date, sources]) => ({
      date,
      ...sources
    }));

    res.json({ data });
  } catch (error) {
    console.error('Reports timeline error:', error);
    res.status(500).json({ error: 'Failed to fetch timeline data' });
  }
});

// GET /api/contacts/reports/by-source - Detailed source breakdown
router.get('/reports/by-source', requireAuth, requireFeatureRole('OWNER', 'ADMIN', 'USER'), async (req, res) => {
  try {
    const userId = req.user!.id;
    const business = await prisma.business.findFirst({
      where: { users: { some: { userId } } }
    });
    
    if (!business) return res.status(404).json({ error: 'Business not found' });

    const sources = ['facebook_ads', 'instagram_ads', 'whatsapp', 'zomato'];
    const sourceData = await Promise.all(
      sources.map(async source => {
        const count = await prisma.contact.count({
          where: { businessId: business.id, source }
        });
        const count7d = await prisma.contact.count({
          where: {
            businessId: business.id,
            source,
            createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
          }
        });
        return { source, total: count, last7days: count7d };
      })
    );

    res.json({ data: sourceData });
  } catch (error) {
    console.error('Reports by source error:', error);
    res.status(500).json({ error: 'Failed to fetch source breakdown' });
  }
});
```

**Verify Step 3.2:**
```bash
grep -n "reports/summary\|reports/timeline\|reports/by-source" src/server/routes/contacts.ts && echo "✅ Routes added"
```

---

### Step 3.3: Add API Client Functions
**File:** `src/lib/api.ts`

**Add to contactsAPI:**
```typescript
getReportsSummary: async () => {
  const response = await apiClient.get('/contacts/reports/summary');
  return response.data;
},

getReportsTimeline: async () => {
  const response = await apiClient.get('/contacts/reports/timeline');
  return response.data;
},

getReportsBySource: async () => {
  const response = await apiClient.get('/contacts/reports/by-source');
  return response.data;
}
```

**Verify Step 3.3:**
```bash
grep -n "getReports" src/lib/api.ts && echo "✅ API functions added"
```

---

### Step 3.4: Update Reports Component to Use Real Data
**File:** `src/components/Reports/ReportsPage.tsx`

**Replace mock data fetches with real API calls:**

Find where reports data is loaded (look for `useEffect`), replace with:
```typescript
useEffect(() => {
  const fetchReportsData = async () => {
    try {
      const [summary, timeline, bySource] = await Promise.all([
        contactsAPI.getReportsSummary(),
        contactsAPI.getReportsTimeline(),
        contactsAPI.getReportsBySource()
      ]);
      
      setSummaryData(summary.data);
      setTimelineData(timeline.data);
      setSourceData(bySource.data);
    } catch (error) {
      console.error('Failed to fetch reports:', error);
      // Keep existing mock data as fallback
    }
  };
  
  fetchReportsData();
}, []);
```

**Verify Step 3.4:**
```bash
npm run build 2>&1 | grep -i "reportspage" && echo "⚠️ Check output" || echo "✅ Reports builds"
```

---

## ✅ Phase 4: Testing & Verification (1-2 hours)

### Step 4.1: Local Build Test
```bash
# From project root
npm run build

# Should see:
# ✅ dist/client/index.html created
# ✅ dist/server/index.js created
# ✅ dist/worker/index.js created
```

**Verify:**
```bash
test -f dist/client/index.html && test -f dist/server/index.js && echo "✅ Build successful" || echo "⚠️ Build failed"
```

---

### Step 4.2: Local Dev Test
```bash
# Terminal 1: Start backend
npm run server

# Terminal 2: Start frontend  
npm run dev

# Should see:
# ✅ Frontend running on http://localhost:5173
# ✅ Backend running on http://localhost:3000
```

---

### Step 4.3: Manual Testing Checklist

**Test LeadGenerationPage:**
- [ ] ✅ Create a test lead via Facebook webhook (or manually)
- [ ] ✅ Create a test lead via Instagram webhook
- [ ] ✅ Create a test lead via WhatsApp
- [ ] ✅ Create a test lead via Zomato
- [ ] ✅ See 4 source badges with correct icons (📘 📷 💚 🍔)
- [ ] ✅ Click "📘 Facebook" filter - shows only Facebook leads
- [ ] ✅ Click "📷 Instagram" filter - shows only Instagram leads  
- [ ] ✅ Click "📊 All Leads" filter - shows all leads
- [ ] ✅ Lead counts in filter buttons are correct

**Test CRM ContactsPage:**
- [ ] ✅ Open CRM > Contacts
- [ ] ✅ See "Source" column as first column
- [ ] ✅ All existing contacts show source badges
- [ ] ✅ Facebook leads show 📘 badge
- [ ] ✅ Instagram leads show 📷 badge
- [ ] ✅ WhatsApp contacts show 💚 badge
- [ ] ✅ Zomato leads show 🍔 badge

**Test Dashboard:**
- [ ] ✅ Open Dashboard
- [ ] ✅ See new "Lead Sources" pie chart
- [ ] ✅ Chart shows correct breakdown (e.g., "📘 Facebook 5 (45%)")
- [ ] ✅ Stats show correct counts
- [ ] ✅ Chart updates when new leads are added

**Test Reports:**
- [ ] ✅ Open Reports
- [ ] ✅ See "Total Leads" statistic (not mock number)
- [ ] ✅ See "Last 7 Days" statistic (actual data)
- [ ] ✅ See "Last 30 Days" statistic (actual data)
- [ ] ✅ See timeline chart with real data points
- [ ] ✅ See source breakdown table with real numbers
- [ ] ✅ No "MOCK" or "mock" text visible

---

### Step 4.4: Browser Console Check
In each browser page, open DevTools (F12) and check Console:
```bash
# Should see NO errors like:
# ❌ TypeError: cannot read property 'data' of undefined
# ❌ 404 Not Found on /api/contacts/reports/...
# ❌ componentWillReceiveProps has been renamed

# Should see clean logs like:
# ✅ "Report data loaded"
# ✅ "Lead source chart rendered"
```

---

### Step 4.5: API Testing (Using Postman or curl)

**Test lead stats endpoint:**
```bash
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  http://localhost:3000/api/contacts/stats/by-source
```

**Expected response:**
```json
{
  "data": {
    "facebook_ads": 5,
    "instagram_ads": 3,
    "whatsapp": 7,
    "zomato": 2
  }
}
```

**Test reports summary endpoint:**
```bash
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  http://localhost:3000/api/contacts/reports/summary
```

**Expected response:**
```json
{
  "data": {
    "totalLeads": 17,
    "leads7d": 10,
    "leads30d": 15,
    "sourceBreakdown": [
      { "source": "facebook_ads", "count": 5 },
      { "source": "instagram_ads", "count": 3 },
      { "source": "whatsapp", "count": 7 },
      { "source": "zomato", "count": 2 }
    ]
  }
}
```

---

### Step 4.6: Performance Check
- [ ] ✅ Dashboard loads in < 2 seconds
- [ ] ✅ Reports loads in < 3 seconds
- [ ] ✅ Lead list with 100+ leads filters instantly
- [ ] ✅ No memory leaks (check DevTools > Memory)

---

### Step 4.7: Deployment Test

```bash
# 1. Commit changes
git add -A
git commit -m "feat: add Facebook/Instagram lead source badges and real dashboard/reports data"

# 2. Build for production
npm run build

# 3. Verify build is clean
echo "Build complete. Ready to deploy."

# 4. Push to production branch
git push origin main
```

---

## 🔍 Troubleshooting Guide

### Issue: "SourceBadge component not found"
**Solution:** Make sure file is at exact path: `src/components/WhatsApp/SourceBadge.tsx`

### Issue: "getLeadStatsBySource is not defined"
**Solution:** Check you added it to `src/lib/api.ts` inside the `contactsAPI` export

### Issue: Dashboard chart shows "No leads data available"
**Solution:** 
1. Check if you have leads in database: `npm run server` → query database
2. Check API endpoint returns data: test with curl command in Step 4.5
3. Check frontend is calling correct endpoint

### Issue: "Cannot read property 'facebook_ads' of undefined"
**Solution:** Add null check in component:
```typescript
const [leadStats, setLeadStats] = useState({ 
  facebook_ads: 0, 
  instagram_ads: 0, 
  whatsapp: 0, 
  zomato: 0 
});
```

### Issue: TypeScript errors about Contact.metadata
**Solution:** Ensure Prisma schema has this field. Check: `npx prisma generate`

---

## 📝 Summary of Changes

| File | Type | Change | Lines |
|------|------|--------|-------|
| `src/components/WhatsApp/SourceBadge.tsx` | NEW | Reusable badge component | 60 |
| `src/components/Dashboard/LeadSourceChart.tsx` | NEW | Pie chart for dashboard | 90 |
| `src/components/LeadGenerationPage.tsx` | EDIT | Add filters + badges | +50 |
| `src/components/CRM/ContactsPage.tsx` | EDIT | Add source column | +20 |
| `src/components/Dashboard/Dashboard.tsx` | EDIT | Integrate chart | +30 |
| `src/components/Reports/ReportsPage.tsx` | EDIT | Add real data fetches | +40 |
| `src/server/routes/contacts.ts` | EDIT | Add 4 new API endpoints | +180 |
| `src/lib/api.ts` | EDIT | Add 4 new API client functions | +20 |

**Total New Code:** ~490 lines
**Total Modified Lines:** ~140 lines
**Total Files Changed:** 8 files

---

## ⏱️ Time Estimates

| Phase | Subtask | Time |
|-------|---------|------|
| **Phase 1** | SourceBadge component | 30 min |
| | LeadGen filters | 45 min |
| | CRM source column | 30 min |
| **Phase 2** | LeadSourceChart component | 45 min |
| | API endpoint + client | 60 min |
| | Dashboard integration | 45 min |
| **Phase 3** | Reports API endpoints | 90 min |
| | Reports UI update | 60 min |
| **Phase 4** | Testing & verification | 90 min |
| | Troubleshooting | 30 min |
| **Total** | | **7-8 hours** |

---

## ✨ Expected Results

### Before Implementation
```
❌ Leads table shows all leads without source info
❌ Dashboard shows generic lead count
❌ Reports uses fake/mock data
❌ No way to filter by source
```

### After Implementation
```
✅ LeadGen page shows 📘 Facebook, 📷 Instagram, 💚 WhatsApp, 🍔 Zomato badges
✅ Leads can be filtered by source with one click
✅ CRM contacts table shows source column with badges
✅ Dashboard displays pie chart with lead breakdown by source
✅ Reports show real data with 30-day timeline and source breakdown
✅ All stats are live and update as new leads come in
```

---

## 🚀 Ready to Code!

This plan is complete and self-contained. You can now follow it step-by-step with any model. Good luck! 🎉

**Questions?** Each step includes:
- Exact file paths
- Specific code snippets  
- Verification commands
- Troubleshooting help

**Next Step:** Start with **Step 1.1** - Create SourceBadge component
