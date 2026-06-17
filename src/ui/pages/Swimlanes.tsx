import { useState } from 'react';
import { useSwimlanes, useSwimlanDetail } from '../hooks/useApi';
import SwimlaneBadge from '../components/SwimlaneBadge';
import { formatDateLabel, formatINR, formatNum, SWIMLANE_CONFIG } from '../lib/format';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

export default function Swimlanes({ range }: { range: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const { data: summary, isLoading } = useSwimlanes(range);
  const { data: detail } = useSwimlanDetail(selected || 'A', range);

  if (isLoading) return <div className="text-gray-500 py-8">Loading swimlanes...</div>;

  return (
    <div className="space-y-6">
      {/* Swimlane selector */}
      <div className="flex gap-3">
        {['A', 'B', 'C', 'D'].map((sl) => {
          const config = SWIMLANE_CONFIG[sl];
          const d = summary?.swimlanes?.find((s: any) => s.swimlane === sl);
          const isSelected = selected === sl || (!selected && sl === 'A');

          return (
            <button
              key={sl}
              onClick={() => setSelected(sl)}
              className={`flex-1 rounded-xl border-2 p-4 text-left transition-all ${
                isSelected ? 'border-gray-900 shadow-md' : 'border-gray-200 hover:border-gray-300'
              }`}
              style={{ borderLeftColor: config.color, borderLeftWidth: 4 }}
            >
              <SwimlaneBadge swimlane={sl} />
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <p className="text-xs text-gray-500">Leads</p>
                  <p className="font-bold">{d?.leads_created || 0}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Spend</p>
                  <p className="font-bold">₹{formatINR(d?.spend || 0)}</p>
                </div>
              </div>
              {d?.engagement && (
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <p className="text-gray-400">Bounce</p>
                    <p className={`font-semibold ${d.engagement.bounce_pct > 85 ? 'text-red-600' : d.engagement.bounce_pct > 60 ? 'text-orange-500' : 'text-green-600'}`}>
                      {d.engagement.bounce_pct}%
                    </p>
                  </div>
                  <div>
                    <p className="text-gray-400">Avg Time</p>
                    <p className={`font-semibold ${d.engagement.avg_duration_sec < 15 ? 'text-red-600' : 'text-gray-700'}`}>
                      {d.engagement.avg_duration_sec}s
                    </p>
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Detail view */}
      {detail && (
        <>
          {/* KPIs */}
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4 text-sm">
              {[
                { label: 'Spend', value: `₹${formatINR(detail.kpis.spend)}` },
                { label: 'Leads', value: formatNum(detail.kpis.leads_created) },
                { label: 'Contacted', value: formatNum(detail.kpis.leads_contacted) },
                { label: 'Hot', value: formatNum(detail.kpis.leads_hot) },
                { label: 'Converted', value: formatNum(detail.kpis.leads_converted) },
                { label: 'Lost', value: formatNum(detail.kpis.leads_lost) },
                { label: 'Revenue', value: `₹${formatINR(detail.kpis.revenue)}` },
              ].map((kpi) => (
                <div key={kpi.label}>
                  <p className="text-xs text-gray-500">{kpi.label}</p>
                  <p className="text-lg font-bold">{kpi.value}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Trend */}
          {detail.trend.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Daily Trend</h3>
              <ResponsiveContainer width="100%" height={250}>
                <AreaChart data={detail.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={formatDateLabel} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="leads" stroke="#3b82f6" fill="#dbeafe" name="Leads" />
                  <Area type="monotone" dataKey="hot" stroke="#f59e0b" fill="#fef3c7" name="Hot" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Campaigns in this swimlane */}
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Campaigns</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-gray-500">
                    <th className="text-left py-2">Name</th>
                    <th className="text-left py-2">Status</th>
                    <th className="text-right py-2">Budget</th>
                    <th className="text-right py-2">Spend</th>
                    <th className="text-right py-2">Impressions</th>
                    <th className="text-right py-2">Clicks</th>
                    <th className="text-right py-2">Leads</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.campaigns.map((c: any) => (
                    <tr key={c.id} className="border-b border-gray-100">
                      <td className="py-2 font-medium">{c.name}</td>
                      <td className="py-2">
                        <span className={`px-1.5 py-0.5 rounded text-xs ${c.effective_status === 'ACTIVE' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                          {c.effective_status}
                        </span>
                      </td>
                      <td className="py-2 text-right">{c.daily_budget ? `₹${(c.daily_budget / 100).toFixed(0)}/d` : '-'}</td>
                      <td className="py-2 text-right">₹{formatINR(c.spend)}</td>
                      <td className="py-2 text-right">{formatNum(c.impressions)}</td>
                      <td className="py-2 text-right">{formatNum(c.clicks)}</td>
                      <td className="py-2 text-right">{c.leads + c.messaging_conversations}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Lead Sources */}
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Lead Sources (NeoDove)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-gray-500">
                    <th className="text-left py-2">Campaign</th>
                    <th className="text-right py-2">Total</th>
                    <th className="text-right py-2">In-Progress</th>
                    <th className="text-right py-2">Hot</th>
                    <th className="text-right py-2">Lost</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.leadSources.map((s: any, i: number) => (
                    <tr key={i} className="border-b border-gray-100">
                      <td className="py-2 font-medium">{s.campaign_name || 'Unknown'}</td>
                      <td className="py-2 text-right">{s.count}</td>
                      <td className="py-2 text-right">{s.in_progress}</td>
                      <td className="py-2 text-right">{s.hot}</td>
                      <td className="py-2 text-right">{s.lost}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
