import React, { useRef, useState } from 'react';
import {
  Smartphone, Upload, UserPlus, MessageSquare, X, Check,
  AlertCircle, Loader2, Plus, FileText, Search,
} from 'lucide-react';
import { contactsAPI } from '../lib/api';

export interface MobileContact {
  id: string;
  name: string;
  phone: string;
  email?: string;
}

interface MobileContactsPickerProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called when user wants to message a picked contact (e.g. open chat in WhatsApp) */
  onMessage?: (contact: MobileContact) => void;
  /** Called after contacts are saved to the CRM/Profile */
  onImported?: (created: number, failed: number) => void;
  title?: string;
}

const cleanPhone = (raw: string) => {
  const digits = (raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? (digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.slice(-10)) : '';
};

const parseVCard = (text: string): MobileContact[] => {
  const cards = text.split(/BEGIN:VCARD/i).slice(1);
  const out: MobileContact[] = [];
  cards.forEach((card, idx) => {
    const body = card.split(/END:VCARD/i)[0];
    const lines = body.split(/\r?\n/).map(l => l.trim()).filter(l => /^(FN|N|TEL|EMAIL)[;:]/i.test(l));
    let name = '';
    let phone = '';
    let email = '';
    for (const line of lines) {
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const key = line.slice(0, colon).split(';')[0].toUpperCase();
      const val = line.slice(colon + 1).trim();
      if (key === 'FN' && !name) name = val;
      if (key === 'N' && !name) name = val.split(';').filter(Boolean).reverse().join(' ').trim();
      if (key === 'TEL' && !phone) phone = cleanPhone(val);
      if (key === 'EMAIL' && !email && val.includes('@')) email = val;
    }
    const finalPhone = phone || cleanPhone(body.match(/TEL[^:]*:(.+)/i)?.[1] || '');
    if (finalPhone) {
      out.push({ id: `vcf-${idx}`, name: name || finalPhone, phone: finalPhone, email: email || undefined });
    }
  });
  return out;
};

const parseCSV = (text: string): MobileContact[] => {
  const rows = text.split(/\r?\n/).map(r => r.trim()).filter(Boolean);
  if (rows.length === 0) return [];
  const first = rows[0].toLowerCase();
  const hasHeader = first.includes('name') || first.includes('phone') || first.includes('mobile');
  const cols = first.split(',').map(c => c.trim());
  const nameIdx = hasHeader ? Math.max(0, cols.findIndex(c => c.includes('name'))) : 0;
  const phoneIdx = hasHeader ? Math.max(0, cols.findIndex(c => c.includes('phone') || c.includes('mobile') || c.includes('contact'))) : 1;
  const emailIdx = hasHeader ? cols.findIndex(c => c.includes('email')) : -1;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  return dataRows.map((row, idx) => {
    const cells = row.split(',').map(c => c.trim().replace(/^"|"$/g, ''));
    const phone = cleanPhone(cells[phoneIdx] || '');
    return {
      id: `csv-${idx}`,
      name: cells[nameIdx] || phone,
      phone,
      email: emailIdx >= 0 ? cells[emailIdx] : undefined,
    };
  }).filter(c => c.phone);
};

const MobileContactsPicker: React.FC<MobileContactsPickerProps> = ({
  isOpen, onClose, onMessage, onImported, title = 'Mobile Contacts',
}) => {
  const [contacts, setContacts] = useState<MobileContact[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const notify = (text: string, error = false) => {
    setMessage({ text, error });
    setTimeout(() => setMessage(null), 4000);
  };

  const mergeContacts = (incoming: MobileContact[]) => {
    const byPhone = new Map<string, MobileContact>();
    [...contacts, ...incoming].forEach(c => {
      const phone = cleanPhone(c.phone);
      if (phone) byPhone.set(phone, { ...c, phone });
    });
    const merged = Array.from(byPhone.values());
    setContacts(merged);
    setSelectedIds(new Set(merged.map(c => `${c.phone}`)));
  };

  const pickFromDevice = async () => {
    const navContacts = (navigator as any)?.contacts;
    if (!navContacts?.select) {
      notify('Your browser does not support direct phone contact access. Upload a vCard/CSV or add manually below.', true);
      return;
    }
    try {
      setLoading(true);
      const picked = await navContacts.select(['name', 'tel', 'email'], { multiple: true });
      const parsed: MobileContact[] = (picked || []).map((p: any, i: number) => {
        const phone = cleanPhone((p.tel || [])[0] || '');
        return {
          id: `device-${i}-${phone}`,
          name: (p.name || [])[0] || phone,
          phone,
          email: (p.email || [])[0],
        };
      }).filter((c: MobileContact) => c.phone);
      if (parsed.length === 0) {
        notify('No contacts with a phone number were selected.', true);
      } else {
        mergeContacts(parsed);
        notify(`${parsed.length} contact(s) loaded from your phone.`);
      }
    } catch (err: any) {
      notify(err?.name === 'NotAllowedError' ? 'Contact permission denied.' : 'Could not read phone contacts.', true);
    } finally {
      setLoading(false);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = file.name.toLowerCase().endsWith('.vcf') || file.name.toLowerCase().endsWith('.vcard')
        ? parseVCard(text)
        : parseCSV(text);
      if (parsed.length === 0) {
        notify('No valid contacts found in that file.', true);
      } else {
        mergeContacts(parsed);
        notify(`${parsed.length} contact(s) loaded from ${file.name}.`);
      }
    } catch {
      notify('Failed to read file.', true);
    } finally {
      e.target.value = '';
    }
  };

  const addManual = () => {
    const phone = cleanPhone(manualPhone);
    if (!phone) {
      notify('Enter a valid 10-digit mobile number.', true);
      return;
    }
    mergeContacts([{ id: `manual-${phone}`, name: manualName.trim() || phone, phone }]);
    setManualName('');
    setManualPhone('');
    notify('Contact added to list.');
  };

  const toggle = (phone: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(phone)) next.delete(phone); else next.add(phone);
      return next;
    });
  };

  const selected = contacts.filter(c => selectedIds.has(c.phone));
  const visible = contacts.filter(c =>
    !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search)
  );

  const saveToProfile = async () => {
    if (selected.length === 0) {
      notify('Select at least one contact first.', true);
      return;
    }
    try {
      setLoading(true);
      const res = await contactsAPI.import({
        contacts: selected.map(c => ({
          name: c.name,
          phone: c.phone,
          ...(c.email ? { email: c.email } : {}),
          tags: ['Mobile Contacts'],
        })),
      });
      const created = res.data?.data?.created ?? selected.length;
      const failed = res.data?.data?.failed ?? 0;
      notify(`${created} contact(s) added to your Profile. You can now use them on PC.`);
      onImported?.(created, failed);
    } catch (err: any) {
      notify(err?.response?.data?.error || 'Failed to save contacts to Profile.', true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60" onClick={onClose}>
      <div
        className="bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
              <Smartphone size={18} className="text-green-600 dark:text-green-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-white">{title}</h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Pick phone contacts to message or add to your Profile</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" title="Close">
            <X size={18} />
          </button>
        </div>

        {/* Import actions */}
        <div className="p-4 space-y-3 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
          <button
            onClick={pickFromDevice}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 bg-green-500 hover:bg-green-600 text-white rounded-xl font-semibold text-sm disabled:opacity-60"
          >
            {loading ? <Loader2 size={17} className="animate-spin" /> : <Smartphone size={17} />}
            Choose from Phone Contacts
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => fileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 py-2.5 border border-gray-300 dark:border-gray-600 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              <Upload size={15} /> Import vCard / CSV
            </button>
            <input ref={fileRef} type="file" accept=".vcf,.vcard,.csv,text/vcard,text/csv" className="hidden" onChange={handleFile} />
            <button
              onClick={addManual}
              className="flex items-center justify-center gap-1.5 py-2.5 border border-gray-300 dark:border-gray-600 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              <Plus size={15} /> Add Manually
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualName}
              onChange={e => setManualName(e.target.value)}
              placeholder="Name (optional)"
              className="flex-1 min-w-0 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
            />
            <input
              type="tel"
              value={manualPhone}
              onChange={e => setManualPhone(e.target.value)}
              placeholder="Mobile number"
              className="flex-1 min-w-0 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
            />
          </div>
          {message && (
            <div className={`flex items-start gap-2 p-2.5 rounded-lg text-xs ${message.error ? 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300' : 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300'}`}>
              {message.error ? <AlertCircle size={15} className="flex-shrink-0 mt-0.5" /> : <Check size={15} className="flex-shrink-0 mt-0.5" />}
              <span>{message.text}</span>
            </div>
          )}
        </div>

        {/* Contact list */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {contacts.length > 0 && (
            <div className="px-4 pt-3 pb-1">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search loaded contacts..."
                  className="w-full pl-9 pr-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg text-xs bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                />
              </div>
            </div>
          )}
          {visible.length === 0 ? (
            <div className="py-10 px-6 text-center text-gray-500 dark:text-gray-400">
              <FileText size={28} className="mx-auto mb-2 text-gray-300 dark:text-gray-600" />
              <p className="text-sm font-medium">No contacts loaded yet</p>
              <p className="text-xs mt-1">Choose from your phone, import a vCard/CSV, or add a number manually.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {visible.map(c => {
                const isSelected = selectedIds.has(c.phone);
                return (
                  <div key={c.phone} className="flex items-center gap-3 px-4 py-2.5">
                    <button
                      onClick={() => toggle(c.phone)}
                      className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 ${isSelected ? 'bg-green-500 border-green-500 text-white' : 'border-gray-300 dark:border-gray-600'}`}
                      title="Select contact"
                    >
                      {isSelected && <Check size={13} />}
                    </button>
                    <div className="w-9 h-9 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-xs font-bold text-green-700 dark:text-green-300 flex-shrink-0">
                      {c.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{c.name}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">+91 {c.phone}{c.email ? ` • ${c.email}` : ''}</p>
                    </div>
                    {onMessage && (
                      <button
                        onClick={() => { onMessage(c); onClose(); }}
                        className="p-2 rounded-lg bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 hover:bg-green-100 flex-shrink-0"
                        title="Send message"
                      >
                        <MessageSquare size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer actions */}
        {contacts.length > 0 && (
          <div className="p-3 sm:p-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 flex gap-2 flex-shrink-0">
            <button
              onClick={saveToProfile}
              disabled={loading || selected.length === 0}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-50"
            >
              <UserPlus size={15} /> Add {selected.length ? `(${selected.length})` : ''} to Profile
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default MobileContactsPicker;
