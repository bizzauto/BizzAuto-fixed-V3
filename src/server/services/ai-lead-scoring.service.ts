import { prisma } from '../db.js';
import { AIService } from './ai.service.js';
import { hasActiveProviderKey, completeWithUserKey } from './ai-provider.service.js';

interface ScoringFactors {
  digitalPresenceGap: number;  // 0-30
  businessCategory: number;    // 0-20
  locationTier: number;        // 0-20
  reviewActivity: number;      // 0-15
  phoneValidity: number;       // 0-15
}

export class AiLeadScoringService {
  /**
   * Deterministic temperature scoring for marketplace leads
   * (IndiaMART / JustDial / TradeIndia / Facebook / Instagram / website).
   *
   * Runs instantly at capture time — no AI call — and writes:
   *  - LeadScore row (category hot/warm/cold + score + factors + reasons)
   *  - exclusive Hot/Warm/Cold tag on the contact
   *  - metadata.temperature for downstream conditions/workflows
   */
  static async scoreMarketplaceLead(
    businessId: string,
    contactId: string,
    leadData: {
      source?: string;
      phone?: string;
      email?: string;
      name?: string;
      product?: string;
      requirement?: string;
      city?: string;
    } = {}
  ): Promise<{ score: number; category: string; reasons: string[] } | null> {
    try {
      const contact = await prisma.contact.findUnique({ where: { id: contactId } });
      if (!contact) return null;

      const source = String(leadData.source || contact.source || '').toLowerCase();
      const phone = leadData.phone || contact.phone || '';
      const email = leadData.email || contact.email || '';
      const name = leadData.name || contact.name || '';
      const product = leadData.product || (contact.metadata as any)?.product || '';
      const requirement = leadData.requirement || (contact.metadata as any)?.requirement || '';
      const city = leadData.city || contact.city || (contact.metadata as any)?.city || '';

      const factors: { factor: string; points: number }[] = [];
      const reasons: string[] = [];
      let score = 30; // base — a captured lead exists

      // Paid marketplace buyer leads (IndiaMART/TradeIndia/JustDial) are
      // high-intent; social ads and website forms are colder.
      if (['indiamart', 'tradeindia', 'justdial'].includes(source)) {
        score += 25;
        factors.push({ factor: 'marketplace_source', points: 25 });
        reasons.push(`High-intent ${source} buyer lead`);
      } else if (source.includes('facebook') || source.includes('instagram')) {
        score += 10;
        factors.push({ factor: 'paid_ad_source', points: 10 });
        reasons.push('Paid ad lead — needs nurturing');
      } else {
        factors.push({ factor: 'base_source', points: 0 });
      }

      if (phone && phone.replace(/\D/g, '').length >= 10) {
        score += 20;
        factors.push({ factor: 'valid_phone', points: 20 });
        reasons.push('Valid phone — WhatsApp reachable');
      }

      if (email) {
        score += 10;
        factors.push({ factor: 'email_available', points: 10 });
        reasons.push('Email available for follow-up');
      }

      if (name && name.length > 2 && !/customer|lead|buyer/i.test(name)) {
        score += 5;
        factors.push({ factor: 'named_lead', points: 5 });
      }

      if (product || requirement) {
        score += 15;
        factors.push({ factor: 'clear_requirement', points: 15 });
        reasons.push('Requirement/product specified');
      }

      if (city) {
        score += 5;
        factors.push({ factor: 'location_available', points: 5 });
      }

      score = Math.min(100, score);
      const category = score >= 75 ? 'hot' : score >= 50 ? 'warm' : 'cold';

      // Upsert LeadScore
      await prisma.leadScore.upsert({
        where: { businessId_contactId: { businessId, contactId } },
        update: {
          score,
          category,
          factors,
          reasons: { reasons, source: 'marketplace_lead' },
          aiModel: 'marketplace_lead_v1',
          aiConfidence: 0.8,
          intentScore: score,
          lastScoredAt: new Date(),
        },
        create: {
          businessId,
          contactId,
          score,
          category,
          factors,
          reasons: { reasons, source: 'marketplace_lead' },
          aiModel: 'marketplace_lead_v1',
          aiConfidence: 0.8,
          intentScore: score,
          lastScoredAt: new Date(),
        },
      });

      // Exclusive temperature tag (Hot / Warm / Cold) + metadata.temperature
      const temperatureTag = category.charAt(0).toUpperCase() + category.slice(1);
      const TEMP_TAGS = ['Hot', 'Warm', 'Cold'];
      const existingTags = (contact.tags as string[]) || [];
      const newTags = [...new Set([...existingTags.filter((t) => !TEMP_TAGS.includes(t)), temperatureTag])];

      await prisma.contact.update({
        where: { id: contactId },
        data: {
          tags: newTags,
          metadata: {
            ...((contact.metadata as any) || {}),
            temperature: category,
            leadScore: score,
            scoredAt: new Date().toISOString(),
          },
        },
      });

      console.log(`[LeadScore] ${source || 'lead'} → ${category.toUpperCase()} (${score}/100) for ${name || contactId}`);
      return { score, category, reasons };
    } catch (err: any) {
      console.error('[LeadScore] Marketplace scoring failed:', err?.message);
      return null;
    }
  }

  static async scoreContact(contactId: string, businessId: string): Promise<{
    score: number;
    category: string;
    factors: ScoringFactors;
    reasons: string[];
    aiAnalysis?: string;
  }> {
    const contact = await prisma.contact.findUnique({
      where: { id: contactId },
      include: { leadScores: true },
    });

    if (!contact) throw new Error('Contact not found');

    const factors = this.calculateFactors(contact);
    const totalScore = Math.min(100, Object.values(factors).reduce((a, b) => a + b, 0));
    const category = totalScore >= 80 ? 'hot' : totalScore >= 50 ? 'warm' : 'cold';

    const reasons = this.generateReasons(factors, contact);

    // Try AI analysis for hot leads
    let aiAnalysis: string | undefined;
    if (totalScore >= 70) {
      try {
        const prompt = `Analyze this business lead for digital marketing outreach:\n` +
          `Business: ${contact.name}\n` +
          `Phone: ${contact.phone || 'N/A'}\n` +
          `City: ${contact.city || 'N/A'}\n` +
          `Current digital presence gaps: ${reasons.join(', ')}\n` +
          `Score: ${totalScore}/100 (${category})\n\n` +
          `Provide a brief 2-3 sentence assessment of why this business needs digital marketing services and what pitch would work best.`;
        
        const hasByok = await hasActiveProviderKey(businessId);
        if (hasByok) {
          aiAnalysis = await completeWithUserKey(businessId, [{ role: 'user', content: prompt }], {
            maxTokens: 200,
            temperature: 0.6,
          });
        } else {
          aiAnalysis = await AIService.generateText(prompt, { maxTokens: 200, temperature: 0.6 });
        }
      } catch {
        // AI analysis is optional
      }
    }

    // Upsert lead score
    await prisma.leadScore.upsert({
      where: { businessId_contactId: { businessId, contactId } },
      update: {
        score: totalScore,
        category,
        factors: Object.entries(factors).map(([k, v]) => ({ factor: k, points: v })),
        engagementScore: factors.reviewActivity,
        recencyScore: 100,
        intentScore: factors.digitalPresenceGap,
        fitScore: factors.businessCategory + factors.locationTier,
        aiModel: 'lead_finder_v1',
        aiConfidence: aiAnalysis ? 0.9 : 0.7,
        reasons: { reasons, aiAnalysis },
        lastScoredAt: new Date(),
      },
      create: {
        businessId,
        contactId,
        score: totalScore,
        category,
        factors: Object.entries(factors).map(([k, v]) => ({ factor: k, points: v })),
        engagementScore: factors.reviewActivity,
        recencyScore: 100,
        intentScore: factors.digitalPresenceGap,
        fitScore: factors.businessCategory + factors.locationTier,
        aiModel: 'lead_finder_v1',
        aiConfidence: aiAnalysis ? 0.9 : 0.7,
        reasons: { reasons, aiAnalysis },
        lastScoredAt: new Date(),
      },
    });

    return { score: totalScore, category, factors, reasons, aiAnalysis };
  }

  static async bulkScore(businessId: string, contactIds?: string[]): Promise<{
    scored: number;
    hot: number;
    warm: number;
    cold: number;
  }> {
    const where: any = { businessId, source: 'lead_finder' };
    if (contactIds?.length) where.id = { in: contactIds };

    const contacts = await prisma.contact.findMany({ where, take: 100 });
    let hot = 0, warm = 0, cold = 0;

    for (const contact of contacts) {
      const result = await this.scoreContact(contact.id, businessId);
      if (result.category === 'hot') hot++;
      else if (result.category === 'warm') warm++;
      else cold++;
    }

    return { scored: contacts.length, hot, warm, cold };
  }

  private static calculateFactors(contact: any): ScoringFactors {
    const data = (contact.leadFinderData as any) || {};
    const metadata = (contact.metadata as any) || {};

    return {
      digitalPresenceGap: this.scoreDigitalPresenceGap(data),
      businessCategory: this.scoreBusinessCategory(data.types || []),
      locationTier: this.scoreLocationTier(contact.city || ''),
      reviewActivity: this.scoreReviewActivity(metadata.reviews || 0, metadata.rating || 0),
      phoneValidity: contact.phone && contact.phone.length >= 10 ? 15 : 0,
    };
  }

  private static scoreDigitalPresenceGap(data: any): number {
    let score = 0;
    if (!data.website) score += 30;
    if (!data.socialMedia?.facebook) score += 10;
    if (!data.socialMedia?.instagram) score += 10;
    return Math.min(30, score);
  }

  private static scoreBusinessCategory(types: string[]): number {
    const highValue = ['restaurant', 'doctor', 'lawyer', 'real_estate_agent', 'insurance_agency', 'financial_planner', 'dentist', 'gym', 'beauty_salon', 'spa'];
    const match = types.some(t => highValue.includes(t));
    return match ? 20 : 10;
  }

  private static scoreLocationTier(city: string): number {
    const metros = ['mumbai', 'delhi', 'bangalore', 'bengaluru', 'chennai', 'kolkata', 'hyderabad', 'pune', 'ahmedabad', 'jaipur'];
    if (metros.some(m => city.toLowerCase().includes(m))) return 20;
    return 12; // Tier 2/3 cities are actually better leads (less competition)
  }

  private static scoreReviewActivity(reviews: number, rating: number): number {
    let score = 0;
    if (reviews > 50) score += 10;
    else if (reviews > 10) score += 7;
    else if (reviews > 0) score += 3;
    if (rating >= 4.0) score += 5;
    return Math.min(15, score);
  }

  private static generateReasons(factors: ScoringFactors, contact: any): string[] {
    const reasons: string[] = [];
    if (factors.digitalPresenceGap >= 20) reasons.push('Weak digital presence — high conversion potential');
    if (factors.businessCategory >= 15) reasons.push('High-value business category');
    if (factors.locationTier >= 15) reasons.push('Located in key market area');
    if (factors.reviewActivity >= 10) reasons.push('Active customer base with reviews');
    if (factors.phoneValidity >= 15) reasons.push('Valid phone number available');
    if (factors.digitalPresenceGap < 10) reasons.push('Already has some digital presence');
    return reasons;
  }
}
