import { SWIMLANE_CONFIG } from '../lib/format';

export default function SwimlaneBadge({ swimlane }: { swimlane: string }) {
  const config = SWIMLANE_CONFIG[swimlane] || { name: swimlane, stage: '', bg: 'bg-gray-50 text-gray-700' };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border ${config.bg}`}>
      {swimlane} - {config.name}
      <span className="opacity-60">({config.stage})</span>
    </span>
  );
}
