import { useEffect, useState } from 'react';
import { useAuthStore } from '../lib/authStore';
import { useToast } from './Toast';
import { settingsAPI } from '../lib/api';
import {
  DEFAULT_USER_MENU,
  FULL_MENU_ROLES,
  MENU_CACHE_KEY,
  MenuItem,
  menuItems,
  menuSections,
  settingsMenuItems,
} from '../layouts/AuthLayout';
import { LayoutGrid, Loader2, RotateCcw, Save, ShieldCheck } from 'lucide-react';

export default function MenuAccessSettings() {
  const { user } = useAuthStore();
  const toast = useToast();
  const role = user?.role || 'USER';
  const canConfigure = FULL_MENU_ROLES.includes(role);

  const [selected, setSelected] = useState<string[]>(DEFAULT_USER_MENU);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!canConfigure) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await settingsAPI.getMenuAccess();
        if (!cancelled && res.data?.success) {
          const paths = res.data.data?.userMenu;
          if (Array.isArray(paths)) setSelected(paths);
        }
      } catch {
        // Keep defaults if config can't be loaded.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canConfigure]);

  if (!canConfigure) return null;

  // Only items that can actually be shown to regular USERs are selectable.
  // Admin-only tabs (billing, team, API keys, audit log, user management)
  // remain restricted to admins regardless of this setting.
  const groups: { label: string; items: MenuItem[] }[] = [
    { label: 'Main Menu', items: menuItems },
    ...menuSections,
    { label: 'Settings', items: settingsMenuItems },
  ].map((g) => ({
    ...g,
    items: g.items.filter((item) => !item.roles || item.roles.includes('USER')),
  }))
   .filter((g) => g.items.length > 0);

  const toggle = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await settingsAPI.updateMenuAccess({ userMenu: selected });
      if (res.data?.success) {
        const saved: string[] = res.data.data?.userMenu || selected;
        setSelected(saved);
        try {
          localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(saved));
        } catch { /* ignore */ }
        window.dispatchEvent(new Event('menu-access-updated'));
        toast.success('Sidebar menu access saved');
      } else {
        toast.error(res.data?.error || 'Failed to save menu access');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to save menu access');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setSelected(DEFAULT_USER_MENU);
  };

  return (
    <div className="mt-8 bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-4 sm:p-5 md:p-6 border border-gray-200 dark:border-gray-700">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2 flex items-center gap-2">
        <LayoutGrid className="text-blue-600" size={20} />
        Sidebar Menu Access
      </h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-1">
        Choose which tabs regular users (<strong>USER</strong>) can see in the sidebar.
        Unchecked tabs stay hidden for them so their menu stays clean.
      </p>
      <p className="text-xs text-gray-400 dark:text-gray-500 mb-4 flex items-start gap-1.5">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-green-600" />
        Admins, Owners and Super Admins always see every tab. Admin-only tabs (Billing, Team, API
        Keys, Audit Log, User Management) stay limited to admins and are not listed here.
      </p>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="animate-spin text-blue-600" size={24} />
        </div>
      ) : (
        <>
          <div className="space-y-4">
            {groups.map((group) => (
              <div key={group.label}>
                <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">
                  {group.label}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  {group.items.map((item) => {
                    const checked = selected.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800'
                            : 'bg-gray-50 dark:bg-gray-700/30 border-transparent hover:bg-gray-100 dark:hover:bg-gray-700/50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(item.id)}
                          className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 accent-blue-600"
                        />
                        <span className="flex items-center justify-center w-5 h-5 text-gray-500 dark:text-gray-400 shrink-0">
                          {item.icon}
                        </span>
                        <span
                          className={`text-sm ${
                            checked
                              ? 'text-gray-900 dark:text-white font-medium'
                              : 'text-gray-600 dark:text-gray-400'
                          }`}
                        >
                          {item.label}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 mt-5 pt-4 border-t border-gray-200 dark:border-gray-700">
            <p className="text-xs text-gray-400 dark:text-gray-500">
              {selected.length} tab{selected.length === 1 ? '' : 's'} visible to regular users
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
              >
                <RotateCcw size={14} /> Reset to default
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex items-center gap-2 px-5 py-2 text-sm font-semibold bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-xl hover:from-blue-700 hover:to-purple-700 transition-all disabled:opacity-50"
              >
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                {saving ? 'Saving...' : 'Save Menu Access'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
