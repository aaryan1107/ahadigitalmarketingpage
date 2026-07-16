import { useNavigate } from 'react-router-dom';
import { useOverview } from '../hooks/useApi';
import KPICard from '../components/KPICard';
import SwimlaneBadge from '../components/SwimlaneBadge';
import { formatDateLabel, formatINR, formatINRFull, formatNum, SWIMLANE_CONFIG } from '../lib/format';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Legend, PieChart, Pie, Cell,
} from 'recharts';

export default function Overview({ range }: { range: string }) {
  const navigate = useNavigate();
  const { data, isLoading, error } = useOverview(range);

  if (isLoading) return <div className="text-gray-500 py-8">Loading overview...</div>;
  if (error) return <div className="text-red-500 py-8">Error: {(error as Error).message}</div>;
  if (!data) return null;

  const { kpis, swimlanes, trend, statusDistribution, freshness, trafficQuality } = data;
  const metaFreshness = freshness?.meta;
  const neodoveFreshness = freshness?.neodove;
  const formatFreshnessTime = (value?: string | null) => {
    if (!value) return 'Never';
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  };
  const getFreshnessTone = (status?: string | null) =>
    status === 'success'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : status === 'failed'
        ? 'text-red-700 bg-red-50 border-red-200'
        : 'text-amber-700 bg-amber-50 border-amber-200';
  const freshnessCards = [
    {
      key: 'meta',
      title: 'Meta Freshness',
      freshness: metaFreshness,
      latestLabel: 'Latest Meta data date',
      latestValue: metaFreshness?.latestDataDate || 'Unknown',
      countItems: metaFreshness?.lastRowCounts ? [
        { label: 'Campaigns', value: metaFreshness.lastRowCounts.campaigns },
        { label: 'Adsets', value: metaFreshness.lastRowCounts.adsets },
        { label: 'Campaign Insights', value: metaFreshness.lastRowCounts.campaignInsights },
        { label: 'Adset Insights', value: metaFreshness.lastRowCounts.adsetInsights },
        { label: 'Funnel Rows', value: metaFreshness.lastRowCounts.funnelRows },
      ] : [],
    },
    {
      key: 'neodove',
      title: 'NeoDove Freshness',
      freshness: neodoveFreshness,
      latestLabel: 'Latest NeoDove lead date',
      latestValue: neodoveFreshness?.latestLeadDate || 'Unknown',
      countItems: neodoveFreshness?.lastRowCounts ? [
        ...(typeof neodoveFreshness.lastRowCounts.filesProcessed === 'number'
          ? [{ label: 'Files', value: neodoveFreshness.lastRowCounts.filesProcessed }]
          : []),
        ...(typeof neodoveFreshness.lastRowCounts.leadsImported === 'number'
          ? [{ label: 'Leads Imported', value: neodoveFreshness.lastRowCounts.leadsImported }]
          : []),
        ...(typeof neodoveFreshness.lastRowCounts.webhookEvents === 'number'
          ? [{ label: 'Webhook Events', value: neodoveFreshness.lastRowCounts.webhookEvents }]
          : []),
        ...(typeof neodoveFreshness.lastRowCounts.leadsTouched === 'number'
          ? [{ label: 'Leads Touched', value: neodoveFreshness.lastRowCounts.leadsTouched }]
          : []),
        { label: 'Funnel Rows', value: neodoveFreshness.lastRowCounts.funnelRows },
      ] : [],
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        {freshnessCards.map((card) => (
          <div key={card.key} className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-gray-700">{card.title}</h2>
                <p className="mt-1 text-sm text-gray-600">
                  Last successful sync: <span className="font-medium text-gray-900">{formatFreshnessTime(card.freshness?.lastSucceededAt)}</span>
                </p>
                <p className="mt-1 text-sm text-gray-600">
                  {card.latestLabel}: <span className="font-medium text-gray-900">{card.latestValue}</span>
                </p>
              </div>
              <div className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${getFreshnessTone(card.freshness?.status)}`}>
                {card.freshness?.status || 'unknown'}
              </div>
            </div>
            <div className="mt-3 grid gap-2 text-sm text-gray-600 md:grid-cols-2">
              <p>
                Last attempted sync: <span className="font-medium text-gray-900">{formatFreshnessTime(card.freshness?.lastAttemptedAt)}</span>
              </p>
              <p>
                Last range: <span className="font-medium text-gray-900">{card.freshness?.lastRangeSince && card.freshness?.lastRangeUntil ? `${card.freshness.lastRangeSince} to ${card.freshness.lastRangeUntil}` : 'Unknown'}</span>
              </p>
            </div>
            {card.countItems.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm md:grid-cols-5">
                {card.countItems.map((item) => (
                  <div key={`${card.key}-${item.label}`} className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs uppercase tracking-wide text-gray-500">{item.label}</p>
                    <p className="font-semibold text-gray-900">{item.value}</p>
                  </div>
                ))}
              </div>
            )}
            {card.freshness?.lastErrorSummary && (
              <p className="mt-3 text-sm text-red-600">Last error: {card.freshness.lastErrorSummary}</p>
            )}
          </div>
        ))}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <KPICard label="Total Spend" value={formatINRFull(kpis.totalSpend)} delta={kpis.deltas.spend} subtitle="vs prev period" />
        <KPICard label="Total Leads" value={formatNum(kpis.totalLeads)} delta={kpis.deltas.leads} />
        <KPICard label="Cost/Lead" value={`₹${formatINR(kpis.costPerLead)}`} />
        <KPICard label="Qualified" value={formatNum(kpis.qualifiedLeads)} delta={kpis.deltas.qualified} subtitle="Hot + Converted" />
        <KPICard label="Cost/Qualified" value={`₹${formatINR(kpis.costPerQualifiedLead)}`} />
        <KPICard label="Revenue" value={formatINRFull(kpis.revenue)} delta={kpis.deltas.revenue} />
      </div>

      {/* Traffic Quality */}
      {trafficQuality?.byChannel?.length > 0 && (() => {
        const paid = trafficQuality.byChannel.find((c: any) => c.channel === 'paid');
        const organic = trafficQuality.byChannel.find((c: any) => c.channel === 'organic');
        const overall = trafficQuality.overall;
        const paidBounce = paid?.bounce_pct ?? 0;
        const bounceSeverity = paidBounce > 85 ? 'text-red-600' : paidBounce > 60 ? 'text-orange-500' : 'text-green-600';
        return (
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <h2 className="text-sm font-semibold text-gray-700 mb-3">Traffic Quality</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-gray-500">Paid Bounce Rate</p>
                <p className={`text-2xl font-bold ${bounceSeverity}`}>{paid?.bounce_pct ?? '—'}%</p>
                <p className="text-xs text-gray-400">{formatNum(paid?.sessions ?? 0)} sessions</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Paid Avg Duration</p>
                <p className={`text-2xl font-bold ${(paid?.avg_duration_sec ?? 0) < 15 ? 'text-red-600' : 'text-gray-900'}`}>
                  {paid?.avg_duration_sec ?? '—'}s
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Organic Bounce Rate</p>
                <p className="text-2xl font-bold text-gray-900">{organic?.bounce_pct ?? '—'}%</p>
                <p className="text-xs text-gray-400">{formatNum(organic?.sessions ?? 0)} sessions</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Organic Avg Duration</p>
                <p className="text-2xl font-bold text-gray-900">{organic?.avg_duration_sec ?? '—'}s</p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Trend Chart */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Cumulative Trend</h2>
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={trend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={formatDateLabel} />
            <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
            <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
            <Tooltip
              contentStyle={{ fontSize: 12 }}
              formatter={(value: number, name: string) => [
                name.toLowerCase().includes('spend') ? `₹${formatINR(value)}` : value,
                name,
              ]}
            />
            <Legend />
            <Area yAxisId="right" type="monotone" dataKey="cumulativeLeads" stroke="#3b82f6" fill="#dbeafe" name="Cumulative Leads" />
            <Area yAxisId="right" type="monotone" dataKey="cumulativeHot" stroke="#f59e0b" fill="#fef3c7" name="Cumulative Hot" />
            <Area yAxisId="right" type="monotone" dataKey="cumulativeConverted" stroke="#10b981" fill="#d1fae5" name="Cumulative Converted" />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Swimlane Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {swimlanes.map((sl: any) => {
          const config = SWIMLANE_CONFIG[sl.swimlane] || { name: sl.swimlane, stage: '', color: '#999' };
          const qualified = (sl.hot || 0) + (sl.converted || 0);
          const cpl = sl.leads > 0 ? sl.spend / sl.leads : 0;
          const convRate = sl.leads > 0 ? (qualified / sl.leads * 100) : 0;

          return (
            <div key={sl.swimlane} className="bg-white rounded-xl border border-gray-200 p-4" style={{ borderLeftColor: config.color, borderLeftWidth: 4 }}>
              <div className="flex items-center justify-between mb-3">
                <SwimlaneBadge swimlane={sl.swimlane} />
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-gray-500 text-xs">Spend</p>
                  <p className="font-semibold">{formatINRFull(sl.spend)}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Leads</p>
                  <p className="font-semibold">{sl.leads}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">CPL</p>
                  <p className="font-semibold">₹{formatINR(cpl)}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs">Conversion</p>
                  <p className="font-semibold">{convRate.toFixed(1)}%</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Lead Status Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">Lead Status Distribution</h2>
          <ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie
                data={statusDistribution}
                dataKey="count"
                nameKey="lead_status"
                cx="50%"
                cy="50%"
                outerRadius={90}
                label={({ lead_status, count }: any) => `${lead_status || 'Unknown'}: ${count}`}
                onClick={(entry: any) => {
                  if (entry?.lead_status) navigate(`/leads?range=${range}&status=${encodeURIComponent(entry.lead_status)}`);
                }}
                style={{ cursor: 'pointer' }}
              >
                {statusDistribution.map((_: any, i: number) => (
                  <Cell key={i} fill={['#3b82f6', '#f59e0b', '#ef4444', '#10b981', '#6b7280'][i % 5]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">Swimlane Spend Allocation</h2>
          <ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie
                data={swimlanes.filter((s: any) => s.spend > 0)}
                dataKey="spend"
                nameKey="swimlane"
                cx="50%"
                cy="50%"
                outerRadius={90}
                label={({ swimlane, spend }: any) => `${swimlane}: ₹${formatINR(spend)}`}
                onClick={(entry: any) => {
                  if (entry?.swimlane) navigate(`/leads?range=${range}&swimlane=${entry.swimlane}`);
                }}
                style={{ cursor: 'pointer' }}
              >
                {swimlanes.map((sl: any) => (
                  <Cell key={sl.swimlane} fill={SWIMLANE_CONFIG[sl.swimlane]?.color || '#999'} />
                ))}
              </Pie>
              <Tooltip formatter={(value: number) => [`₹${formatINR(value)}`, 'Spend']} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Daily Breakdown Table */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Daily Breakdown</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="text-left py-2 pr-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Date</th>
                <th className="text-right py-2 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Spend</th>
                <th className="text-right py-2 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Impressions</th>
                <th className="text-right py-2 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Clicks</th>
                <th className="text-right py-2 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Leads</th>
                <th className="text-right py-2 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Hot Leads</th>
                <th className="text-right py-2 px-4 text-xs font-medium text-gray-500 uppercase tracking-wide">Deals</th>
              </tr>
            </thead>
            <tbody>
              {[...trend].reverse().map((row: any) => (
                <tr key={row.date} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="py-2 pr-4 font-medium text-gray-700">{row.date}</td>
                  <td className="py-2 px-4 text-right text-gray-900">{formatINRFull(row.spend)}</td>
                  <td className="py-2 px-4 text-right text-gray-600">{formatNum(row.impressions)}</td>
                  <td className="py-2 px-4 text-right text-gray-600">{formatNum(row.clicks)}</td>
                  <td className="py-2 px-4 text-right text-gray-900 font-medium">{row.leads}</td>
                  <td className="py-2 px-4 text-right text-amber-700 font-medium">{row.hot}</td>
                  <td className="py-2 px-4 text-right text-emerald-700 font-medium">{row.converted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
