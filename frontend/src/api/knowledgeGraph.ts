/** Knowledge Graph hooks. These routes answer without the usual `data` envelope. */

import { useQuery } from '@tanstack/react-query';
import { apiClient } from './client';

export type KGSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface KGProblem {
  id: string;
  category: string;
  severity: KGSeverity;
  title: string;
  description: string;
  detected_at: string;
  solutions: { title: string; description: string }[];
}

export interface KGProblemsData {
  problems: KGProblem[];
  total: number;
  by_severity: Partial<Record<KGSeverity, number>>;
  /** Checks that could not run, so no finding there means nothing. */
  unavailable: { key: string; reason: string }[];
}

export interface KGChannelRevenue {
  channel: string;
  transaction_count: number;
  revenue: number;
  avg_order_value: number;
}

export function useKGProblems() {
  return useQuery({
    queryKey: ['kg', 'problems'],
    queryFn: async () =>
      (await apiClient.get<KGProblemsData>('/knowledge-graph/insights/problems')).data,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useKGRevenueByChannel(days: number) {
  return useQuery({
    queryKey: ['kg', 'revenue-by-channel', days],
    queryFn: async () =>
      (
        await apiClient.get<KGChannelRevenue[]>('/knowledge-graph/analytics/revenue/by-channel', {
          params: { days },
        })
      ).data,
    staleTime: 5 * 60 * 1000,
  });
}
