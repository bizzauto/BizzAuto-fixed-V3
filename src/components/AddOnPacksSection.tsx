import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../lib/authStore';
import { useToast } from './Toast';
import {
  Package,
  MessageSquare,
  Phone,
  Brain,
  Lock,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';

interface AddOn {
  id: string;
  cycle: 'one-time' | 'monthly';
  title: string;
  desc: string;
  price: number;
  unit: string;
  icon: React.ReactNode;
  gradient: string;
}

const ADD_ONS: AddOn[] = [
  {
    id: 'ai-credits',
    cycle: 'one-time',
    title: 'AI Credits Top-up',
    desc: 'Extra AI credits for auto-replies, broadcasts & smart replies',
    price: 499,
    unit: 'one-time',
    icon: <Brain size={18} />,
    gradient: 'from-violet-500 to-fuchsia-500',
  },
  {
    id: 'message-topup',
    cycle: 'one-time',
    title: 'Message Top-up',
    desc: '5,000 extra WhatsApp messages, never expires',
    price: 299,
    unit: 'one-time',
    icon: <MessageSquare size={18} />,
    gradient: 'from-emerald-500 to-teal-500',
  },
  {
    id: 'extra-number',
    cycle: 'monthly',
    title: 'Extra WhatsApp Number',
    desc: 'Connect an additional WhatsApp number to the same account',
    price: 999,
    unit: '/month',
    icon: <Phone size={18} />,
    gradient: 'from-amber-500 to-orange-500',
  },
];

/**
 * Add-on Packs section for WhatsApp settings.
 * Free-trial users see a locked "upgrade to unlock" state (like pingly.in).
 * Paid subscribers see purchasable top-ups and extra WhatsApp numbers.
 */
export default function AddOnPacksSection() {
  const navigate = useNavigate();
  const toast = useToast();
  const { business } = useAuthStore();

  const plan = (business?.plan || 'FREE').toUpperCase();
  const isPaid = plan !== 'FREE' && plan !== 'TRIAL';

  const handleBuy = (addOn: AddOn) => {
    // Add-on checkout is not wired to Razorpay yet — surface a clear next step.
    toast.info(`"${addOn.title}" purchase will be enabled soon. Contact support to add it now.`);
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-4 sm:p-5 md:p-6">
      <div className="flex items-start justify-between mb-1">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900/30 rounded-lg flex items-center justify-center">
            <Package size={20} className="text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              Add-on Packs
              {!isPaid && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400">
                  <Lock size={10} /> PAID ONLY
                </span>
              )}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Top-ups are one-time · extra WhatsApp numbers are monthly
            </p>
          </div>
        </div>
      </div>

      {!isPaid ? (
        /* ---------- Locked state for free-trial customers ---------- */
        <div className="mt-4 rounded-xl border border-dashed border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/10 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center flex-shrink-0">
              <Sparkles size={18} className="text-amber-600 dark:text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                Add-ons are for paid subscribers only
              </p>
              <p className="text-xs text-amber-700/90 dark:text-amber-400/90 mt-1 leading-relaxed">
                You're currently on a free trial. Upgrade to any paid plan to unlock add-on packs —
                message top-ups, AI credits, and extra WhatsApp numbers.
              </p>
              <button
                onClick={() => navigate('/pricing')}
                className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-lg text-sm font-semibold hover:from-amber-600 hover:to-orange-600 transition-all shadow-sm"
              >
                Upgrade My Plan <ArrowUpRight size={15} />
              </button>
            </div>
          </div>

          {/* Preview of what they unlock */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
            {ADD_ONS.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/70 dark:bg-gray-900/40 border border-amber-100 dark:border-amber-800/40 opacity-70"
              >
                <span className={`w-7 h-7 rounded-md bg-gradient-to-br ${a.gradient} text-white flex items-center justify-center flex-shrink-0`}>
                  {a.icon}
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-gray-700 dark:text-gray-300 truncate">{a.title}</p>
                  <p className="text-[10px] text-gray-400">₹{a.price}{a.unit}</p>
                </div>
                <Lock size={12} className="ml-auto text-amber-500 flex-shrink-0" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* ---------- Unlocked state for paid subscribers ---------- */
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ADD_ONS.map((addOn) => (
            <div
              key={addOn.id}
              className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 flex flex-col hover:shadow-md transition-shadow"
            >
              <div className="flex items-center gap-2.5 mb-2">
                <span className={`w-9 h-9 rounded-lg bg-gradient-to-br ${addOn.gradient} text-white flex items-center justify-center flex-shrink-0`}>
                  {addOn.icon}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{addOn.title}</p>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400">
                    {addOn.cycle}
                  </span>
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 flex-1 leading-relaxed">{addOn.desc}</p>
              <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-100 dark:border-gray-700">
                <span className="text-lg font-bold text-gray-900 dark:text-white">
                  ₹{addOn.price.toLocaleString()}
                  <span className="text-xs font-normal text-gray-400">{addOn.unit}</span>
                </span>
                <button
                  onClick={() => handleBuy(addOn)}
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold transition-colors"
                >
                  Buy
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
