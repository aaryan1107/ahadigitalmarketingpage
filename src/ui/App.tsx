import { useState, useRef, useEffect } from 'react';
import { Routes, Route, NavLink, useSearchParams } from 'react-router-dom';
import Overview from './pages/Overview';
import Funnel from './pages/Funnel';
import Swimlanes from './pages/Swimlanes';
import Leads from './pages/Leads';
import Budget from './pages/Budget';
import Campaigns from './pages/Campaigns';
import PathDropoff from './pages/PathDropoff';
import Attribution from './pages/Attribution';
import Sanity from './pages/Sanity';

const tabs = [
  { path: '/', label: 'Overview' },
  { path: '/funnel', label: 'Funnel' },
  { path: '/swimlanes', label: 'Swimlanes' },
  { path: '/leads', label: 'Leads' },
  { path: '/budget', label: 'Budget' },
  { path: '/campaigns', label: 'Campaigns' },
  { path: '/path', label: 'Path' },
  { path: '/attribution', label: 'Attribution' },
  { path: '/sanity', label: 'Sanity' },
];

const presetRanges = [
  { value: 'all', label: 'All' },
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
];

/** True when range is a custom "YYYY-MM-DD,YYYY-MM-DD" string */
function isCustomRange(range: string): boolean {
  return range.includes(',');
}

function formatCustomLabel(range: string): string {
  const [since, until] = range.split(',');
  const fmt = (d: string) => {
    const dt = new Date(d + 'T00:00:00');
    return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };
  return `${fmt(since)} - ${fmt(until)}`;
}

function CustomRangePicker({
  range,
  onApply,
}: {
  range: string;
  onApply: (rangeStr: string) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const initialSince = isCustomRange(range) ? range.split(',')[0] : today;
  const initialUntil = isCustomRange(range) ? range.split(',')[1] : today;

  const [since, setSince] = useState(initialSince);
  const [until, setUntil] = useState(initialUntil);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const isActive = isCustomRange(range);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
          isActive
            ? 'bg-white text-gray-900 shadow-sm'
            : 'text-gray-500 hover:text-gray-700'
        }`}
      >
        {isActive ? formatCustomLabel(range) : 'Custom'}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 bg-white rounded-lg shadow-lg border border-gray-200 p-4 z-50 w-72">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">From</label>
              <input
                type="date"
                value={since}
                max={until}
                onChange={(e) => setSince(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">To</label>
              <input
                type="date"
                value={until}
                min={since}
                max={today}
                onChange={(e) => setUntil(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <button
              onClick={() => {
                onApply(`${since},${until}`);
                setOpen(false);
              }}
              disabled={!since || !until || since > until}
              className="w-full px-3 py-1.5 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [searchParams, setSearchParams] = useSearchParams();
  const range = searchParams.get('range') || 'all';

  const setRange = (value: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('range', value);
    setSearchParams(nextParams);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-50">
        <div className="max-w-[1400px] mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold text-gray-900">Aha NexCruise</h1>
            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">Marketing Dashboard</span>
          </div>

          {/* Date range */}
          <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5">
            {presetRanges.map((r) => (
              <button
                key={r.value}
                onClick={() => setRange(r.value)}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                  range === r.value
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {r.label}
              </button>
            ))}
            <CustomRangePicker range={range} onApply={setRange} />
          </div>
        </div>

        {/* Tabs */}
        <div className="max-w-[1400px] mx-auto px-4">
          <nav className="flex gap-6 -mb-px">
            {tabs.map((tab) => (
              <NavLink
                key={tab.path}
                to={`${tab.path}?range=${range}`}
                end={tab.path === '/'}
                className={({ isActive }) =>
                  `py-2.5 text-sm font-medium border-b-2 transition-colors ${
                    isActive
                      ? 'border-blue-500 text-blue-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  }`
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-[1400px] mx-auto px-4 py-6">
        <Routes>
          <Route path="/" element={<Overview range={range} />} />
          <Route path="/funnel" element={<Funnel range={range} />} />
          <Route path="/swimlanes" element={<Swimlanes range={range} />} />
          <Route path="/leads" element={<Leads range={range} />} />
          <Route path="/budget" element={<Budget range={range} />} />
          <Route path="/campaigns" element={<Campaigns range={range} />} />
          <Route path="/path" element={<PathDropoff range={range} />} />
          <Route path="/attribution" element={<Attribution range={range} />} />
          <Route path="/sanity" element={<Sanity range={range} />} />
        </Routes>
      </main>
    </div>
  );
}
