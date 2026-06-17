import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLeadsPipeline, useLeads } from '../hooks/useApi';
import SwimlaneBadge from '../components/SwimlaneBadge';
import { formatDateOnly, formatNum } from '../lib/format';

export default function Leads({ range }: { range: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [swimlaneFilter, setSwimlanFilter] = useState(searchParams.get('swimlane') || '');
  const [assigneeFilter, setAssigneeFilter] = useState(searchParams.get('assignee') || '');
  const { data: pipeline, isLoading: pipeLoading, error: pipelineError } = useLeadsPipeline(range);
  const { data: leadList, isLoading: listLoading, error: leadListError } = useLeads(range, page, {
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(swimlaneFilter ? { swimlane: swimlaneFilter } : {}),
    ...(assigneeFilter ? { assignee: assigneeFilter } : {}),
  });

  if (pipeLoading) return <div className="text-gray-500 py-8">Loading leads...</div>;
  if (pipelineError) return <div className="text-red-500 py-8">Error: {(pipelineError as Error).message}</div>;

  const stages = pipeline?.stages || {};
  const velocity = pipeline?.velocity || {};

  return (
    <div className="space-y-6">
      {/* Pipeline */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Lead Pipeline</h2>
        <div className="flex items-center gap-2">
          {[
            { key: 'uncontacted', label: 'Uncontacted', color: 'bg-gray-200 text-gray-800' },
            { key: 'inProgress', label: 'In-Progress', color: 'bg-blue-100 text-blue-800' },
            { key: 'hot', label: 'Hot', color: 'bg-amber-100 text-amber-800' },
            { key: 'converted', label: 'Converted', color: 'bg-emerald-100 text-emerald-800' },
            { key: 'lost', label: 'Lost', color: 'bg-red-100 text-red-800' },
          ].map((s, i) => (
            <div key={s.key} className="flex items-center gap-2">
              <div className={`rounded-lg px-4 py-3 text-center ${s.color}`}>
                <p className="text-2xl font-bold">{stages[s.key] || 0}</p>
                <p className="text-xs font-medium">{s.label}</p>
              </div>
              {i < 3 && <span className="text-gray-300 text-xl">→</span>}
              {i === 3 && <span className="text-gray-300 text-xl">|</span>}
            </div>
          ))}
        </div>
      </div>

      {/* By Assignee */}
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">By Assignee</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-gray-500">
                <th className="text-left py-1.5">Assignee</th>
                <th className="text-right py-1.5">Total</th>
                <th className="text-right py-1.5">In-Progress</th>
                <th className="text-right py-1.5">Hot</th>
                <th className="text-right py-1.5">Won</th>
                <th className="text-right py-1.5">Lost</th>
                <th className="text-right py-1.5">Revenue</th>
                <th className="text-right py-1.5">Avg Hrs to Contact</th>
                <th className="text-right py-1.5">Contact Rate (24h)</th>
              </tr>
            </thead>
            <tbody>
              {(pipeline?.byAssignee || []).map((a: any) => (
                <tr key={a.assignee} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="py-1.5 font-medium">{a.assignee}</td>
                  <td className="py-1.5 text-right">{a.total}</td>
                  <td className="py-1.5 text-right">{a.in_progress}</td>
                  <td className="py-1.5 text-right">{a.hot}</td>
                  <td className="py-1.5 text-right">{a.won}</td>
                  <td className="py-1.5 text-right">{a.lost}</td>
                  <td className="py-1.5 text-right">{a.revenue > 0 ? `₹${formatNum(a.revenue)}` : '-'}</td>
                  <td className="py-1.5 text-right">{a.avg_hours_to_first_contact != null ? `${a.avg_hours_to_first_contact.toFixed(1)}h` : '-'}</td>
                  <td className="py-1.5 text-right">{a.contact_rate_24h != null ? `${a.contact_rate_24h.toFixed(1)}%` : '-'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {(() => {
                const rows = pipeline?.byAssignee || [];
                const totals = {
                  total: rows.reduce((s: number, a: any) => s + (a.total || 0), 0),
                  in_progress: rows.reduce((s: number, a: any) => s + (a.in_progress || 0), 0),
                  hot: rows.reduce((s: number, a: any) => s + (a.hot || 0), 0),
                  won: rows.reduce((s: number, a: any) => s + (a.won || 0), 0),
                  lost: rows.reduce((s: number, a: any) => s + (a.lost || 0), 0),
                  revenue: rows.reduce((s: number, a: any) => s + (a.revenue || 0), 0),
                };
                return (
                  <tr className="border-t-2 border-gray-300 font-semibold bg-gray-50">
                    <td className="py-1.5">Total</td>
                    <td className="py-1.5 text-right">{totals.total}</td>
                    <td className="py-1.5 text-right">{totals.in_progress}</td>
                    <td className="py-1.5 text-right">{totals.hot}</td>
                    <td className="py-1.5 text-right">{totals.won}</td>
                    <td className="py-1.5 text-right">{totals.lost}</td>
                    <td className="py-1.5 text-right">{totals.revenue > 0 ? `₹${formatNum(totals.revenue)}` : '-'}</td>
                    <td className="py-1.5 text-right">{velocity.avg_hours_to_first_contact ? `${velocity.avg_hours_to_first_contact.toFixed(1)}h` : '-'}</td>
                    <td className="py-1.5 text-right">{velocity.contact_rate_24h ? `${velocity.contact_rate_24h.toFixed(1)}%` : '-'}</td>
                  </tr>
                );
              })()}
            </tfoot>
          </table>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-3 items-center">
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="Uncontacted">Uncontacted</option>
          <option value="In-Progress">In-Progress</option>
          <option value="Lost">Lost</option>
        </select>
        <select
          value={swimlaneFilter}
          onChange={(e) => { setSwimlanFilter(e.target.value); setPage(1); }}
          className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Swimlanes</option>
          <option value="A">A - Discovery</option>
          <option value="B">B - Consideration</option>
          <option value="C">C - Conversion</option>
          <option value="D">D - Rescue</option>
        </select>
        <select
          value={assigneeFilter}
          onChange={(e) => { setAssigneeFilter(e.target.value); setPage(1); }}
          className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Assignees</option>
          {(pipeline?.byAssignee || []).map((a: any) => (
            <option key={a.assignee} value={a.assignee}>{a.assignee} ({a.total})</option>
          ))}
        </select>
        {leadList && (
          <span className="text-xs text-gray-500">{leadList.total} leads total</span>
        )}
      </div>

      {/* Lead Table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {listLoading ? (
          <div className="p-4 text-gray-500 text-sm">Loading leads...</div>
        ) : leadListError ? (
          <div className="p-4 text-red-500 text-sm">Error: {(leadListError as Error).message}</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b text-gray-500 text-xs">
                    <th className="text-left py-2 px-3">Name</th>
                    <th className="text-left py-2 px-3">Number</th>
                    <th className="text-left py-2 px-3">Created</th>
                    <th className="text-left py-2 px-3">Status</th>
                    <th className="text-left py-2 px-3">Campaign</th>
                    <th className="text-left py-2 px-3">Assigned</th>
                    <th className="text-left py-2 px-3">Lane</th>
                    <th className="text-right py-2 px-3">Calls</th>
                    <th className="text-left py-2 px-3">Car</th>
                  </tr>
                </thead>
                <tbody>
                  {(leadList?.leads || []).map((l: any) => (
                    <tr key={l.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-2 px-3 font-medium">{l.contact_name || '-'}</td>
                      <td className="py-2 px-3 text-gray-600">{l.contact_number}</td>
                      <td className="py-2 px-3 text-gray-600 text-xs">{formatDateOnly(l.creation_date)}</td>
                      <td className="py-2 px-3">
                        <span className={`px-1.5 py-0.5 rounded text-xs ${
                          l.lead_status === 'In-Progress' ? 'bg-blue-100 text-blue-700' :
                          l.lead_status === 'Lost' ? 'bg-red-100 text-red-700' :
                          l.lead_status === 'Uncontacted' ? 'bg-gray-100 text-gray-600' :
                          'bg-gray-100 text-gray-600'
                        }`}>{l.lead_status || '-'}</span>
                      </td>
                      <td className="py-2 px-3 text-xs text-gray-600 max-w-[150px] truncate">{l.campaign_name || '-'}</td>
                      <td className="py-2 px-3 text-xs">{l.assigned_to || '-'}</td>
                      <td className="py-2 px-3">{l.swimlane && <SwimlaneBadge swimlane={l.swimlane} />}</td>
                      <td className="py-2 px-3 text-right">{l.call_attempt_count}</td>
                      <td className="py-2 px-3 text-xs text-gray-600">{l.car_brand ? `${l.car_brand} ${l.car_name || ''}` : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {leadList && leadList.totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t">
                <p className="text-xs text-gray-500">
                  Page {leadList.page} of {leadList.totalPages}
                </p>
                <div className="flex gap-2">
                  <button
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                    className="px-3 py-1 rounded border text-xs disabled:opacity-50"
                  >
                    Prev
                  </button>
                  <button
                    disabled={page >= leadList.totalPages}
                    onClick={() => setPage(page + 1)}
                    className="px-3 py-1 rounded border text-xs disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
