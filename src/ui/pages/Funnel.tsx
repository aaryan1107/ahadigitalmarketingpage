import { useFunnel } from '../hooks/useApi';
import { formatINR, formatNum, SWIMLANE_CONFIG } from '../lib/format';

export default function Funnel({ range }: { range: string }) {
  const { data, isLoading, error } = useFunnel(range);

  if (isLoading) return <div className="text-gray-500 py-8">Loading funnel...</div>;
  if (error) return <div className="text-red-500 py-8">Error: {(error as Error).message}</div>;
  if (!data) return null;

  const { stages, heatmap } = data;

  return (
    <div className="space-y-6">
      {/* Funnel Steps */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Full Funnel</h2>
        <div className="flex items-stretch gap-1 overflow-x-auto">
          {stages.map((stage: any, i: number) => {
            const maxVal = Math.max(...stages.map((s: any) => s.value || 0));
            const heightPct = maxVal > 0 ? Math.max(20, (stage.value / maxVal) * 100) : 20;
            const isMonetary = stage.unit === 'INR';

            return (
              <div key={stage.name} className="flex-1 min-w-[100px] text-center">
                <div className="relative mx-1">
                  <div
                    className="bg-blue-100 rounded-t-lg mx-auto transition-all"
                    style={{
                      height: `${heightPct * 1.5}px`,
                      background: `linear-gradient(180deg, rgba(59,130,246,${0.2 + (i / stages.length) * 0.6}) 0%, rgba(59,130,246,0.1) 100%)`,
                    }}
                  />
                  <div className="py-2">
                    <p className="text-lg font-bold text-gray-900">
                      {isMonetary ? `₹${formatINR(stage.value)}` : formatNum(stage.value)}
                    </p>
                    <p className="text-xs font-medium text-gray-600">{stage.name}</p>
                    {stage.dropOff !== undefined && stage.dropOff > 0 && (
                      <p className="text-xs text-red-500 mt-0.5">-{stage.dropOff.toFixed(1)}%</p>
                    )}
                    {stage.costPer > 0 && !isMonetary && (
                      <p className="text-xs text-gray-400">₹{formatINR(stage.costPer)}/unit</p>
                    )}
                  </div>
                </div>
                {i < stages.length - 1 && (
                  <div className="text-gray-300 text-lg absolute right-0 top-1/2">→</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Conversion Heatmap */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Conversion Rates by Swimlane</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-left py-2 pr-4 text-gray-500 font-medium">Swimlane</th>
                <th className="text-right py-2 px-3 text-gray-500 font-medium">Click Rate</th>
                <th className="text-right py-2 px-3 text-gray-500 font-medium">Lead Rate</th>
                <th className="text-right py-2 px-3 text-gray-500 font-medium">Contact Rate</th>
                <th className="text-right py-2 px-3 text-gray-500 font-medium">Hot Rate</th>
                <th className="text-right py-2 px-3 text-gray-500 font-medium">Conversion</th>
                <th className="text-right py-2 px-3 text-gray-500 font-medium">Overall</th>
              </tr>
            </thead>
            <tbody>
              {heatmap.map((row: any) => {
                const config = SWIMLANE_CONFIG[row.swimlane];
                return (
                  <tr key={row.swimlane} className="border-b border-gray-100">
                    <td className="py-2 pr-4">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: config?.color }} />
                        <span className="font-medium">{row.swimlane} - {config?.name}</span>
                      </span>
                    </td>
                    <HeatCell value={row.clickRate} />
                    <HeatCell value={row.leadRate} />
                    <HeatCell value={row.contactRate} />
                    <HeatCell value={row.hotRate} />
                    <HeatCell value={row.conversionRate} />
                    <HeatCell value={row.overallRate} />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Swimlane Breakdown Table */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Swimlane Totals</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-left py-2 text-gray-500 font-medium">Swimlane</th>
                <th className="text-right py-2 text-gray-500 font-medium">Spend</th>
                <th className="text-right py-2 text-gray-500 font-medium">Impressions</th>
                <th className="text-right py-2 text-gray-500 font-medium">Clicks</th>
                <th className="text-right py-2 text-gray-500 font-medium">Leads</th>
                <th className="text-right py-2 text-gray-500 font-medium">Contacted</th>
                <th className="text-right py-2 text-gray-500 font-medium">Hot</th>
                <th className="text-right py-2 text-gray-500 font-medium">Converted</th>
                <th className="text-right py-2 text-gray-500 font-medium">Lost</th>
              </tr>
            </thead>
            <tbody>
              {data.bySwimline.map((row: any) => (
                <tr key={row.swimlane} className={`border-b border-gray-100 ${row.swimlane === 'ALL' ? 'font-bold bg-gray-50' : ''}`}>
                  <td className="py-2">{row.swimlane === 'ALL' ? 'TOTAL' : `${row.swimlane} - ${SWIMLANE_CONFIG[row.swimlane]?.name || ''}`}</td>
                  <td className="py-2 text-right">₹{formatINR(row.spend)}</td>
                  <td className="py-2 text-right">{formatNum(row.impressions)}</td>
                  <td className="py-2 text-right">{formatNum(row.clicks)}</td>
                  <td className="py-2 text-right">{formatNum(row.leads_created)}</td>
                  <td className="py-2 text-right">{formatNum(row.leads_contacted)}</td>
                  <td className="py-2 text-right">{formatNum(row.leads_hot)}</td>
                  <td className="py-2 text-right">{formatNum(row.leads_converted)}</td>
                  <td className="py-2 text-right">{formatNum(row.leads_lost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function HeatCell({ value }: { value: number }) {
  const intensity = Math.min(value / 50, 1);
  const bg = value > 0
    ? `rgba(16, 185, 129, ${0.1 + intensity * 0.4})`
    : 'transparent';

  return (
    <td className="py-2 px-3 text-right" style={{ backgroundColor: bg }}>
      {value > 0 ? `${value.toFixed(1)}%` : '-'}
    </td>
  );
}
