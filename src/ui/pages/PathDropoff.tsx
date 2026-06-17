import { useState } from 'react';
import { usePathDropoff, usePathPages, usePathSteps, useGA4Sources, useGA4Pages } from '../hooks/useApi';
import { formatNum, SWIMLANE_CONFIG } from '../lib/format';
import { Sankey, Tooltip, ResponsiveContainer, Layer, Rectangle } from 'recharts';

const SOURCE_COLORS: Record<string, string> = {
  meta: '#1877F2',
  web: '#059669',
  whatsapp: '#25D366',
  neodove: '#7C3AED',
};

const SOURCE_LABELS: Record<string, string> = {
  meta: 'Meta',
  web: 'Website',
  whatsapp: 'WhatsApp',
  neodove: 'NeoDove',
};

const SWIMLANES = ['ALL', 'A', 'B', 'C', 'D'];

/* ─── Section definitions: stages grouped by logical path ─── */
interface SectionDef {
  key: string;
  title: string;
  description: string;
  stageIds: string[];
}

const SECTIONS: SectionDef[] = [
  {
    key: 'upper',
    title: 'Upper Funnel (Meta → Website)',
    description: 'Shared acquisition stages from ad impression through to website session',
    stageIds: [
      'meta.impression', 'meta.reach', 'meta.click', 'meta.link_click',
      'meta.landing_page_view', 'web.session',
    ],
  },
  {
    key: 'purchase',
    title: 'Purchase Widget Path',
    description: 'Check compatibility → device selection → plan → purchase completion',
    stageIds: [
      'web.check_compatibility_click', 'web.device_selection_clicked',
      'web.plan_section_clicked', 'web.dial_selection_clicked',
      'web.installation_type_clicked', 'web.billing_details_clicked',
      'web.purchase_wizard_completion_razorpay', 'web.purchase_wizard_completion_bank',
    ],
  },
  {
    key: 'callback',
    title: 'Callback Path',
    description: 'Connect with Aha Dost → callback form → lead',
    stageIds: [
      'web.connect_with_aha_dost_click', 'web.callback_form_completion',
    ],
  },
  {
    key: 'engagement',
    title: 'Engagement Qualifiers',
    description: 'TOFU interest signals — no user contact info captured',
    stageIds: [
      'web.insight_button_click', 'web.widget_complete',
    ],
  },
  {
    key: 'whatsapp',
    title: 'WhatsApp / Messaging Path',
    description: 'Meta messaging ads → WhatsApp conversation → lead',
    stageIds: [
      'meta.messaging_start', 'wa.conv_started', 'wa.intent_expressed',
      'meta.lead_form_open', 'meta.lead_form_submit',
    ],
  },
  {
    key: 'crm',
    title: 'CRM Funnel (NeoDove)',
    description: 'Lead lifecycle from creation through conversion — all paths merge here',
    stageIds: [
      'nd.lead_created', 'nd.lead_assigned', 'nd.first_call_attempted',
      'nd.lead_in_progress', 'nd.lead_hot', 'nd.lead_converted', 'nd.lead_lost',
    ],
  },
];

/* ─── Sankey builder ─── */
interface SankeyData {
  nodes: Array<{ name: string }>;
  links: Array<{ source: number; target: number; value: number }>;
}

function buildSankeyData(stages: any[]): SankeyData {
  const stageMap: Record<string, any> = {};
  for (const s of stages) stageMap[s.stageId] = s;

  const get = (id: string) => stageMap[id]?.count ?? 0;

  // Curated nodes for readability
  const nodeNames = [
    'Ad Impressions',      // 0
    'Ad Clicks',           // 1
    'Link Clicks',         // 2
    'Website Sessions',    // 3
    'Check Compatibility', // 4
    'Purchase Complete',   // 5
    'Callback Request',    // 6
    'Callback Submitted',  // 7
    'Insights Viewed',     // 8
    'WhatsApp Started',    // 9
    'Leads Created',       // 10
    'Leads Contacted',     // 11
    'Hot Leads',           // 12
    'Converted',           // 13
    'Lost',                // 14
  ];

  const nodes = nodeNames.map((name) => ({ name }));

  const impressions = get('meta.impression');
  const clicks = get('meta.click');
  const linkClicks = get('meta.link_click');
  const sessions = get('web.session');
  const checkCompat = get('web.check_compatibility_click');
  const purchaseRazorpay = get('web.purchase_wizard_completion_razorpay');
  const purchaseBank = get('web.purchase_wizard_completion_bank');
  const purchaseTotal = purchaseRazorpay + purchaseBank;
  const connectAhaDost = get('web.connect_with_aha_dost_click');
  const callbackComplete = get('web.callback_form_completion');
  const insightButton = get('web.insight_button_click');
  const messagingStart = get('meta.messaging_start');
  const leadsCreated = get('nd.lead_created');
  const contacted = get('nd.first_call_attempted');
  const hot = get('nd.lead_hot');
  const converted = get('nd.lead_converted');
  const lost = get('nd.lead_lost');

  const links: Array<{ source: number; target: number; value: number }> = [];
  const link = (s: number, t: number, v: number) => { if (v > 0) links.push({ source: s, target: t, value: v }); };

  // Upper funnel
  link(0, 1, clicks);                                 // Impressions → Clicks
  link(1, 2, linkClicks);                              // Clicks → Link Clicks
  link(2, 3, sessions);                                // Link Clicks → Sessions

  // Branch from sessions — parallel paths
  link(3, 4, checkCompat);                             // Sessions → Check Compat (purchase path)
  link(3, 6, connectAhaDost);                          // Sessions → Callback Request
  link(3, 8, insightButton);                           // Sessions → Insights Viewed

  // Purchase path
  link(4, 5, Math.max(purchaseTotal, 1));              // Check Compat → Purchase Complete

  // Callback path
  link(6, 7, callbackComplete || 1);                   // Callback Request → Callback Submitted

  // WhatsApp path → Leads (from impressions, bypasses website)
  link(0, 9, messagingStart);                          // Impressions → WhatsApp

  // All paths feed into Leads
  const webLeads = Math.min(checkCompat + connectAhaDost, leadsCreated);
  const waLeads = Math.min(messagingStart, leadsCreated - webLeads > 0 ? leadsCreated - webLeads : 0);
  link(5, 10, purchaseTotal || 1);                     // Purchase → Leads
  link(7, 10, callbackComplete || 1);                  // Callback Submitted → Leads
  link(9, 10, waLeads || messagingStart);              // WhatsApp → Leads

  // CRM funnel
  link(10, 11, contacted);                             // Leads → Contacted
  link(11, 12, hot);                                   // Contacted → Hot
  link(12, 13, converted);                             // Hot → Converted
  link(11, 14, lost);                                  // Contacted → Lost

  return { nodes, links };
}

/* ─── Custom Sankey node ─── */
function SankeyNode({ x, y, width, height, index, payload }: any) {
  const colors = [
    '#3b82f6', '#60a5fa', '#93c5fd', '#059669', '#10b981',
    '#34d399', '#6366f1', '#a78bfa', '#f59e0b', '#25D366',
    '#7C3AED', '#8b5cf6', '#f97316', '#22c55e', '#ef4444',
  ];
  return (
    <Layer key={`node-${index}`}>
      <Rectangle x={x} y={y} width={width} height={height} fill={colors[index % colors.length]} fillOpacity={0.9} rx={3} />
      <text x={x + width + 8} y={y + height / 2} textAnchor="start" dominantBaseline="middle" className="text-[10px]" fill="#374151">
        {payload.name}
      </text>
    </Layer>
  );
}

/* ─── Main Component ─── */
export default function PathDropoff({ range }: { range: string }) {
  const [swimlane, setSwimLane] = useState('ALL');

  const { data: dropoff, isLoading: loadingDropoff, error: errorDropoff } = usePathDropoff(range, swimlane);
  const { data: pages, isLoading: loadingPages } = usePathPages(range, swimlane);
  const { data: steps, isLoading: loadingSteps } = usePathSteps(range, swimlane);
  const { data: ga4Sources, isLoading: loadingGA4Sources } = useGA4Sources(range);
  const { data: ga4Pages, isLoading: loadingGA4Pages } = useGA4Pages(range);

  const stageMap: Record<string, any> = {};
  if (dropoff?.stages) {
    for (const s of dropoff.stages) stageMap[s.stageId] = s;
  }

  return (
    <div className="space-y-6">
      {/* Swimlane Filter */}
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-500 font-medium">Swimlane:</span>
        <div className="flex gap-1">
          {SWIMLANES.map((sl) => (
            <button
              key={sl}
              onClick={() => setSwimLane(sl)}
              className={`px-3 py-1 text-sm rounded-md font-medium transition-colors ${
                swimlane === sl
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {sl === 'ALL' ? 'All' : `${sl} – ${SWIMLANE_CONFIG[sl]?.name || sl}`}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Sankey Flow Chart ─── */}
      {dropoff?.stages && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-gray-700">Acquisition Flow</h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Visual flow from ad impressions through parallel website paths into the CRM funnel
            </p>
          </div>
          <ResponsiveContainer width="100%" height={380}>
            <Sankey
              data={buildSankeyData(dropoff.stages)}
              nodeWidth={12}
              nodePadding={24}
              linkCurvature={0.4}
              iterations={64}
              node={<SankeyNode />}
              link={{ stroke: '#94a3b8', strokeOpacity: 0.25 }}
              margin={{ left: 10, right: 180, top: 10, bottom: 10 }}
            >
              <Tooltip
                formatter={(value: number) => [formatNum(value), '']}
                contentStyle={{ fontSize: 12 }}
              />
            </Sankey>
          </ResponsiveContainer>
        </div>
      )}

      {/* ─── Sectioned Funnel Tables ─── */}
      {loadingDropoff && <div className="text-gray-400 text-sm py-4">Loading...</div>}
      {errorDropoff && (
        <div className="text-red-500 text-sm py-4">Error: {(errorDropoff as Error).message}</div>
      )}

      {dropoff && SECTIONS.map((section) => {
        const sectionStages = section.stageIds
          .map((id) => stageMap[id])
          .filter(Boolean);
        const hasAnyData = sectionStages.some((s: any) => s.hasData);

        // Compute local dropoff within section
        let prevCount: number | null = null;
        const stagesWithLocalDropoff = sectionStages.map((s: any) => {
          let localDrop: number | null = null;
          let localPct: number | null = null;
          if (s.count !== null && prevCount !== null && prevCount > 0) {
            localDrop = prevCount - s.count;
            localPct = Math.round(((prevCount - s.count) / prevCount) * 10000) / 100;
          }
          if (s.count !== null) prevCount = s.count;
          return { ...s, localDrop, localPct };
        });

        return (
          <div key={section.key} className="bg-white rounded-xl border border-gray-200 p-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-gray-700">{section.title}</h2>
                <p className="text-xs text-gray-400 mt-0.5">{section.description}</p>
              </div>
              {section.key === 'purchase' && hasAnyData && (() => {
                const first = sectionStages.find((s: any) => s.count > 0);
                const last = [...sectionStages].reverse().find((s: any) => s.count > 0);
                if (first && last && first !== last) {
                  const rate = ((last.count / first.count) * 100).toFixed(2);
                  return <span className="text-xs font-medium text-emerald-600">Completion: {rate}%</span>;
                }
                return null;
              })()}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-2 pr-4 text-gray-500 font-medium w-4">Source</th>
                    <th className="text-left py-2 pr-4 text-gray-500 font-medium">Stage</th>
                    <th className="text-right py-2 px-3 text-gray-500 font-medium">Count</th>
                    <th className="text-right py-2 px-3 text-gray-500 font-medium">Drop-off</th>
                    <th className="text-right py-2 px-3 text-gray-500 font-medium">Drop %</th>
                  </tr>
                </thead>
                <tbody>
                  {stagesWithLocalDropoff.map((stage: any) => (
                    <SectionStageRow key={stage.stageId} stage={stage} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      {/* Page-level Drop-off */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-gray-700">Page-level Sessions</h2>
          {pages?.hasData && (
            <span className="text-xs text-gray-400">{pages.total} pages</span>
          )}
        </div>

        {loadingPages && <div className="text-gray-400 text-sm py-2">Loading...</div>}

        {pages && !pages.hasData && (
          <NoDataState
            title="No first-party page data yet"
            description="Instrument the AHA Automotive website to POST events to /api/track/event with eventId values like web.session or web.product_view. Page-level drop-off will appear here once data is ingested."
          />
        )}

        {pages?.hasData && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 pr-4 text-gray-500 font-medium">Page</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Sessions</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Events</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Last Seen</th>
                </tr>
              </thead>
              <tbody>
                {pages.pages.map((row: any) => (
                  <tr key={row.page_path} className="border-b border-gray-100">
                    <td className="py-2 pr-4 font-mono text-xs text-gray-700">{row.page_path}</td>
                    <td className="py-2 px-3 text-right font-semibold">{formatNum(row.sessions)}</td>
                    <td className="py-2 px-3 text-right text-gray-500">{formatNum(row.events)}</td>
                    <td className="py-2 px-3 text-right text-gray-400 text-xs">{row.last_seen}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Step-level Drop-off */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-gray-700">Widget / Form Step Drop-off</h2>
          {steps?.hasData && (
            <span className="text-xs text-gray-400">{steps.total} steps</span>
          )}
        </div>

        {loadingSteps && <div className="text-gray-400 text-sm py-2">Loading...</div>}

        {steps && !steps.hasData && (
          <NoDataState
            title="No step-level data yet"
            description="Instrument widget and form interactions with stepId values (e.g. step_1, step_2). POST events to /api/track/event with event_id=web.widget_step_1 and step_id=step_1. Step-level abandonment will appear here once data is ingested."
          />
        )}

        {steps?.hasData && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 pr-4 text-gray-500 font-medium">Step</th>
                  <th className="text-left py-2 pr-4 text-gray-500 font-medium">Stage</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Sessions</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Events</th>
                </tr>
              </thead>
              <tbody>
                {steps.steps.map((row: any) => (
                  <tr key={`${row.event_id}-${row.step_id}`} className="border-b border-gray-100">
                    <td className="py-2 pr-4 font-mono text-xs text-gray-700">{row.step_id}</td>
                    <td className="py-2 pr-4 text-xs text-gray-500">{row.event_id}</td>
                    <td className="py-2 px-3 text-right font-semibold">{formatNum(row.sessions)}</td>
                    <td className="py-2 px-3 text-right text-gray-500">{formatNum(row.events)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* GA4 Session Sources */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold text-gray-700">GA4 Traffic Sources</h2>
            <p className="text-xs text-gray-400 mt-0.5">Where website sessions originate — helps explain funnel top of TOFU</p>
          </div>
          {ga4Sources?.totalSessions != null && (
            <span className="text-xs text-gray-400">{formatNum(ga4Sources.totalSessions)} total sessions</span>
          )}
        </div>
        {loadingGA4Sources && <div className="text-gray-400 text-sm py-2">Loading...</div>}
        {ga4Sources?.rows && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 pr-4 text-gray-500 font-medium">Source / Medium</th>
                  <th className="text-left py-2 pr-4 text-gray-500 font-medium">Campaign</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Sessions</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Share %</th>
                </tr>
              </thead>
              <tbody>
                {(ga4Sources.rows as any[]).map((r: any, i: number) => (
                  <tr key={i} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-1.5 pr-4 font-medium text-xs">
                      {r.source}<span className="text-gray-400"> / {r.medium}</span>
                    </td>
                    <td className="py-1.5 pr-4 text-xs text-gray-500 max-w-[180px] truncate" title={r.campaignName ?? r.campaignRaw}>
                      {r.campaignName ?? r.campaignRaw ?? '—'}
                    </td>
                    <td className="py-1.5 px-3 text-right">{formatNum(r.sessions)}</td>
                    <td className="py-1.5 px-3 text-right text-gray-500">
                      {ga4Sources.totalSessions > 0 ? `${((r.sessions / ga4Sources.totalSessions) * 100).toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* GA4 Top Pages */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold text-gray-700">GA4 Top Pages (Visitor Journey)</h2>
            <p className="text-xs text-gray-400 mt-0.5">Admin, merchant, and internal paths are excluded. Visitor conversion journey only.</p>
          </div>
        </div>
        {loadingGA4Pages && <div className="text-gray-400 text-sm py-2">Loading...</div>}
        {ga4Pages?.rows && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 pr-4 text-gray-500 font-medium">Page Path</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Sessions</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">Pageviews</th>
                </tr>
              </thead>
              <tbody>
                {(ga4Pages.rows as any[]).map((r: any) => (
                  <tr key={r.pagePath} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-1.5 pr-4 font-mono text-xs text-gray-700 max-w-[320px] truncate" title={r.pagePath}>
                      {r.pagePath}
                    </td>
                    <td className="py-1.5 px-3 text-right">{formatNum(r.sessions)}</td>
                    <td className="py-1.5 px-3 text-right text-gray-500">{formatNum(r.pageviews)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {ga4Pages?.rows?.length === 0 && (
          <NoDataState
            title="No GA4 page data yet"
            description="GA4 pagePath data will appear here once the hourly sync has run and visitor-facing pages have been accessed."
          />
        )}
      </div>

      {/* Remaining Data Gaps */}
      <div className="bg-gray-50 border border-gray-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-gray-700 mb-2">Remaining Data Gaps</h3>
        <p className="text-xs text-gray-500 mb-3">
          Website event instrumentation is complete (11 first-party events live). Meta landing page view extracted. Remaining gaps:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-white rounded-lg border border-gray-200 p-3">
            <p className="font-medium text-gray-700 mb-1">Meta Lead Form Open</p>
            <p className="text-gray-500">No <code className="bg-gray-100 px-1 rounded">leadgen</code> actions in current campaigns — active campaigns use WhatsApp and website, not Meta native lead forms.</p>
          </div>
          <div className="bg-white rounded-lg border border-gray-200 p-3">
            <p className="font-medium text-gray-700 mb-1">WhatsApp Intent Expressed</p>
            <p className="text-gray-500">Requires WhatsApp Business API integration or manual CRM tagging to identify purchase intent in conversations.</p>
          </div>
          <div className="bg-white rounded-lg border border-gray-200 p-3">
            <p className="font-medium text-gray-700 mb-1">Purchase + CRM Unification</p>
            <p className="text-gray-500">Website purchase events and NeoDove conversions need phone-number deduplication. Pending purchase data accumulation (TODO-012).</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Section Stage Row (with proper dropoff display) ─── */
function SectionStageRow({ stage }: { stage: any }) {
  const color = SOURCE_COLORS[stage.source] || '#6B7280';
  const isGap = !stage.hasData;
  const drop = stage.localDrop;
  const pct = stage.localPct;

  return (
    <tr className={`border-b border-gray-100 ${isGap ? 'opacity-40' : ''}`}>
      <td className="py-2 pr-4">
        <span
          className="inline-block w-2 h-2 rounded-full"
          style={{ backgroundColor: color }}
          title={SOURCE_LABELS[stage.source] || stage.source}
        />
      </td>
      <td className="py-2 pr-4">
        <span className={`${isGap ? 'italic text-gray-400' : 'text-gray-800'}`}>
          {stage.label}
        </span>
        {isGap && <span className="ml-1 text-xs text-gray-400">(gap)</span>}
      </td>
      <td className="py-2 px-3 text-right font-semibold text-gray-900">
        {stage.count !== null ? formatNum(stage.count) : '—'}
      </td>
      <td className="py-2 px-3 text-right text-gray-500">
        {drop !== null && drop !== undefined ? (
          drop >= 0 ? `-${formatNum(drop)}` : `+${formatNum(Math.abs(drop))}`
        ) : '—'}
      </td>
      <td className="py-2 px-3 text-right">
        {pct !== null && pct !== undefined ? (
          pct >= 0 ? (
            <span className={`font-medium ${pct > 80 ? 'text-red-600' : pct > 50 ? 'text-orange-500' : 'text-gray-600'}`}>
              -{pct}%
            </span>
          ) : (
            <span className="font-medium text-emerald-600">+{Math.abs(pct)}%</span>
          )
        ) : '—'}
      </td>
    </tr>
  );
}

function NoDataState({ title, description }: { title: string; description: string }) {
  return (
    <div className="text-center py-8 px-4">
      <div className="text-gray-300 text-3xl mb-3">○</div>
      <p className="text-sm font-medium text-gray-500 mb-1">{title}</p>
      <p className="text-xs text-gray-400 max-w-md mx-auto">{description}</p>
    </div>
  );
}
