import { useSanity } from '../hooks/useApi';
import { formatINR, formatNum } from '../lib/format';

function StatusDot({ status }: { status: string | null }) {
  const cls =
    status === 'success'
      ? 'bg-emerald-500'
      : status === 'failed'
        ? 'bg-red-500'
        : status === 'running'
          ? 'bg-amber-400 animate-pulse'
          : 'bg-gray-300';
  return <span className={`inline-block w-2 h-2 rounded-full ${cls}`} />;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">
      {children}
    </h2>
  );
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`bg-white rounded-lg border border-gray-200 p-4 ${className}`}>
      {children}
    </div>
  );
}

function Pill({
  label,
  tone = 'gray',
}: {
  label: string;
  tone?: 'green' | 'red' | 'amber' | 'blue' | 'gray';
}) {
  const cls = {
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    gray: 'bg-gray-50 text-gray-600 border-gray-200',
  }[tone];
  return (
    <span className={`inline-block text-xs border rounded px-1.5 py-0.5 font-medium ${cls}`}>
      {label}
    </span>
  );
}

function fmtTs(ts: string | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(ts));
}

export default function Sanity({ range }: { range: string }) {
  const { data, isLoading, error } = useSanity(range);

  if (isLoading) return <div className="text-gray-500 py-8">Loading sanity view…</div>;
  if (error) return <div className="text-red-500 py-8">Error: {(error as Error).message}</div>;
  if (!data) return null;

  const {
    freshness,
    attribution,
    linkClickGap,
    ga4TopPages,
    ga4Sources,
    leadSources,
    funnelHealth,
    budgetPacing,
    recentSyncRuns,
    namingCompliance,
    tofuQuality,
    eventAnomalies,
    crmOutreachHealth,
    salesPersonEfficiency,
  } = data;

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Sanity View</h1>
          <p className="text-sm text-gray-500 mt-0.5">System health across all data pipelines</p>
        </div>
        <span className="text-xs text-gray-400">Generated {fmtTs(data.generatedAt)}</span>
      </div>

      {/* ── 1. Data Freshness ──────────────────────────────────────────────── */}
      <section>
        <SectionTitle>1. Data Freshness</SectionTitle>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {(freshness as any[]).map((f: any) => (
            <Card key={f.source}>
              <div className="flex items-center gap-2 mb-2">
                <StatusDot status={f.status} />
                <span className="text-sm font-medium text-gray-900 capitalize">{f.source}</span>
              </div>
              <div className="text-xs text-gray-500 space-y-1">
                <div>Last sync: <span className="text-gray-700">{fmtTs(f.lastSucceededAt)}</span></div>
                <div>
                  Status:{' '}
                  <Pill
                    label={f.status ?? 'never'}
                    tone={f.status === 'success' ? 'green' : f.status === 'failed' ? 'red' : f.status === 'running' ? 'amber' : 'gray'}
                  />
                </div>
                {f.lastErrorSummary && (
                  <div className="text-red-600 truncate" title={f.lastErrorSummary}>
                    {f.lastErrorSummary.slice(0, 60)}
                  </div>
                )}
                {f.lastRowCounts && (
                  <div className="text-gray-500">
                    {Object.entries(f.lastRowCounts)
                      .map(([k, v]) => `${v} ${k}`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* ── 2. Attribution Coverage ────────────────────────────────────────── */}
      <section>
        <SectionTitle>2. Attribution Coverage</SectionTitle>
        <Card>
          <div className="flex items-center gap-6 mb-4">
            <div>
              <div className="text-2xl font-bold text-gray-900">
                {attribution.exactCoveragePct}%
              </div>
              <div className="text-xs text-gray-500">Exact coverage</div>
            </div>
            <div className="text-sm text-gray-600">
              {formatNum(attribution.exactSessions)} exact / {formatNum(attribution.totalSessions)} total sessions
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left pb-1 text-gray-500 font-medium">Swimlane</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Sessions</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Exact</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Coverage %</th>
                </tr>
              </thead>
              <tbody>
                {(attribution.bySwimlane as any[]).map((r: any) => (
                  <tr key={r.swimlane} className="border-b border-gray-50">
                    <td className="py-1 font-medium">{r.swimlane}</td>
                    <td className="py-1 text-right">{formatNum(r.total)}</td>
                    <td className="py-1 text-right">{formatNum(r.exactCount)}</td>
                    <td className="py-1 text-right">
                      <span className={r.exactPct > 50 ? 'text-emerald-700' : r.exactPct > 0 ? 'text-amber-700' : 'text-gray-400'}>
                        {r.exactPct}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* ── 3. Link-Click Gap ─────────────────────────────────────────────── */}
      <section>
        <SectionTitle>3. Meta → GA4 Link-Click Gap</SectionTitle>
        <Card>
          <div className="flex items-center gap-8 mb-4">
            <div>
              <div className="text-2xl font-bold text-gray-900">{linkClickGap.gapPct ?? '—'}%</div>
              <div className="text-xs text-gray-500">Overall gap</div>
            </div>
            <div className="text-sm text-gray-600 space-y-0.5">
              <div>{formatNum(linkClickGap.totalLinkClicks)} Meta link clicks</div>
              <div>{formatNum(linkClickGap.totalGA4Sessions)} GA4 sessions</div>
              <div className="text-red-600">{formatNum(linkClickGap.gapCount)} untracked clicks</div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left pb-1 text-gray-500 font-medium">Campaign</th>
                  <th className="text-left pb-1 text-gray-500 font-medium">SW</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Meta Clicks</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">GA4 Sessions</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Gap %</th>
                </tr>
              </thead>
              <tbody>
                {(linkClickGap.topCampaigns as any[]).map((r: any) => (
                  <tr key={r.campaignId} className="border-b border-gray-50">
                    <td className="py-1 max-w-[180px] truncate" title={r.campaignName}>{r.campaignName}</td>
                    <td className="py-1 text-gray-400">{r.swimlane ?? '—'}</td>
                    <td className="py-1 text-right">{formatNum(r.linkClicks)}</td>
                    <td className="py-1 text-right">{r.ga4Sessions != null ? formatNum(r.ga4Sessions) : '—'}</td>
                    <td className="py-1 text-right">
                      {r.gapPct != null ? (
                        <span className={r.gapPct > 60 ? 'text-red-600' : r.gapPct > 30 ? 'text-amber-600' : 'text-emerald-600'}>
                          {r.gapPct}%
                        </span>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* ── 4. GA4 Top Pages ──────────────────────────────────────────────── */}
      <section>
        <SectionTitle>4. GA4 Top Pages (Visitor Journey)</SectionTitle>
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left pb-1 text-gray-500 font-medium">Page Path</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Sessions</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Pageviews</th>
                </tr>
              </thead>
              <tbody>
                {(ga4TopPages as any[]).map((r: any) => (
                  <tr key={r.pagePath} className="border-b border-gray-50">
                    <td className="py-1 font-mono max-w-[300px] truncate" title={r.pagePath}>{r.pagePath}</td>
                    <td className="py-1 text-right">{formatNum(r.sessions)}</td>
                    <td className="py-1 text-right">{formatNum(r.pageviews)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* ── 5. GA4 Sources ────────────────────────────────────────────────── */}
      <section>
        <SectionTitle>5. GA4 Session Sources</SectionTitle>
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left pb-1 text-gray-500 font-medium">Source</th>
                  <th className="text-left pb-1 text-gray-500 font-medium">Medium</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Sessions</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Share %</th>
                </tr>
              </thead>
              <tbody>
                {(ga4Sources as any[]).map((r: any, i: number) => (
                  <tr key={i} className="border-b border-gray-50">
                    <td className="py-1 font-medium">{r.source}</td>
                    <td className="py-1 text-gray-500">{r.medium}</td>
                    <td className="py-1 text-right">{formatNum(r.sessions)}</td>
                    <td className="py-1 text-right text-gray-600">{r.sessionShare}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* ── 6. NeoDove Lead Sources ───────────────────────────────────────── */}
      <section>
        <SectionTitle>6. NeoDove Lead Sources</SectionTitle>
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left pb-1 text-gray-500 font-medium">Source Type</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Leads</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Share %</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Hot</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Converted</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Conv %</th>
                </tr>
              </thead>
              <tbody>
                {(leadSources as any[]).map((r: any) => (
                  <tr key={r.sourceType} className="border-b border-gray-50">
                    <td className="py-1 font-mono text-xs max-w-[200px] truncate">{r.sourceType}</td>
                    <td className="py-1 text-right">{formatNum(r.count)}</td>
                    <td className="py-1 text-right text-gray-500">{r.share}%</td>
                    <td className="py-1 text-right">{r.hot}</td>
                    <td className="py-1 text-right">{r.converted}</td>
                    <td className="py-1 text-right">
                      <span className={r.convRate > 5 ? 'text-emerald-600' : 'text-gray-500'}>
                        {r.convRate}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* ── 7. Funnel Health ──────────────────────────────────────────────── */}
      <section>
        <SectionTitle>7. Funnel Health</SectionTitle>
        <Card>
          {(funnelHealth as any[]).length === 0 ? (
            <p className="text-sm text-gray-500">No funnel data for this range.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="text-left pb-1 text-gray-500 font-medium">Stage</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Count</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Drop-off from prev</th>
                  </tr>
                </thead>
                <tbody>
                  {(funnelHealth as any[]).map((r: any) => (
                    <tr key={r.stageId} className="border-b border-gray-50">
                      <td className="py-1 font-mono text-xs">{r.stageId}</td>
                      <td className="py-1 text-right">{formatNum(r.sessions)}</td>
                      <td className="py-1 text-right">
                        {r.dropoffFromPrevPct != null ? (
                          <span className={r.dropoffFromPrevPct > 60 ? 'text-red-600' : r.dropoffFromPrevPct > 30 ? 'text-amber-600' : 'text-gray-500'}>
                            {r.dropoffFromPrevPct}%
                          </span>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>

      {/* ── 8. Budget Pacing ──────────────────────────────────────────────── */}
      <section>
        <SectionTitle>8. Budget Pacing (Active Campaigns)</SectionTitle>
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left pb-1 text-gray-500 font-medium">Campaign</th>
                  <th className="text-left pb-1 text-gray-500 font-medium">SW</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Daily Budget</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Expected</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Actual</th>
                  <th className="text-right pb-1 text-gray-500 font-medium">Pacing</th>
                </tr>
              </thead>
              <tbody>
                {(budgetPacing as any[]).map((r: any) => {
                  const tone = r.pacingStatus === 'over' ? 'text-red-600' : r.pacingStatus === 'under' ? 'text-amber-600' : 'text-emerald-600';
                  return (
                    <tr key={r.campaignId} className="border-b border-gray-50">
                      <td className="py-1 max-w-[180px] truncate" title={r.campaignName}>{r.campaignName}</td>
                      <td className="py-1 text-gray-400">{r.swimlane ?? '—'}</td>
                      <td className="py-1 text-right">{r.dailyBudget != null ? `₹${formatINR(r.dailyBudget / 100)}` : '—'}</td>
                      <td className="py-1 text-right">{r.expectedSpend != null ? `₹${formatINR(r.expectedSpend / 100)}` : '—'}</td>
                      <td className="py-1 text-right">{`₹${formatINR(r.actualSpend / 100)}`}</td>
                      <td className={`py-1 text-right font-medium ${tone}`}>
                        {r.pacingPct != null ? `${r.pacingPct}%` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* ── 9. Recent Sync Runs ───────────────────────────────────────────── */}
      <section>
        <SectionTitle>9. Recent Sync Runs</SectionTitle>
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left pb-1 text-gray-500 font-medium">Source</th>
                  <th className="text-left pb-1 text-gray-500 font-medium">Trigger</th>
                  <th className="text-left pb-1 text-gray-500 font-medium">Status</th>
                  <th className="text-left pb-1 text-gray-500 font-medium">Started</th>
                  <th className="text-left pb-1 text-gray-500 font-medium">Error</th>
                </tr>
              </thead>
              <tbody>
                {(recentSyncRuns as any[]).map((r: any) => (
                  <tr key={r.id} className="border-b border-gray-50">
                    <td className="py-1 font-medium capitalize">{r.source}</td>
                    <td className="py-1 text-gray-500">{r.trigger}</td>
                    <td className="py-1">
                      <div className="flex items-center gap-1">
                        <StatusDot status={r.status} />
                        <span>{r.status}</span>
                      </div>
                    </td>
                    <td className="py-1 text-gray-500">{fmtTs(r.startedAt)}</td>
                    <td className="py-1 text-red-500 max-w-[200px] truncate" title={r.errorSummary ?? undefined}>
                      {r.errorSummary ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* ── 11. TOFU Quality Audit ────────────────────────────────────────── */}
      {tofuQuality && (
        <section>
          <SectionTitle>11. TOFU Quality Audit</SectionTitle>
          <Card>
            <p className="text-xs text-gray-400 mb-3">
              Quality session = bounce rate &lt;80% AND session duration ≥10 s. Thresholds flag poor engagement.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="text-left pb-1 text-gray-500 font-medium">Campaign</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Sessions</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Bounce %</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Avg Duration</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Quality</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Spend</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Cost/Quality</th>
                  </tr>
                </thead>
                <tbody>
                  {(tofuQuality as any[]).map((r: any) => (
                    <tr key={r.campaignId} className="border-b border-gray-50">
                      <td className="py-1 max-w-[180px] truncate" title={r.campaignName}>{r.campaignName}</td>
                      <td className="py-1 text-right">{formatNum(r.sessions)}</td>
                      <td className="py-1 text-right">
                        <span className={r.highBounce ? 'text-red-600 font-medium' : 'text-gray-600'}>
                          {r.bouncePct}%{r.highBounce ? ' ⚠' : ''}
                        </span>
                      </td>
                      <td className="py-1 text-right">
                        <span className={r.shortSession ? 'text-red-600 font-medium' : 'text-gray-600'}>
                          {r.durationSec}s{r.shortSession ? ' ⚠' : ''}
                        </span>
                      </td>
                      <td className="py-1 text-right text-gray-600">{formatNum(r.qualitySessions)}</td>
                      <td className="py-1 text-right">{r.spendRupees > 0 ? `₹${formatINR(r.spendRupees)}` : '—'}</td>
                      <td className="py-1 text-right">
                        {r.costPerQualitySession != null ? `₹${formatINR(r.costPerQualitySession)}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>
      )}

      {/* ── 12. Event Taxonomy Anomalies ──────────────────────────────────── */}
      {eventAnomalies && (
        <section>
          <SectionTitle>12. Event Taxonomy Anomalies</SectionTitle>
          <Card>
            <div className="flex items-start gap-8 mb-4">
              <div className="text-xs text-gray-500 flex-1">
                <div className="font-medium text-gray-700 mb-2">Funnel stage counts (ordered)</div>
                <div className="space-y-1">
                  {(eventAnomalies.stages as any[]).map((s: any) => (
                    <div key={s.id} className="flex justify-between gap-4">
                      <span className="font-mono text-gray-500">{s.id}</span>
                      <span className="text-gray-700">{formatNum(s.count)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex-1">
                <div className="font-medium text-xs text-gray-700 mb-2">Anomalies detected</div>
                {(eventAnomalies.anomalies as any[]).length === 0 ? (
                  <p className="text-xs text-emerald-600">No inversions found — funnel is monotonically decreasing.</p>
                ) : (
                  <div className="space-y-3">
                    {(eventAnomalies.anomalies as any[]).map((a: any, i: number) => (
                      <div key={i} className="bg-red-50 border border-red-100 rounded p-2 text-xs">
                        <div className="flex items-center gap-2 mb-1">
                          <Pill label={`${a.ratio}×`} tone="red" />
                          <span className="font-medium text-red-700">
                            {a.laterLabel} ({formatNum(a.laterCount)}) &gt; {a.earlierLabel} ({formatNum(a.earlierCount)})
                          </span>
                        </div>
                        {a.note && <div className="text-gray-500">{a.note}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>
        </section>
      )}

      {/* ── 13. CRM Outreach Health ───────────────────────────────────────── */}
      {crmOutreachHealth && (
        <section>
          <SectionTitle>13. CRM Outreach Health</SectionTitle>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Card>
              <div className="flex items-center gap-6 mb-3">
                <div>
                  <div className="text-2xl font-bold text-red-700">{crmOutreachHealth.neverCalledPct}%</div>
                  <div className="text-xs text-gray-500">Never called</div>
                </div>
                <div className="text-sm text-gray-600 space-y-0.5">
                  <div>{formatNum(crmOutreachHealth.totalLeads - crmOutreachHealth.calledLeads)} leads never called</div>
                  <div className="text-gray-500">{formatNum(crmOutreachHealth.calledLeads)} / {formatNum(crmOutreachHealth.totalLeads)} leads called</div>
                  {crmOutreachHealth.avgHoursToFirstCall != null && (
                    <div className="text-gray-500">
                      Avg time to first call: <strong className="text-gray-700">{crmOutreachHealth.avgHoursToFirstCall}h</strong>
                    </div>
                  )}
                </div>
              </div>
            </Card>
            <Card>
              <div className="text-xs font-medium text-gray-600 mb-2">Weekly call outreach</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="text-left pb-1 text-gray-500 font-medium">Week</th>
                      <th className="text-right pb-1 text-gray-500 font-medium">Leads</th>
                      <th className="text-right pb-1 text-gray-500 font-medium">Called</th>
                      <th className="text-right pb-1 text-gray-500 font-medium">Called %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(crmOutreachHealth.byWeek as any[]).map((r: any) => (
                      <tr key={r.week} className="border-b border-gray-50">
                        <td className="py-1 text-gray-500">{r.weekStart}</td>
                        <td className="py-1 text-right">{r.total}</td>
                        <td className="py-1 text-right">{r.called}</td>
                        <td className="py-1 text-right">
                          <span className={r.calledPct >= 70 ? 'text-emerald-600' : r.calledPct >= 40 ? 'text-amber-600' : 'text-red-600'}>
                            {r.calledPct}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </section>
      )}

      {/* ── 14. Sales Person Efficiency ───────────────────────────────────── */}
      {salesPersonEfficiency && (
        <section>
          <SectionTitle>14. Sales Person Efficiency</SectionTitle>
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="text-left pb-1 text-gray-500 font-medium">Assignee</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Leads</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Hot</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Hot %</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Conv</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Conv %</th>
                    <th className="text-right pb-1 text-gray-500 font-medium">Avg h → call</th>
                  </tr>
                </thead>
                <tbody>
                  {(salesPersonEfficiency as any[]).map((r: any) => (
                    <tr key={r.assignee} className="border-b border-gray-50">
                      <td className="py-1 font-medium">{r.assignee}</td>
                      <td className="py-1 text-right">{r.leads}</td>
                      <td className="py-1 text-right">{r.hot}</td>
                      <td className="py-1 text-right">
                        <span className={r.hotPct >= 10 ? 'text-emerald-600' : 'text-gray-500'}>
                          {r.hotPct}%
                        </span>
                      </td>
                      <td className="py-1 text-right">{r.converted}</td>
                      <td className="py-1 text-right">
                        <span className={r.convPct >= 3 ? 'text-emerald-600' : 'text-gray-500'}>
                          {r.convPct}%
                        </span>
                      </td>
                      <td className="py-1 text-right text-gray-500">
                        {r.avgHoursToFirstCall != null ? `${r.avgHoursToFirstCall}h` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>
      )}

      {/* ── 10. Naming & UTM Compliance ───────────────────────────────────── */}
      {namingCompliance && (
        <section>
          <SectionTitle>10. Naming &amp; UTM Compliance</SectionTitle>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Meta campaign naming */}
            <Card>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-medium text-gray-700">Campaign Naming (AHA_ prefix)</span>
                <Pill
                  label={`${namingCompliance.meta.compliancePct}%`}
                  tone={namingCompliance.meta.compliancePct === 100 ? 'green' : namingCompliance.meta.compliancePct === 0 ? 'red' : 'amber'}
                />
              </div>
              <div className="text-xs text-gray-500 space-y-1">
                <div>{namingCompliance.meta.ahaNamedCount} / {namingCompliance.meta.totalActiveCampaigns} active campaigns follow <code className="bg-gray-100 px-1 rounded">AHA_</code> naming convention</div>
                {(namingCompliance.meta.nonCompliantNames as string[]).length > 0 && (
                  <div className="mt-2 space-y-0.5">
                    <div className="text-amber-700 font-medium">Non-compliant active campaigns:</div>
                    {(namingCompliance.meta.nonCompliantNames as string[]).map((name: string) => (
                      <div key={name} className="font-mono text-xs text-gray-600 pl-2 border-l-2 border-amber-200">{name}</div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
            {/* UTM compliance */}
            <Card>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-medium text-gray-700">UTM Campaign Resolution</span>
                <Pill
                  label={`Meta paid: ${namingCompliance.utm.metaPaid?.compliancePct ?? 0}%`}
                  tone={(namingCompliance.utm.metaPaid?.compliancePct ?? 0) >= 80 ? 'green' : (namingCompliance.utm.metaPaid?.compliancePct ?? 0) > 0 ? 'amber' : 'red'}
                />
              </div>
              <div className="text-xs text-gray-500 space-y-1">
                <div className="font-medium text-gray-600">Meta paid sessions:</div>
                <div>{formatNum(namingCompliance.utm.metaPaid?.resolvedSessions ?? 0)} / {formatNum(namingCompliance.utm.metaPaid?.totalSessions ?? 0)} with resolved <code className="bg-gray-100 px-1 rounded">utm_campaign</code></div>
                <div className="text-gray-400 mt-1 pt-1 border-t border-gray-100">All sources: {namingCompliance.utm.compliancePct}% resolved ({formatNum(namingCompliance.utm.resolvedSessions)} / {formatNum(namingCompliance.utm.totalSessions)} sessions)</div>
                {namingCompliance.utm.note && (<div className="mt-2 text-red-600 leading-snug">{namingCompliance.utm.note}</div>)}
              </div>
            </Card>
          </div>
        </section>
      )}
    </div>
  );
}
