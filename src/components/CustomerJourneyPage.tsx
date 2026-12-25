import { useState } from 'react';
import { GitBranch, Users, Eye, MessageSquare, Mail, Phone, CheckCircle2 } from 'lucide-react';

interface JourneyStage {
  id: string;
  name: string;
  type: string;
  count: number;
  conversionRate: number;
  dropOff: number;
  color: string;
}

export default function CustomerJourneyPage() {
  const [stages] = useState<JourneyStage[]>([]);
  const touchpoints: { channel: string; sent: number; delivered: number; read: number; clicks: number; icon: React.ReactNode }[] = [];

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 flex items-center gap-2">
          <GitBranch className="text-violet-600" /> Customer Journey Mapping
        </h1>
        <p className="text-gray-600 mt-1">Visualize customer paths and optimize touchpoints</p>
      </div>

      {/* Funnel */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
          <Users size={18} /> Conversion Funnel
        </h3>
        {stages.length === 0 ? (
          <div className="text-center py-10 text-gray-400">
            <p className="text-sm">No journey data yet.</p>
            <p className="text-xs mt-1">Once your contacts move through your pipeline, the funnel appears here.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {stages.map((stage, i) => (
              <div key={stage.id} className="flex items-center gap-4">
                <div className="w-36 text-sm text-gray-700 font-medium text-right">{stage.name}</div>
                <div className="flex-1 relative">
                  <div className="h-10 rounded-lg bg-gray-100">
                    <div
                      className={`h-10 rounded-lg ${stage.color} flex items-center justify-between px-4 text-white text-sm font-medium transition-all`}
                      style={{ width: `${stage.conversionRate}%`, minWidth: '80px' }}
                    >
                      <span>{stage.count.toLocaleString()}</span>
                      <span className="text-xs opacity-80">{stage.conversionRate}%</span>
                    </div>
                  </div>
                </div>
                {i < stages.length - 1 && (
                  <div className="text-xs text-red-500 w-20 text-right">
                    -{stage.dropOff > 0 ? stages[i + 1]?.dropOff : stage.dropOff}% drop
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Touchpoints */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-6">
        <h3 className="font-semibold text-gray-900 mb-4 flex items-center gap-2">
          <Eye size={18} /> Channel Touchpoints
        </h3>
        {touchpoints.length === 0 ? (
          <div className="text-center py-10 text-gray-400">
            <p className="text-sm">No channel touchpoint data yet.</p>
            <p className="text-xs mt-1">Connect a channel and send a campaign to see reach and click metrics.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {touchpoints.map((tp) => (
              <div key={tp.channel} className="bg-gray-50 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-3 text-gray-700 font-medium">
                  {tp.icon} {tp.channel}
                </div>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-gray-500">Sent</span><span>{tp.sent.toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Delivered</span><span>{tp.delivered.toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Read</span><span>{tp.read.toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Clicks</span><span className="font-medium">{tp.clicks.toLocaleString()}</span></div>
                </div>
                <div className="mt-3">
                  <div className="h-2 bg-gray-200 rounded-full">
                    <div className="h-2 bg-violet-500 rounded-full" style={{ width: `${(tp.clicks / tp.sent) * 100}%` }} />
                  </div>
                  <div className="text-xs text-gray-400 mt-1">{((tp.clicks / tp.sent) * 100).toFixed(1)}% click rate</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Insights */}
      <div className="bg-gradient-to-r from-violet-600 to-purple-600 rounded-xl p-6 text-white">
        <h3 className="font-semibold mb-3 flex items-center gap-2">
          <CheckCircle2 size={18} /> AI Journey Insights
        </h3>
        {stages.length === 0 ? (
          <div className="bg-white/10 rounded-lg p-3 text-sm text-white/80">
            Add journey data to unlock AI insights about drop-off, best channels, and quick wins.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="bg-white/10 rounded-lg p-3">
              <div className="font-medium">Biggest Drop-off</div>
              <div>Analyze your funnel stages to find the biggest drop-off point.</div>
            </div>
            <div className="bg-white/10 rounded-lg p-3">
              <div className="font-medium">Best Channel</div>
              <div>Channel performance comparison will appear once data is available.</div>
            </div>
            <div className="bg-white/10 rounded-lg p-3">
              <div className="font-medium">Quick Win</div>
              <div>AI suggestions will appear once you have enough engagement data.</div>
            </div>
            <div className="bg-white/10 rounded-lg p-3">
              <div className="font-medium">Revenue Impact</div>
              <div>Fix the biggest drop-off to see projected revenue impact.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
