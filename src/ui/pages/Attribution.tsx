import { useAttributionSwimlanes, useAttributionLeadSources, useAttributionCampaigns } from '../hooks/useApi';
import SwimlaneBadge from '../components/SwimlaneBadge';
import { formatINR, formatNum, SWIMLANE_CONFIG } from '../lib/format';

function pct(n: number | null | undefined, d: number | null | undefined): string {
  if (!n || !d || d === 0) return '-';
  return `${((n / d) * 100).toFixed(1)}%`;
}

function inr(n: number | null | undefined): string {
  if (n == null || n === 0) return '-';
  return `₹${formatINR(n)}`;
}

export default function Attribution({ range }: { range: string }) {
  const swimData = useAttributionSwimlanes(range);
  const srcData = useAttributionLeadSources(range);
  const campData = useAttributionCampaigns(range);

  const loading = swimData.isLoading || srcData.isLoading || campData.isLoading;
  const err = swimData.error || srcData.error || campData.error;
  if (loading) return <div className="text-gray-500 py-8">Loading attribution data...</div>;
  if (err) return <div className="text-red-500 py-8">Error: {(err as Error).message}</div>;

  const swimlanes: any[] = swimData.data?.swimlanes ?? [];
  const sources: any[] = srcData.data?.sources ?? [];
  const campaigns: any[] = campData.data?.campaigns ?? [];
  const confidence = swimData.data?.attribution ?? {};

  return (
    <div className="space-y-6">

      {/* Confidence banner — colour and label shift as attribution quality improves */}
      <div className={`rounded-xl px-4 py-3 text-sm ${
        confidence.confidence === 'exact'
          ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
          : confidence.confidence === 'utm_session'
          ? 'bg-blue-50 border border-blue-200 text-blue-800'
          : 'bg-amber-50 border border-amber-200 text-amber-800'
      }`}>
        <span className="font-semibold">
          {confidence.confidence === 'exact'
            ? 'Attribution method: Exact (phone match).'
            : confidence.confidence === 'utm_session'
            ? 'Attribution method: UTM session.'
            : 'Attribution method: Swimlane-level.'}
        </span>{' '}
        {confidence.note}
      </div>

      {/* Swimlane-level end-to-end attribution */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-3">End-to-End Attribution by Swimlane</h2>
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b text-gray-500 text-xs">
                  <th className="text-left py-2.5 px-3">Swimlane</th>
                  {/* Meta */}
                  <th className="text-right py-2.5 px-3 border-l border-blue-100 text-blue-600">Spend</th>
                  <th className="text-right py-2.5 px-3 text-blue-600">Impressions</th>
                  <th className="text-right py-2.5 px-3 text-blue-600">Clicks</th>
                  <th className="text-right py-2.5 px-3 text-blue-600">CPC</th>
                  {/* NeoDove */}
                  <th className="text-right py-2.5 px-3 border-l border-emerald-100 text-emerald-600">Leads</th>
                  <th className="text-right py-2.5 px-3 text-emerald-600">Hot</th>
                  <th className="text-right py-2.5 px-3 text-emerald-600">Converted</th>
                  <th className="text-right py-2.5 px-3 text-emerald-600">Revenue</th>
                  {/* Derived */}
                  <th className="text-right py-2.5 px-3 border-l border-purple-100 text-purple-600">CPL</th>
                  <th className="text-right py-2.5 px-3 text-purple-600">CAC</th>
                  <th className="text-right py-2.5 px-3 text-purple-600">ROAS</th>
                  <th className="text-right py-2.5 px-3 text-purple-600">Hot%</th>
                  <th className="text-right py-2.5 px-3 text-purple-600">Conv%</th>
                </tr>
                <tr className="bg-gray-50 border-b text-gray-400 text-[10px]">
                  <th />
                  <th className="text-center border-l border-blue-100 text-blue-400" colSpan={4}>Meta Ads</th>
                  <th className="text-center border-l border-emerald-100 text-emerald-400" colSpan={4}>NeoDove</th>
                  <th className="text-center border-l border-purple-100 text-purple-400" colSpan={5}>Derived</th>
                </tr>
              </thead>
              <tbody>
                {swimlanes.map((sw: any) => {
                  const cfg = SWIMLANE_CONFIG[sw.swimlane] ?? {};
                  return (
                    <tr key={sw.swimlane} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                            style={{ backgroundColor: sw.color }}
                          />
                          <span className="font-semibold">{sw.swimlane}</span>
                          <span className="text-gray-500 text-xs">{sw.label}</span>
                        </div>
                      </td>
                      {/* Meta */}
                      <td className="py-2.5 px-3 text-right font-medium border-l border-blue-50">
                        {inr(sw.meta.spend)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-gray-700">
                        {formatNum(sw.meta.impressions)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-gray-700">
                        {formatNum(sw.meta.clicks)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-gray-700">
                        {sw.meta.cpc != null ? `₹${sw.meta.cpc.toFixed(1)}` : '-'}
                      </td>
                      {/* NeoDove */}
                      <td className="py-2.5 px-3 text-right font-medium border-l border-emerald-50">
                        {sw.neodove.leads || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right">{sw.neodove.hot || '-'}</td>
                      <td className="py-2.5 px-3 text-right">{sw.neodove.converted || '-'}</td>
                      <td className="py-2.5 px-3 text-right">{inr(sw.neodove.revenue)}</td>
                      {/* Derived */}
                      <td className="py-2.5 px-3 text-right border-l border-purple-50">
                        {sw.derived.cpl != null ? `₹${formatINR(sw.derived.cpl)}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {sw.derived.cac != null ? `₹${formatINR(sw.derived.cac)}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {sw.derived.roas != null ? `${sw.derived.roas.toFixed(1)}x` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {pct(sw.neodove.hot, sw.neodove.leads)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {pct(sw.neodove.converted, sw.neodove.leads)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Lead source breakdown */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-3">
          Lead Source Breakdown{' '}
          <span className="text-gray-400 font-normal">({srcData.data?.total ?? 0} total leads)</span>
        </h2>
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b text-gray-500 text-xs">
                  <th className="text-left py-2.5 px-3">Source</th>
                  <th className="text-right py-2.5 px-3">Leads</th>
                  <th className="text-right py-2.5 px-3">Share</th>
                  <th className="text-right py-2.5 px-3">Hot</th>
                  <th className="text-right py-2.5 px-3">Hot%</th>
                  <th className="text-right py-2.5 px-3">Converted</th>
                  <th className="text-right py-2.5 px-3">Conv%</th>
                  <th className="text-right py-2.5 px-3">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((s: any) => (
                  <tr key={s.key} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-2 px-3 font-medium">{s.label}</td>
                    <td className="py-2 px-3 text-right">{s.count}</td>
                    <td className="py-2 px-3 text-right text-gray-500">
                      {srcData.data?.total
                        ? `${((s.count / srcData.data.total) * 100).toFixed(1)}%`
                        : '-'}
                    </td>
                    <td className="py-2 px-3 text-right">{s.hot || '-'}</td>
                    <td className="py-2 px-3 text-right">{pct(s.hot, s.count)}</td>
                    <td className="py-2 px-3 text-right">{s.converted || '-'}</td>
                    <td className="py-2 px-3 text-right">{pct(s.converted, s.count)}</td>
                    <td className="py-2 px-3 text-right">{inr(s.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Campaign attribution */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-1">Campaign Attribution</h2>
        <p className="text-xs text-gray-400 mb-3">
          NeoDove leads allocated proportionally by campaign spend share within swimlane.
          Confidence: <span className="font-medium">proportional_spend</span>.
        </p>
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b text-gray-500 text-xs">
                  <th className="text-left py-2.5 px-3">Campaign</th>
                  <th className="text-left py-2.5 px-3">Lane</th>
                  <th className="text-right py-2.5 px-3">Spend %</th>
                  {/* Meta */}
                  <th className="text-right py-2.5 px-3 border-l border-blue-100 text-blue-600">Spend</th>
                  <th className="text-right py-2.5 px-3 text-blue-600">Clicks</th>
                  <th className="text-right py-2.5 px-3 text-blue-600">CPC</th>
                  {/* NeoDove attributed */}
                  <th className="text-right py-2.5 px-3 border-l border-emerald-100 text-emerald-600">~Leads</th>
                  <th className="text-right py-2.5 px-3 text-emerald-600">~Hot</th>
                  <th className="text-right py-2.5 px-3 text-emerald-600">~Conv.</th>
                  <th className="text-right py-2.5 px-3 text-emerald-600">~Rev.</th>
                  {/* Derived */}
                  <th className="text-right py-2.5 px-3 border-l border-purple-100 text-purple-600">CPL</th>
                  <th className="text-right py-2.5 px-3 text-purple-600">CAC</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c: any) => (
                  <tr key={c.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-2 px-3 font-medium max-w-[200px]">
                      <p className="truncate" title={c.name}>{c.name}</p>
                    </td>
                    <td className="py-2 px-3">
                      {c.swimlane && <SwimlaneBadge swimlane={c.swimlane} />}
                    </td>
                    <td className="py-2 px-3 text-right text-gray-500 text-xs">
                      {c.attribution.spendShare != null ? `${c.attribution.spendShare}%` : '-'}
                    </td>
                    {/* Meta */}
                    <td className="py-2 px-3 text-right font-medium border-l border-blue-50">
                      {inr(c.meta.spend)}
                    </td>
                    <td className="py-2 px-3 text-right">{formatNum(c.meta.clicks)}</td>
                    <td className="py-2 px-3 text-right">
                      {c.meta.cpc != null ? `₹${c.meta.cpc.toFixed(1)}` : '-'}
                    </td>
                    {/* NeoDove attributed */}
                    <td className="py-2 px-3 text-right border-l border-emerald-50 text-gray-600">
                      {c.neodove.attributedLeads ?? '-'}
                    </td>
                    <td className="py-2 px-3 text-right text-gray-600">
                      {c.neodove.attributedHot ?? '-'}
                    </td>
                    <td className="py-2 px-3 text-right text-gray-600">
                      {c.neodove.attributedConverted ?? '-'}
                    </td>
                    <td className="py-2 px-3 text-right text-gray-600">
                      {inr(c.neodove.attributedRevenue)}
                    </td>
                    {/* Derived */}
                    <td className="py-2 px-3 text-right border-l border-purple-50">
                      {c.derived.cpl != null ? `₹${formatINR(c.derived.cpl)}` : '-'}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {c.derived.cac != null ? `₹${formatINR(c.derived.cac)}` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Exact stitching coverage */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-1">Exact Attribution Coverage</h2>
        <p className="text-xs text-gray-400 mb-3">
          Sessions matched to a NeoDove lead by phone number.
          Requires tracking snippet live on website + <code className="bg-gray-100 px-1 rounded">contactNumber</code> in track events.
        </p>
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          {swimlanes.every((sw: any) => !sw.exactCoverage || sw.exactCoverage.totalSessions === 0) ? (
            <div className="px-4 py-4 text-sm text-gray-500">
              No UTM-attributed web sessions yet — tracking snippet is live on aha.store.
              This table populates once a visitor arrives via a UTM-tagged Meta ad link and
              submits their phone number (fires{' '}
              <code className="bg-gray-100 px-1 rounded">web.callback_form_completion</code> or any
              widget event with a{' '}
              <code className="bg-gray-100 px-1 rounded">contactNumber</code>).
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b text-gray-500 text-xs">
                    <th className="text-left py-2.5 px-3">Swimlane</th>
                    <th className="text-right py-2.5 px-3">Sessions</th>
                    <th className="text-right py-2.5 px-3">Exact Matches</th>
                    <th className="text-right py-2.5 px-3">Coverage %</th>
                  </tr>
                </thead>
                <tbody>
                  {swimlanes.map((sw: any) => {
                    const cov = sw.exactCoverage ?? { totalSessions: 0, exactSessions: 0, exactCoveragePct: 0 };
                    return (
                      <tr key={sw.swimlane} className="border-b border-gray-100 hover:bg-gray-50">
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: sw.color }} />
                            <span className="font-semibold">{sw.swimlane}</span>
                            <span className="text-gray-500 text-xs">{sw.label}</span>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right">{formatNum(cov.totalSessions)}</td>
                        <td className="py-2 px-3 text-right">{formatNum(cov.exactSessions)}</td>
                        <td className="py-2 px-3 text-right">
                          <span className={cov.exactCoveragePct >= 50 ? 'text-emerald-700 font-medium' : cov.exactCoveragePct > 0 ? 'text-amber-700' : 'text-gray-400'}>
                            {cov.exactCoveragePct}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
