import { useEffect, useState } from 'react';
import { useToast } from './Toast';
import { aiProvidersAPI } from '../lib/api';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

// Permanent flag — set once a key has been added (or was already present).
const COMPLETED_KEY = 'byok_welcome_completed';
// Session flag — if the user dismisses the prompt without adding a key,
// it stays hidden for this session but can reappear on the next open.
const SESSION_DISMISS_KEY = 'byok_welcome_dismissed';

interface ProviderMeta {
  name: string;
  defaultModel: string;
  hint: string;
  requiresBaseUrl: boolean;
}

const PROVIDER_LABELS: Record<string, string> = {
  groq: 'Groq',
  nvidia: 'NVIDIA NIM',
  openrouter: 'OpenRouter',
};

const PROVIDER_EMOJI: Record<string, string> = {
  groq: '⚡',
  nvidia: '🎮',
  openrouter: '🛣️',
};

export default function AiKeyWelcomeModal({ scope }: { scope?: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [providers, setProviders] = useState<ProviderMeta[]>([]);
  const [form, setForm] = useState({ provider: 'groq', key: '', defaultModel: '' });
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Scope flags per business/user so a different account on the same browser
  // still gets prompted until it adds its own key.
  const completedKey = `${COMPLETED_KEY}:${scope || 'global'}`;
  const sessionDismissKey = `${SESSION_DISMISS_KEY}:${scope || 'global'}`;

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      try {
        // Already added a key before, or dismissed for this session.
        if (localStorage.getItem(completedKey) === '1') return;
        if (sessionStorage.getItem(sessionDismissKey) === '1') return;

        const res = await aiProvidersAPI.list();
        if (cancelled || !res.data?.success) return;

        const keys = res.data.data?.keys || [];
        const provs: ProviderMeta[] = res.data.data?.providers || [];

        if (keys.length > 0) {
          // A key already exists on the account — never prompt again.
          localStorage.setItem(completedKey, '1');
          return;
        }

        if (provs.length > 0) {
          setProviders(provs);
          setForm((prev) => ({
            ...prev,
            provider: provs.some((p) => p.name === prev.provider) ? prev.provider : provs[0].name,
          }));
          setOpen(true);
        }
      } catch {
        // Never block the app if the check fails (offline, 403, etc.).
      }
    };

    check();
    return () => {
      cancelled = true;
    };
  }, [completedKey, sessionDismissKey]);

  const dismissForSession = () => {
    sessionStorage.setItem(sessionDismissKey, '1');
    setError('');
    setForm((prev) => ({ ...prev, key: '', defaultModel: '' }));
    setShowKey(false);
    setOpen(false);
  };

  const handleSave = async () => {
    if (!form.key.trim()) {
      setError('API key is required');
      return;
    }
    setSaving(true);
    setError('');
    try {
      // Server tests the key first and only persists it on success.
      const res = await aiProvidersAPI.save(form.provider, {
        key: form.key.trim(),
        defaultModel: form.defaultModel.trim() || undefined,
      });
      if (res.data?.success) {
        localStorage.setItem(completedKey, '1');
        toast.success('API key saved and tested successfully');
        setOpen(false);
      } else {
        setError(res.data?.error || 'Key test failed');
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Key test failed');
    } finally {
      // Never keep the key in component state after submit.
      setForm((prev) => ({ ...prev, key: '' }));
      setShowKey(false);
      setSaving(false);
    }
  };

  if (!open) return null;

  const selectedProvider = providers.find((p) => p.name === form.provider);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={dismissForSession} />

      {/* Dialog */}
      <div className="relative bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 w-full max-w-md max-h-[90vh] overflow-y-auto animate-slide-up">
        {/* Header */}
        <div className="flex items-start justify-between p-5 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/20 flex-shrink-0">
              <KeyRound size={22} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                Add your AI API key
                <Sparkles size={14} className="text-amber-500" />
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                One-time setup — use your own free AI key
              </p>
            </div>
          </div>
          <button
            onClick={dismissForSession}
            className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
            aria-label="Close"
            title="Maybe later"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          {/* Why */}
          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/40 rounded-xl p-3">
            <p className="text-xs text-blue-800 dark:text-blue-300 leading-relaxed">
              AI features run on <strong>your own provider key</strong> (Groq / NVIDIA / OpenRouter) —
              usage is <strong>free of platform credits</strong> and your key stays private.
            </p>
          </div>

          {/* Provider */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              Provider
            </label>
            <div className="relative">
              <select
                value={form.provider}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, provider: e.target.value, key: '', defaultModel: '' }));
                  setError('');
                }}
                className="w-full px-3 py-2.5 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              >
                {providers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {PROVIDER_EMOJI[p.name] || ''} {PROVIDER_LABELS[p.name] || p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* API key */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              API Key
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={form.key}
                onChange={(e) => setForm((prev) => ({ ...prev, key: e.target.value }))}
                autoComplete="off"
                className="w-full px-3 py-2.5 pr-16 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent font-mono text-sm"
                placeholder="Paste your API key"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 flex items-center gap-1"
            >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                {showKey ? 'Hide' : 'Show'}
              </button>
            </div>
            {selectedProvider?.hint && (
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
                Get a free key from: <span className="text-blue-500">{selectedProvider.hint}</span>
              </p>
            )}
          </div>

          {/* Model (optional) */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              Model <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={form.defaultModel}
              onChange={(e) => setForm((prev) => ({ ...prev, defaultModel: e.target.value }))}
              className="w-full px-3 py-2.5 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent font-mono text-sm"
              placeholder={selectedProvider?.defaultModel || 'e.g. openai/gpt-oss-120b'}
            />
          </div>

          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-3 flex items-start gap-2">
              <AlertTriangle size={16} className="text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
              <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-3 pt-1">
            <button
              onClick={handleSave}
              disabled={saving || !form.key.trim()}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-xl hover:from-blue-700 hover:to-purple-700 transition-all disabled:opacity-50 font-semibold text-sm shadow-lg shadow-blue-500/20"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              {saving ? 'Saving & testing...' : 'Save & test'}
            </button>
            <button
              onClick={dismissForSession}
              disabled={saving}
              className="px-4 py-2.5 text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors disabled:opacity-50"
            >
              Maybe later
            </button>
          </div>

          {/* Footnote */}
          <p className="text-[11px] text-gray-400 dark:text-gray-500 flex items-start gap-1.5">
            <ShieldCheck size={13} className="mt-0.5 shrink-0 text-green-600" />
            Key is encrypted at rest, never shown again (only last 4 chars). You can change or
            remove it anytime in Settings → AI Keys.
          </p>
        </div>
      </div>
    </div>
  );
}
