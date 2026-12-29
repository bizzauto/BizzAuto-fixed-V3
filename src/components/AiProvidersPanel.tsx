import { useState, useEffect, useCallback } from 'react';
import { useToast } from './Toast';
import { aiProvidersAPI } from '../lib/api';
import {
  Loader2,
  Trash2,
  FlaskConical,
  KeyRound,
  ShieldCheck,
  Eye,
  EyeOff,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';

interface SavedProviderKey {
  provider: string;
  keyHint: string | null;
  baseUrl: string | null;
  defaultModel: string | null;
  isActive: boolean;
  isDefault: boolean;
  lastValidatedAt: string | null;
}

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

export default function AiProvidersPanel() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [keys, setKeys] = useState<SavedProviderKey[]>([]);
  const [providers, setProviders] = useState<ProviderMeta[]>([]);
  const [form, setForm] = useState({ provider: 'groq', key: '', defaultModel: '' });
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await aiProvidersAPI.list();
      if (res.data?.success) {
        setKeys(res.data.data?.keys || []);
        setProviders(res.data.data?.providers || []);
      }
    } catch {
      toast.error('Failed to load AI provider keys');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedProvider = providers.find((p) => p.name === form.provider);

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
        toast.success('Key saved and tested successfully');
        setForm((prev) => ({ ...prev, key: '', defaultModel: '' }));
        setShowKey(false);
        await load();
      } else {
        setError(res.data?.error || 'Key test failed');
      }
    } catch (error: any) {
      setError(error?.response?.data?.error || 'Key test failed');
    } finally {
      // Never keep the key in component state after submit.
      setForm((prev) => ({ ...prev, key: '' }));
      setShowKey(false);
      setSaving(false);
    }
  };

  const handleTestSaved = async (provider: string) => {
    setTestingProvider(provider);
    setError('');
    try {
      const res = await aiProvidersAPI.test(provider);
      if (res.data?.success) {
        toast.success(`${PROVIDER_LABELS[provider] || provider} key works (${res.data.data.latencyMs}ms)`);
      } else {
        setError(res.data?.error || 'Key test failed');
      }
    } catch (error: any) {
      setError(error?.response?.data?.error || 'Key test failed');
    } finally {
      setTestingProvider(null);
    }
  };

  const handleRemove = async (key: SavedProviderKey) => {
    const label = PROVIDER_LABELS[key.provider] || key.provider;
    if (!window.confirm(`Remove your saved ${label} key? AI requests will fall back to the platform until you add another key.`)) {
      return;
    }
    try {
      const res = await aiProvidersAPI.remove(key.provider);
      if (res.data?.success) {
        toast.success('Key removed');
        await load();
      } else {
        toast.error(res.data?.error || 'Failed to remove key');
      }
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to remove key');
    }
  };

  if (loading) {
    return (
      <div className="mt-8 bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-6 border border-gray-200 dark:border-gray-700 flex items-center justify-center">
        <Loader2 className="animate-spin text-blue-600" size={24} />
      </div>
    );
  }

  return (
    <div className="mt-8 bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-4 sm:p-5 md:p-6 border border-gray-200 dark:border-gray-700">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2 flex items-center gap-2">
        <KeyRound className="text-blue-600" size={20} />
        AI Keys (Bring Your Own)
      </h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-1">
        Add your own free/paid AI provider keys. Your keys are used first, and AI usage with your
        keys doesn&apos;t consume platform credits.
      </p>
      <p className="text-xs text-gray-400 dark:text-gray-500 mb-4 flex items-start gap-1.5">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-green-600" />
        Keys are encrypted at rest and never displayed again — only the last 4 characters are shown.
        If a saved key fails, we show an error instead of silently switching to platform keys.
      </p>

      {/* Saved keys */}
      {keys.length === 0 ? (
        <div className="text-center py-6 bg-gray-50 dark:bg-gray-700/30 rounded-xl border border-dashed border-gray-300 dark:border-gray-600">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
            No AI provider keys added yet. Add your first free key below to use your own quota.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {keys.map((key) => (
            <div
              key={key.provider}
              className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-xl border transition-all ${
                key.isActive
                  ? 'bg-gray-50 dark:bg-gray-700/50 border-gray-200 dark:border-gray-600'
                  : 'bg-gray-100/50 dark:bg-gray-800/50 border-gray-200 dark:border-gray-700 opacity-60'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-2xl">
                  {key.provider === 'groq' ? '⚡' : key.provider === 'nvidia' ? '🎮' : '🛣️'}
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 dark:text-white truncate">
                    {PROVIDER_LABELS[key.provider] || key.provider}
                    {key.isDefault && (
                      <span className="ml-2 text-xs px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full font-medium">
                        Default
                      </span>
                    )}
                    <span className="ml-2 text-xs font-mono text-gray-400">{key.keyHint}</span>
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                    {key.defaultModel || 'default model'}
                    {key.lastValidatedAt && ` · validated ${new Date(key.lastValidatedAt).toLocaleDateString()}`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleTestSaved(key.provider)}
                  disabled={testingProvider === key.provider}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors disabled:opacity-50"
                  title="Send a tiny test request"
                >
                  {testingProvider === key.provider ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <FlaskConical size={12} />
                  )}
                  Test
                </button>
                <button
                  onClick={() => handleRemove(key)}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                  title="Remove key"
                >
                  <Trash2 size={12} /> Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / replace form */}
      <div className="mt-4 p-4 bg-gray-50 dark:bg-gray-700/30 rounded-xl border border-gray-200 dark:border-gray-600 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Provider
            </label>
            <select
              value={form.provider}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, provider: e.target.value, key: '', defaultModel: '' }));
                setError('');
              }}
              className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              {providers.map((p) => (
                <option key={p.name} value={p.name}>
                  {PROVIDER_LABELS[p.name] || p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Model <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={form.defaultModel}
              onChange={(e) => setForm((prev) => ({ ...prev, defaultModel: e.target.value }))}
              className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent font-mono text-sm"
              placeholder={selectedProvider?.defaultModel || 'e.g. openai/gpt-oss-120b'}
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            API Key
          </label>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              value={form.key}
              onChange={(e) => setForm((prev) => ({ ...prev, key: e.target.value }))}
              autoComplete="off"
              className="w-full px-4 py-2.5 pr-16 border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent font-mono text-sm"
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
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">Get it from: {selectedProvider.hint}</p>
          )}
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-3 flex items-start gap-2">
            <AlertTriangle size={16} className="text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
            <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <button
            onClick={handleSave}
            disabled={saving || !form.key.trim()}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl hover:from-blue-700 hover:to-indigo-700 transition-all disabled:opacity-50 font-semibold text-sm"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
            {saving ? 'Saving & testing...' : 'Save & test'}
          </button>
        </div>

        <p className="text-xs text-gray-400 dark:text-gray-500">
          By adding a key you confirm it belongs to you or your organization and that you use it in
          compliance with the provider&apos;s Terms of Service and our{' '}
          <a href="/terms" target="_blank" rel="noreferrer" className="text-blue-500 hover:underline">
            Terms of Service
          </a>{' '}
          and{' '}
          <a href="/privacy" target="_blank" rel="noreferrer" className="text-blue-500 hover:underline">
            Privacy Policy
          </a>
          . The key is encrypted at rest, used only for your own AI requests, and can be removed anytime.
        </p>
      </div>
    </div>
  );
}