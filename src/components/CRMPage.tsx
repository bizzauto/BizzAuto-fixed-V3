import React, { useState, useEffect, useMemo } from 'react';
import {
  Search, Plus, Filter, Download, MoreVertical, Mail, Phone, Tag, Edit3, Trash2, Eye, UserPlus, Upload, DollarSign,
  TrendingUp, TrendingDown, Flame, Layers, Calendar, Clock, MessageSquare, FileText, Bell, CheckCircle, X, Star, Activity, ArrowUp, ArrowDown,
  BarChart3, PieChart, Target, Award, AlertCircle, RefreshCw, ChevronDown, ChevronRight, Users, Building2, MapPin,
  Globe, Linkedin, Twitter, Facebook, Copy, Check, List, Grid, Columns, Settings, Share2, Printer, Smartphone,
  Zap, Shield, Flag, MessageCircle, Paperclip, Camera, Video, Headphones, Heart, ThumbsUp, Send, Brain
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../lib/authStore';
import { contactsAPI, businessAPI, appointmentsAPI, ledgerAPI, dealsAPI, pipelinesAPI, crmInvoicesAPI, goalsAPI } from '../lib/api';
import SourceBadge from './WhatsApp/SourceBadge';
import { useToast } from './Toast';
import PipelineViewEnhanced from './PipelineViewEnhanced';
import AnimatedCounter from './AnimatedCounter';

interface Note { id: string; content: string; createdAt: string; type: 'note' | 'call' | 'email' | 'meeting'; author?: string; }
interface Activity { id: string; type: 'call' | 'email' | 'meeting' | 'whatsapp' | 'sms' | 'task'; title: string; description?: string; date: string; duration?: string; completed?: boolean; }
interface Task { id: string; title: string; dueDate: string; completed: boolean; priority: 'low' | 'medium' | 'high'; assignedTo?: string; category?: string; }
interface Pipeline { id: string; name: string; stages: { id: string; name: string; order: number; color?: string; dealCount?: number; dealValue?: number }[]; isDefault?: boolean; }
interface Deal { id: string; contactId: string; contactName: string; title: string; value: number; stageId?: string; stage: string; probability: number; expectedClose: string; createdAt: string; notes?: string; gradient?: string; contactAvatar?: string; products?: { name: string; quantity: number; price: number }[]; }
interface Invoice { id: string; number: string; customerName: string; customerEmail: string; customerPhone: string; items: InvoiceItem[]; subtotal: number; tax: number; total: number; status: 'draft' | 'sent' | 'paid' | 'overdue' | 'cancelled'; date: string; dueDate: string; paidDate?: string; paymentMethod?: string; notes?: string; }
interface InvoiceItem { description: string; quantity: number; rate: number; amount: number; }
interface LedgerEntry { id: string; date: string; type: 'income' | 'expense'; category: string; description: string; amount: number; paymentMethod?: 'cash' | 'bank' | 'upi' | 'card' | 'cheque'; invoiceId?: string; contactName?: string; reference?: string; recurring?: boolean; }
interface Appointment { id: string; title: string; clientName: string; clientPhone: string; service: string; date: string; time: string; duration: number; status: 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no-show'; notes?: string; reminder: boolean; location?: string; staff?: string; }
interface Goal { id: string; title: string; type: 'revenue' | 'deals' | 'leads' | 'calls' | 'meetings'; target: number; current: number; period: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'; startDate: string; endDate: string; progress: number; }

interface AuthStore { user: any; business: any; role: string; isDemoMode: boolean; logout: () => void; }
interface UseAuthStore { (): AuthStore; }

// ============================================================
// TYPES
// ============================================================

interface Contact {
  id: string;
  name: string;
  phone: string;
  email: string;
  company: string;
  tags: string[];
  stage: string;
  stageId?: string;
  dealValue: number;
  lastActivity: string;
  avatar: string;
  gradient?: string;
  createdAt: string;
  pipelineId?: string;
  notes?: Note[];
  activities?: Activity[];
  tasks?: Task[];
  leadScore?: 'hot' | 'warm' | 'cold';
  source?: string;
  metadata?: any;
  address?: string;
  website?: string;
  linkedin?: string;
  socialMedia?: { platform: string; url: string }[];
  customFields?: { key: string; value: string }[];
}

interface Pipeline { id: string; name: string; stages: { id: string; name: string; order: number; color?: string; dealCount?: number; dealValue?: number }[]; isDefault?: boolean; }
interface Deal { id: string; contactId: string; contactName: string; title: string; value: number; stageId?: string; stage: string; probability: number; expectedClose: string; createdAt: string; notes?: string; gradient?: string; contactAvatar?: string; products?: { name: string; quantity: number; price: number }[]; }
interface Invoice { id: string; number: string; customerName: string; customerEmail: string; customerPhone: string; items: InvoiceItem[]; subtotal: number; tax: number; total: number; status: 'draft' | 'sent' | 'paid' | 'overdue' | 'cancelled'; date: string; dueDate: string; paidDate?: string; paymentMethod?: string; notes?: string; }
interface LedgerEntry { id: string; date: string; type: 'income' | 'expense'; category: string; description: string; amount: number; paymentMethod?: 'cash' | 'bank' | 'upi' | 'card' | 'cheque'; invoiceId?: string; contactName?: string; reference?: string; recurring?: boolean; }
interface Appointment { id: string; title: string; clientName: string; clientPhone: string; service: string; date: string; time: string; duration: number; status: 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no-show'; notes?: string; reminder: boolean; location?: string; staff?: string; }
interface Goal { id: string; title: string; type: 'revenue' | 'deals' | 'leads' | 'calls' | 'meetings'; target: number; current: number; period: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'; startDate: string; endDate: string; progress: number; }

interface AnalyticsStats {
  totalRevenue: number;
  totalDeals: number;
  totalLeads: number;
  totalClients: number;
  conversionRate: number;
  avgDealSize: number;
}

// ============================================================
// MAIN CRM PAGE COMPONENT
// ============================================================

export default function CRMPage() {
  const navigate = useNavigate();
  const { business, user, isDemoMode } = useAuthStore();
  const { info } = useToast();
  const [viewMode, setViewMode] = useState<'contacts' | 'pipeline' | 'deals' | 'invoices' | 'ledger' | 'appointments' | 'goals' | 'automation'>('contacts');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [automationRules, setAutomationRules] = useState<{ id: string; name: string; trigger: string; action: string; isActive: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [viewMode2, setViewMode2] = useState<'contacts' | 'pipeline' | 'deals' | 'invoices' | 'ledger' | 'appointments' | 'goals' | 'automation'>('contacts');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [showDealModal, setShowDealModal] = useState(false);
  const [contactViewMode, setContactViewMode] = useState<'table' | 'grid'>('table');
  const [pipelineId, setPipelineId] = useState('default');
  const [showQuickNoteModal, setShowQuickNoteModal] = useState(false);
  const [quickNoteContactId, setQuickNoteContactId] = useState<string | null>(null);
  const [quickNoteText, setQuickNoteText] = useState('');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [dateRange, setDateRange] = useState<'today' | 'week' | 'month' | 'quarter'>('month');

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  // Filter contacts by search text + hot/warm/cold temperature filter
  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (stageFilter !== 'all' && (c.leadScore || 'cold') !== stageFilter) return false;
      if (!q) return true;
      return [c.name, c.phone, c.email, c.company].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    });
  }, [contacts, search, stageFilter]);

  const handleDealStageChange = async (dealId: string, newStage: string) => {
    try {
      await dealsAPI.updateStage(dealId, { stage: newStage });
      setDeals(prev => prev.map(d => d.id === dealId ? { ...d, stage: newStage } : d));
      showToast('Deal stage updated', 'success');
    } catch (err) {
      console.error('Failed to update deal stage:', err);
      showToast('Failed to update deal stage', 'error');
    }
  };

  // Initialize - try API first, no demo data fallbacks
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [contactsRes, appointmentsRes, ledgerRes, goalsRes, dealsRes] = await Promise.allSettled([
          contactsAPI.list({ limit: 200 }),
          appointmentsAPI.list({}),
          ledgerAPI.list({}),
          goalsAPI.list({ limit: 50 }),
          dealsAPI.list({ limit: 200 }).catch(() => null),
        ]);

        // Contacts
        if (contactsRes.status === 'fulfilled' && contactsRes.value?.data?.contacts) {
          setContacts(contactsRes.value.data.contacts);
        } else {
          setContacts([]);
          // No demo fallback - show empty state
        }

        // Appointments
        if (appointmentsRes.status === 'fulfilled' && appointmentsRes.value?.data?.appointments) {
          setAppointments(appointmentsRes.value.data.appointments);
        } else {
          setAppointments([]);
          // No demo fallback
        }

        // Ledger
        if (ledgerRes.status === 'fulfilled' && ledgerRes.value?.data?.entries) {
          setLedger(ledgerRes.value.data.entries);
        } else {
          setLedger([]);
          // No demo fallback
        }

        // Goals
        if (goalsRes.status === 'fulfilled' && goalsRes.value?.data?.goals) {
          setGoals(goalsRes.value.data.goals);
        } else {
          setGoals([]);
          // No demo fallback
        }

        // Deals
        if (dealsRes?.status === 'fulfilled' && dealsRes.value?.data?.data?.deals) {
          setDeals(dealsRes.value.data.data.deals);
        } else {
          setDeals([]);
          // No demo fallback
        }

        setLoading(false);
      } catch (err) {
        console.error('CRM data load error:', err);
        setError('Failed to load CRM data');
        setLoading(false);
        // Keep empty states on error - no demo fallbacks
        setContacts([]);
        setAppointments([]);
        setLedger([]);
        setGoals([]);
        setDeals([]);
      }
    };

    loadData();
  }, []);

  // Keep isDemoMode import for future use / compatibility with auth store
  // isDemoMode can be implemented to show sample data separately

  // ============================================================
  // SUB-COMPONENTS
  // ============================================================

  const STAGES = ['New Lead', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'];
  const STAGE_COLORS: Record<string, string> = {
    'New Lead': 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
    'Contacted': 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
    'Qualified': 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
    'Proposal': 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
    'Negotiation': 'bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-400',
    'Won': 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
    'Lost': 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  };

  // LeadScoreBadge - unchanged
  const LeadScoreBadge: React.FC<{ score?: 'hot' | 'warm' | 'cold' }> = ({ score }) => {
    if (!score) return null;
    const config = {
      hot: { color: 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400', icon: <Zap size={12} />, label: 'Hot' },
      warm: { color: 'bg-yellow-100 text-yellow-600 dark:bg-yellow-900/40 dark:text-yellow-400', icon: <Activity size={12} />, label: 'Warm' },
      cold: { color: 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400', icon: <SnowflakeIcon size={12} />, label: 'Cold' },
    };
    const c = config[score];
    return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${c.color}`}>{c.icon}{c.label}</span>;
  };

  // SnowflakeIcon - unchanged
  const SnowflakeIcon: React.FC<{ size?: number }> = ({ size = 12 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 2L12 22M12 2L8 6M12 2L16 6M12 22L8 18M12 22L16 18M2 12H22M2 12L6 8M2 12L6 16M22 12L18 8M22 12L18 16" />
    </svg>
  );

  // StageBadge - unchanged
  const StageBadge: React.FC<{ stage: string }> = ({ stage }) => (
    <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${STAGE_COLORS[stage] || 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300'}`}>
      {stage}
    </span>
  );

  // ============================================================
  // MAIN LAYOUT
  // ============================================================

  return (
    <div className="relative min-h-screen p-4 sm:p-5 md:p-6 lg:p-8 space-y-4 sm:space-y-5">
      {/* HERO SECTION */}
      <div className="ai-fade-in-up relative overflow-hidden rounded-3xl p-5 sm:p-6 md:p-7 ai-aurora">
        <div className="absolute -top-20 -right-20 w-80 h-80 bg-pink-500/30 rounded-full blur-3xl" />
        <div className="absolute -bottom-20 -left-20 w-80 h-80 bg-indigo-500/30 rounded-full blur-3xl" />

        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-white/20 backdrop-blur-sm rounded-full text-[10px] sm:text-xs font-semibold mb-2 text-white">
              <Brain size={10} /> AI-POWERED CRM
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-white leading-tight">
              Sales Command Center
            </h1>
            <p className="text-white/80 text-xs sm:text-sm md:text-base mt-1 max-w-2xl">
              AI scoring, smart insights, and pipeline analytics — all in one beautiful view.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => setShowAddModal(true)} className="ai-btn-primary text-sm flex items-center gap-1.5">
              <Plus size={14} /> New Lead
            </button>
            <button onClick={() => navigate('/whatsapp')} className="px-4 py-2.5 bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white text-sm font-semibold rounded-xl transition-colors flex items-center gap-1.5 border border-white/20">
              <Send size={14} /> Bulk Outreach
            </button>
          </div>
        </div>
      </div>

      {/* STATS BAR */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3 ai-stagger">
        {[
          { label: 'Total', value: contacts.length, icon: <Users size={16} />, gradient: 'from-indigo-500 to-purple-500' },
          { label: 'Hot', value: contacts.filter(c => c.leadScore === 'hot').length, icon: <Flame size={16} />, gradient: 'from-orange-500 to-red-500' },
          { label: 'Warm', value: contacts.filter(c => c.leadScore === 'warm').length, icon: <Star size={16} />, gradient: 'from-amber-500 to-orange-500' },
          { label: 'Cold', value: contacts.filter(c => c.leadScore === 'cold').length, icon: <TrendingDown size={16} />, gradient: 'from-cyan-500 to-blue-500' },
          { label: 'Pipeline', value: contacts.length > 0 ? `₹${(contacts.reduce((s, c) => s + c.dealValue, 0) / 100000).toFixed(1)}L` : '—', icon: <DollarSign size={16} />, gradient: 'from-emerald-500 to-teal-500', isText: true },
          { label: 'Goals', value: goals.length > 0 ? goals.filter(g => g.period === 'monthly').length : 0, icon: <Brain size={16} />, gradient: 'from-violet-500 to-fuchsia-500', suffix: '/month' },
        ].map((s, i) => (
          <div key={i} className="ai-glass rounded-2xl p-3 ai-lift cursor-pointer">
            <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-gradient-to-br ${s.gradient} flex items-center justify-center text-white mb-1.5`}>
              {s.icon}
            </div>
            <p className="text-[9px] sm:text-[10px] text-slate-400 font-medium uppercase tracking-wide">{s.label}</p>
            <p className="text-base sm:text-lg font-black text-white">
              {s.isText ? s.value : <AnimatedCounter value={typeof s.value === 'number' ? s.value : 0} suffix={s.suffix} />}
            </p>
          </div>
        ))}
      </div>

      {/* VIEWS NAVIGATION */}
      <div className="flex overflow-x-auto ai-glass rounded-2xl p-1.5 gap-1 scrollbar-hide">
        {(['contacts', 'pipeline', 'deals', 'invoices', 'ledger', 'appointments', 'goals', 'automation'] as const).map(v => (
          <button
            key={v}
            onClick={() => setViewMode(v)}
            className={`flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all ${
              viewMode === v ? 'ai-aurora text-white shadow-lg shadow-indigo-500/30' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            {v === 'contacts' ? <Users size={16} /> : v === 'pipeline' ? <Layers size={16} /> : v === 'deals' ? <Target size={16} /> : v === 'invoices' ? <FileText size={16} /> : v === 'ledger' ? <Zap size={16} /> : v === 'appointments' ? <Clock size={16} /> : v === 'goals' ? <Brain size={16} /> : <Activity size={16} />}
            <span className="hidden sm:inline">{v === 'contacts' ? 'Contacts' : v === 'pipeline' ? 'Pipeline' : v === 'deals' ? 'Deals' : v === 'invoices' ? 'Invoices' : v === 'ledger' ? 'Ledger' : v === 'appointments' ? 'Appointments' : v === 'goals' ? 'Goals' : 'Automation'}</span>
          </button>
        ))}
      </div>

      {/* VIEW CONTENT AREA */}
      <div className="pt-4">
        {/* CONTACTS VIEW */}
        {viewMode === 'contacts' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search contacts..."
                  className="w-full pl-9 pr-3 py-2.5 ai-glass rounded-xl text-white text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {['all', 'hot', 'warm', 'cold'].map(f => (
                  <button
                    key={f}
                    onClick={() => setStageFilter(f)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                      stageFilter === f ? 'ai-aurora text-white' : 'ai-glass text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 ai-stagger">
              {filteredContacts.map((contact: Contact) => (
                <div key={contact.id} className="rounded-xl bg-white/5 p-4 hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-lg bg-gradient-to-br ${contact.gradient || 'from-indigo-500 to-purple-500'} flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0`}>
                      {contact.avatar || '?'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate">{contact.name || 'Unknown'}</p>
                      <p className="text-xs text-slate-400 truncate">{contact.company || ''}</p>
                      <div className="mt-2">
                        <SourceBadge source={contact.source || 'whatsapp'} campaignName={contact.metadata?.campaignId} size="sm" showCampaign={false}/>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 text-xs text-slate-400">
                      <span>₹{(contact.dealValue || 0) / 1000}K</span>
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                          contact.leadScore === 'hot'
                            ? 'bg-red-500/20 text-red-400'
                            : contact.leadScore === 'warm'
                              ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-blue-500/20 text-blue-400'
                        }`}
                      >
                        {(contact.leadScore || 'cold').toUpperCase()}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {contacts.length > 0 && filteredContacts.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No contacts match your filters</p>
                <p className="text-slate-400">Try a different search or temperature filter.</p>
              </div>
            )}

            {contacts.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No contacts found</p>
                <p className="text-slate-400">Add your first contact using the "New Lead" button above.</p>
              </div>
            )}
          </div>
        )}

        {/* PIPELINE VIEW */}
        {viewMode === 'pipeline' && (
          <PipelineViewEnhanced deals={deals} onDealStageChange={handleDealStageChange} />
        )}

        {/* DEALS VIEW */}
        {viewMode === 'deals' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search deals..."
                  className="w-full pl-9 pr-3 py-2.5 ai-glass rounded-xl text-white text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {['all', 'won', 'qualified', 'proposal', 'negotiation'].map(f => (
                  <button
                    key={f}
                    onClick={() => setStageFilter(f)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                      stageFilter === f ? 'ai-aurora text-white' : 'ai-glass text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f === 'all' ? 'All' : f === 'won' ? 'Won' : f === 'qualified' ? 'Qualified' : f === 'proposal' ? 'Proposal' : 'Negotiation'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 ai-stagger">
              {deals.map((deal: Deal) => (
                <div key={deal.id} className="rounded-xl bg-white/5 p-4 hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-lg bg-gradient-to-br ${deal.gradient || 'from-indigo-500 to-purple-500'} flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0`}>
                      {deal.contactAvatar || (deal.contactId ? deal.contactId.substring(0, 2).toUpperCase() : '?')}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate">{deal.contactName || 'Unknown'}</p>
                      <p className="text-xs text-slate-400 truncate">{deal.title || ''}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>₹{(deal.value / 1000).toFixed(0)}K</span>
                      <span className="text-[9px] font-medium text-indigo-300">{deal.probability}% prob</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {deals.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No deals found</p>
                <p className="text-slate-400">Add your first deal to see pipeline analytics.</p>
              </div>
            )}
          </div>
        )}

        {/* INVOICES VIEW */}
        {viewMode === 'invoices' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search invoices..."
                  className="w-full pl-9 pr-3 py-2.5 ai-glass rounded-xl text-white text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {['all', 'paid', 'sent', 'overdue', 'cancelled'].map(f => (
                  <button
                    key={f}
                    onClick={() => setStageFilter(f)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                      stageFilter === f ? 'ai-aurora text-white' : 'ai-glass text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 ai-stagger">
              {invoices.map((invoice: Invoice) => (
                <div key={invoice.id} className="rounded-xl bg-white/5 p-4 hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-lg bg-gradient-to-br ${'from-indigo-500 to-purple-500'} flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0`}>
                      {invoice.number?.charAt(0) || '?' }
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate">{invoice.customerName || 'Unknown'}</p>
                      <p className="text-xs text-slate-400 truncate">{invoice.number || ''}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>₹${invoice.total.toLocaleString()}</span>
                      <span className="text-[9px] text-slate-400">{invoice.status}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {invoices.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No invoices found</p>
                <p className="text-slate-400">Create your first invoice to see billing history.</p>
              </div>
            )}
          </div>
        )}

        {/* LEDGER VIEW */}
        {viewMode === 'ledger' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ledger..."
                  className="w-full pl-9 pr-3 py-2.5 ai-glass rounded-xl text-white text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {['all', 'income', 'expense'].map(f => (
                  <button
                    key={f}
                    onClick={() => setStageFilter(f)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                      stageFilter === f ? 'ai-aurora text-white' : 'ai-glass text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 ai-stagger">
              {ledger.map((entry: LedgerEntry) => (
                <div key={entry.id} className="rounded-xl bg-white/5 p-4 hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-lg bg-gradient-to-br ${entry.type === 'income' ? 'from-emerald-500 to-teal-500' : 'from-red-500 to-orange-500'} flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0`}>
                      {entry.type === 'income' ? <ArrowUp /> : <ArrowDown />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate">{entry.description || '—'}</p>
                      <p className="text-xs text-slate-400 truncate">{entry.date}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>{entry.amount.toLocaleString()}</span>
                      <span className="text-[9px] text-slate-400">{entry.type}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {ledger.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No ledger entries found</p>
                <p className="text-slate-400">Record your first income or expense to see financial history.</p>
              </div>
            )}
          </div>
        )}

        {/* APPOINTMENTS VIEW */}
        {viewMode === 'appointments' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search appointments..."
                  className="w-full pl-9 pr-3 py-2.5 ai-glass rounded-xl text-white text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {['all', 'scheduled', 'confirmed', 'completed', 'cancelled'].map(f => (
                  <button
                    key={f}
                    onClick={() => setStageFilter(f)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                      stageFilter === f ? 'ai-aurora text-white' : 'ai-glass text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 ai-stagger">
              {appointments.map((appt: Appointment) => (
                <div key={appt.id} className="rounded-xl bg-white/5 p-4 hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-start gap-3">
                    <div className={`w-10 h-10 rounded-lg bg-gradient-to-br ${'from-purple-500 to-pink-500'} flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0`}>
                      <Calendar size={14} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate">{appt.clientName || 'Unknown'}</p>
                      <p className="text-xs text-slate-400 truncate">{appt.service || ''}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>{appt.date} {appt.time}</span>
                      <span className="text-[9px] font-medium text-indigo-300">{appt.status}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {appointments.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No appointments found</p>
                <p className="text-slate-400">Schedule your first appointment to see calendar view.</p>
              </div>
            )}
          </div>
        )}

        {/* GOALS VIEW */}
        {viewMode === 'goals' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search goals..."
                  className="w-full pl-9 pr-3 py-2.5 ai-glass rounded-xl text-white text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {['all', 'revenue', 'deals', 'leads', 'calls', 'meetings'].map(f => (
                  <button
                    key={f}
                    onClick={() => setStageFilter(f)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                      stageFilter === f ? 'ai-aurora text-white' : 'ai-glass text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 ai-stagger">
              {goals.map((goal: Goal) => (
                <div key={goal.id} className="rounded-xl bg-white/5 p-4 hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${goal.type === 'revenue' ? 'from-emerald-500 to-teal-500' : goal.type === 'deals' ? 'from-indigo-500 to-purple-500' : goal.type === 'leads' ? 'from-pink-500 to-rose-500' : goal.type === 'calls' ? 'from-orange-500 to-red-500' : 'from-cyan-500 to-blue-500'} flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0`}>
                      {goal.type === 'revenue' ? <TrendingUp size={12} /> : goal.type === 'deals' ? <Target size={12} /> : goal.type === 'leads' ? <Star size={12} /> : goal.type === 'calls' ? <Phone size={12} /> : <Brain size={12} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate">{goal.title}</p>
                      <p className="text-xs text-slate-400 truncate">{goal.period}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>{goal.current.toLocaleString()} / {goal.target.toLocaleString()}</span>
                      <span className="text-[9px] font-medium text-emerald-300">{goal.progress}%</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {goals.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No goals found</p>
                <p className="text-slate-400">Set your first monthly target to track progress.</p>
              </div>
            )}
          </div>
        )}

        {/* AUTOMATION VIEW */}
        {viewMode === 'automation' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search automation..."
                  className="w-full pl-9 pr-3 py-2.5 ai-glass rounded-xl text-white text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {['all', 'active', 'inactive'].map(f => (
                  <button
                    key={f}
                    onClick={() => setStageFilter(f)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize whitespace-nowrap transition-all ${
                      stageFilter === f ? 'ai-aurora text-white' : 'ai-glass text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {f === 'all' ? 'All' : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 ai-stagger">
              {automationRules.map((rule: { id: string; name: string; trigger: string; action: string; isActive: boolean }) => (
                <div key={rule.id} className="rounded-xl bg-white/5 p-4 hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${rule.isActive ? 'from-emerald-500 to-teal-500' : 'from-slate-500 to-slate-600'} flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0`}>
                      {rule.isActive ? <CheckCircle size={12} /> : <XCircle size={12} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm sm:text-base font-semibold text-white truncate">{rule.name}</p>
                      <p className="text-xs text-slate-400 truncate">{rule.trigger}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {automationRules.length === 0 && (
              <div className="col-span-full py-8 text-center text-slate-500">
                <p className="text-xl mb-2">No automation rules found</p>
                <p className="text-slate-400">Create your first automation rule to auto-follow up with leads.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Helper component: XCircle for automation inactive status
const XCircle: React.FC<{ size?: number }> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M18 6L6 18M6 6l12 12" />
  </svg>
);
