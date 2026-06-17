/**
 * Analysis floor date for NeoDove data.
 *
 * The new campaign architecture (nexcruise_* / caros_* pipelines) went live on
 * 2026-03-10. Leads created before this date belong to the old pipeline taxonomy
 * and must not be included in any funnel or attribution analysis.
 *
 * Apply this as a hard lower bound on all neodove_leads queries, independent of
 * the user-selected date range.
 */
export const NEODOVE_ANALYSIS_FLOOR = '2026-03-10';

/**
 * Global analysis floor — applies to ALL data sources, not just NeoDove.
 * The new campaign architecture went live on 2026-03-10. Data before this date
 * belongs to the old website/campaign structure and pollutes current analysis.
 */
export const ANALYSIS_FLOOR = '2026-03-10';

/**
 * SQL fragment to apply the NeoDove analysis floor.
 * Expects COALESCE(creation_date, last_call_date) or equivalent date expression.
 * Usage: AND substr(COALESCE(creation_date, last_call_date), 1, 10) >= NEODOVE_ANALYSIS_FLOOR
 */
export const NEODOVE_FLOOR_SQL = `substr(COALESCE(creation_date, last_call_date), 1, 10) >= '${NEODOVE_ANALYSIS_FLOOR}'`;
