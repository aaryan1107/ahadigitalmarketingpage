import { useBudget, useBudgetHistory } from '../hooks/useApi';
import { formatDateLabel, formatINR, formatINRFull, SWIMLANE_CONFIG } from '../lib/format';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid } from 'recharts';

function formatBudgetINR(cents: number | null): string {
  if (cents == null) return '-';
  return `₹${formatINR(cents / 100)}`;
}

function budgetDeltaLabel(curr: number | null, prev: number | null): { text: string; up: boolean } | null {
  if (prev == null || curr == null) return null;
  if (curr === prev) return null;
  const diff = (curr - prev) / 100;
  const pct = prev > 0 ? ((curr - prev) / prev * 100).toFixed(0) : '∞';
  return { text: `${diff > 0 ? '+' : ''}₹${formatINR(Math.abs(diff))} (${diff > 0 ? '+' : ''}${pct}%)`, up: diff > 0 };
}

export default function Budget({ range }: { range: string }) {
  const { data, isLoading, error } = useBudget(range);
  const { data: historyData } = useBudgetHistory();

  if (isLoading) return <div className="text-gray-500 py-8">Loading budget...</div>;
  if (error) return <div className="text-red-500 py-8">Error: {(error as Error).message}</div>;
  if (!data) return null;

  const { totalSpend, allocation, pacing, budgets, recommendations } = data;

  return (
    <div className="space-y-6">
      {/* Total spend */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <p className="text-xs text-gray-500 uppercase tracking-wide">Total Spend (Period)</p>
        <p className="text-3xl font-bold mt-1">{formatINRFull(totalSpend)}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Allocation pie */}
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">Spend by Swimlane</h3>
          <ResponsiveContainer width="100%" height={280}>
            <PieChart>
              <Pie
                data={allocation.filter((a: any) => a.spend > 0)}
                dataKey="spend"
                nameKey="swimlane"
                cx="50%"
                cy="50%"
                outerRadius={100}
                label={({ swimlane, pct }: any) => `${swimlane}: ${pct.toFixed(0)}%`}
              >
                {allocation.map((a: any) => (
                  <Cell key={a.swimlane} fill={SWIMLANE_CONFIG[a.swimlane]?.color || '#999'} />
                ))}
              </Pie>
              <Tooltip formatter={(v: number) => [`₹${formatINR(v)}`, 'Spend']} />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Spend pacing */}
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">Spend Pacing</h3>
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={pacing}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={formatDateLabel} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v: number) => [`₹${formatINR(v)}`, '']} />
              <Area type="monotone" dataKey="cumulative" stroke="#3b82f6" fill="#dbeafe" name="Cumulative Spend" />
              <Area type="monotone" dataKey="spend" stroke="#f59e0b" fill="#fef3c7" name="Daily Spend" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Efficiency table */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">Swimlane Efficiency</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-gray-500 text-xs">
                <th className="text-left py-2">Swimlane</th>
                <th className="text-right py-2">Spend</th>
                <th className="text-right py-2">% of Total</th>
                <th className="text-right py-2">Leads</th>
                <th className="text-right py-2">CPL</th>
                <th className="text-right py-2">Qualified</th>
                <th className="text-right py-2">CPQL</th>
                <th className="text-right py-2">Converted</th>
                <th className="text-right py-2">CPS</th>
                <th className="text-right py-2">Revenue</th>
                <th className="text-right py-2">ROAS</th>
              </tr>
            </thead>
            <tbody>
              {allocation.map((a: any) => (
                <tr key={a.swimlane} className="border-b border-gray-100">
                  <td className="py-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: SWIMLANE_CONFIG[a.swimlane]?.color }} />
                      {a.swimlane} - {SWIMLANE_CONFIG[a.swimlane]?.name}
                    </span>
                  </td>
                  <td className="py-2 text-right font-medium">₹{formatINR(a.spend)}</td>
                  <td className="py-2 text-right">{a.pct.toFixed(1)}%</td>
                  <td className="py-2 text-right">{a.leads}</td>
                  <td className="py-2 text-right">₹{a.cpl > 0 ? formatINR(a.cpl) : '-'}</td>
                  <td className="py-2 text-right">{a.qualified}</td>
                  <td className="py-2 text-right">₹{a.cpql > 0 ? formatINR(a.cpql) : '-'}</td>
                  <td className="py-2 text-right">{a.converted}</td>
                  <td className="py-2 text-right">₹{a.cps > 0 ? formatINR(a.cps) : '-'}</td>
                  <td className="py-2 text-right">₹{formatINR(a.revenue)}</td>
                  <td className="py-2 text-right">{a.roas > 0 ? `${a.roas.toFixed(2)}x` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Configured budgets */}
      {budgets.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">Active Daily Budgets (Configured)</h3>
          <div className="flex gap-4">
            {budgets.map((b: any) => (
              <div key={b.swimlane} className="border rounded-lg px-4 py-2" style={{ borderLeftColor: SWIMLANE_CONFIG[b.swimlane]?.color, borderLeftWidth: 3 }}>
                <p className="text-xs text-gray-500">{b.swimlane} - {SWIMLANE_CONFIG[b.swimlane]?.name}</p>
                <p className="font-bold">₹{formatINR(b.daily_budget_inr)}/day</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Budget Change History */}
      {historyData?.history?.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">Budget Change History</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wide">
                  <th className="text-left py-2 pr-4">Campaign</th>
                  <th className="text-left py-2 px-4">Lane</th>
                  <th className="text-left py-2 px-4">Status</th>
                  <th className="text-right py-2 px-4">Daily Budget</th>
                  <th className="text-left py-2 px-4">Change</th>
                  <th className="text-right py-2 px-4">When</th>
                </tr>
              </thead>
              <tbody>
                {historyData.history.map((row: any, i: number) => {
                  const delta = budgetDeltaLabel(row.daily_budget, row.prev_daily_budget);
                  const isNew = row.prev_daily_budget == null;
                  return (
                    <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="py-2 pr-4 font-medium text-gray-800 max-w-[200px] truncate">{row.campaign_name}</td>
                      <td className="py-2 px-4">
                        {row.swimlane && (
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: SWIMLANE_CONFIG[row.swimlane]?.color }} />
                            {row.swimlane}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-4">
                        <span className={`text-xs font-medium ${row.effective_status === 'ACTIVE' ? 'text-emerald-700' : 'text-gray-400'}`}>
                          {row.effective_status}
                        </span>
                      </td>
                      <td className="py-2 px-4 text-right font-medium">{formatBudgetINR(row.daily_budget)}</td>
                      <td className="py-2 px-4">
                        {isNew ? (
                          <span className="text-xs text-gray-500">First snapshot</span>
                        ) : delta ? (
                          <span className={`text-xs font-medium ${delta.up ? 'text-emerald-700' : 'text-red-600'}`}>{delta.text}</span>
                        ) : null}
                      </td>
                      <td className="py-2 px-4 text-right text-xs text-gray-500">
                        {new Date(row.snapshotted_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recommendations */}
      {recommendations.length > 0 && (
        <div className="bg-amber-50 rounded-xl border border-amber-200 p-4">
          <h3 className="text-sm font-semibold text-amber-800 mb-2">Recommendations</h3>
          <ul className="space-y-1">
            {recommendations.map((r: string, i: number) => (
              <li key={i} className="text-sm text-amber-700 flex items-start gap-2">
                <span className="text-amber-500 mt-0.5">!</span>
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
