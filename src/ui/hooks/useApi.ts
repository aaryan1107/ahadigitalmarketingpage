import { useQuery } from '@tanstack/react-query';

async function fetchApi<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
}

export function useOverview(range: string) {
  return useQuery({
    queryKey: ['overview', range],
    queryFn: () => fetchApi<any>(`/api/overview?range=${range}`),
  });
}

export function useFunnel(range: string) {
  return useQuery({
    queryKey: ['funnel', range],
    queryFn: () => fetchApi<any>(`/api/funnel?range=${range}`),
  });
}

export function useSwimlanes(range: string) {
  return useQuery({
    queryKey: ['swimlanes', range],
    queryFn: () => fetchApi<any>(`/api/swimlanes?range=${range}`),
  });
}

export function useSwimlanDetail(id: string, range: string) {
  return useQuery({
    queryKey: ['swimlane', id, range],
    queryFn: () => fetchApi<any>(`/api/swimlanes/${id}?range=${range}`),
  });
}

export function useLeadsPipeline(range: string) {
  return useQuery({
    queryKey: ['leads-pipeline', range],
    queryFn: () => fetchApi<any>(`/api/leads/pipeline?range=${range}`),
  });
}

export function useLeads(range: string, page: number, filters: Record<string, string> = {}) {
  const params = new URLSearchParams({ range, page: String(page), ...filters });
  return useQuery({
    queryKey: ['leads', range, page, filters],
    queryFn: () => fetchApi<any>(`/api/leads?${params}`),
  });
}

export function useBudget(range: string) {
  return useQuery({
    queryKey: ['budget', range],
    queryFn: () => fetchApi<any>(`/api/budget?range=${range}`),
  });
}

export function useBudgetHistory() {
  return useQuery({
    queryKey: ['budget-history'],
    queryFn: () => fetchApi<any>('/api/budget/history'),
  });
}

export function useCampaigns(range: string) {
  return useQuery({
    queryKey: ['campaigns', range],
    queryFn: () => fetchApi<any>(`/api/campaigns?range=${range}`),
  });
}

export function useDbStats() {
  return useQuery({
    queryKey: ['db-stats'],
    queryFn: () => fetchApi<any>('/api/admin/stats'),
  });
}

export function usePathDropoff(range: string, swimlane = 'ALL') {
  return useQuery({
    queryKey: ['path-dropoff', range, swimlane],
    queryFn: () => fetchApi<any>(`/api/path/dropoff?range=${range}&swimlane=${swimlane}`),
  });
}

export function usePathPages(range: string, swimlane = 'ALL') {
  return useQuery({
    queryKey: ['path-pages', range, swimlane],
    queryFn: () => fetchApi<any>(`/api/path/pages?range=${range}&swimlane=${swimlane}`),
  });
}

export function usePathSteps(range: string, swimlane = 'ALL') {
  return useQuery({
    queryKey: ['path-steps', range, swimlane],
    queryFn: () => fetchApi<any>(`/api/path/steps?range=${range}&swimlane=${swimlane}`),
  });
}

export function useAttributionSwimlanes(range: string) {
  return useQuery({
    queryKey: ['attribution-swimlanes', range],
    queryFn: () => fetchApi<any>(`/api/attribution/swimlanes?range=${range}`),
  });
}

export function useAttributionLeadSources(range: string) {
  return useQuery({
    queryKey: ['attribution-lead-sources', range],
    queryFn: () => fetchApi<any>(`/api/attribution/lead-sources?range=${range}`),
  });
}

export function useAttributionCampaigns(range: string) {
  return useQuery({
    queryKey: ['attribution-campaigns', range],
    queryFn: () => fetchApi<any>(`/api/attribution/campaigns?range=${range}`),
  });
}

export function useSanity(range: string) {
  return useQuery({
    queryKey: ['sanity', range],
    queryFn: () => fetchApi<any>(`/api/sanity?range=${range}`),
  });
}

export function useGA4Sources(range: string) {
  return useQuery({
    queryKey: ['ga4-sources', range],
    queryFn: () => fetchApi<any>(`/api/analytics/ga4-sources?range=${range}`),
  });
}

export function useGA4Pages(range: string) {
  return useQuery({
    queryKey: ['ga4-pages', range],
    queryFn: () => fetchApi<any>(`/api/analytics/ga4-pages?range=${range}`),
  });
}
