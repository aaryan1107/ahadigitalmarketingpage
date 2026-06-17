import { useCampaigns } from '../hooks/useApi';
import SwimlaneBadge from '../components/SwimlaneBadge';
import { formatINR, formatNum } from '../lib/format';

export default function Campaigns({ range }: { range: string }) {
  const { data, isLoading, error } = useCampaigns(range);

  if (isLoading) return <div className="text-gray-500 py-8">Loading campaigns...</div>;
  if (error) return <div className="text-red-500 py-8">Error: {(error as Error).message}</div>;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b text-gray-500 text-xs">
                <th className="text-left py-2.5 px-3">Campaign</th>
                <th className="text-left py-2.5 px-3">Lane</th>
                <th className="text-left py-2.5 px-3">Status</th>
                <th className="text-left py-2.5 px-3">Objective</th>
                <th className="text-right py-2.5 px-3">Budget/d</th>
                <th className="text-right py-2.5 px-3">Spend</th>
                <th className="text-right py-2.5 px-3">Impr.</th>
                <th className="text-right py-2.5 px-3">Reach</th>
                <th className="text-right py-2.5 px-3">Clicks</th>
                <th className="text-right py-2.5 px-3">CTR %</th>
                <th className="text-right py-2.5 px-3">CPC</th>
                <th className="text-right py-2.5 px-3">CPM</th>
                <th className="text-right py-2.5 px-3">Leads</th>
                <th className="text-right py-2.5 px-3">WA Conv.</th>
                <th className="text-right py-2.5 px-3">CPR</th>
              </tr>
            </thead>
            <tbody>
              {(data.campaigns || []).map((c: any) => {
                const totalResults = (c.leads || 0) + (c.messaging_conversations || 0);
                return (
                  <tr key={c.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-2 px-3 font-medium max-w-[200px]">
                      <p className="truncate" title={c.name}>{c.name}</p>
                    </td>
                    <td className="py-2 px-3">{c.swimlane && <SwimlaneBadge swimlane={c.swimlane} />}</td>
                    <td className="py-2 px-3">
                      <span className={`px-1.5 py-0.5 rounded text-xs ${
                        c.effective_status === 'ACTIVE' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
                      }`}>{c.effective_status}</span>
                    </td>
                    <td className="py-2 px-3 text-xs text-gray-600">{(c.objective || '').replace('OUTCOME_', '')}</td>
                    <td className="py-2 px-3 text-right text-gray-600">
                      {c.daily_budget ? `₹${(c.daily_budget / 100).toFixed(0)}` : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-medium">₹{formatINR(c.spend)}</td>
                    <td className="py-2 px-3 text-right">{formatNum(c.impressions)}</td>
                    <td className="py-2 px-3 text-right">{formatNum(c.reach)}</td>
                    <td className="py-2 px-3 text-right">{formatNum(c.clicks)}</td>
                    <td className="py-2 px-3 text-right">{c.ctr > 0 ? c.ctr.toFixed(2) : '-'}</td>
                    <td className="py-2 px-3 text-right">{c.cpc > 0 ? `₹${c.cpc.toFixed(1)}` : '-'}</td>
                    <td className="py-2 px-3 text-right">{c.cpm > 0 ? `₹${c.cpm.toFixed(0)}` : '-'}</td>
                    <td className="py-2 px-3 text-right">{c.leads || '-'}</td>
                    <td className="py-2 px-3 text-right">{c.messaging_conversations || '-'}</td>
                    <td className="py-2 px-3 text-right font-medium">
                      {c.cpr > 0 ? `₹${formatINR(c.cpr)}` : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
