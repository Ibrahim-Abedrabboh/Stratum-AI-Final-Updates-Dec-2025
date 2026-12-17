import type { TrustStatusData } from '@/api/trustLayer';

/** Gate status shown on the overview KPI strip. */
export type TrustGateKpiStatus = 'pass' | 'hold' | 'block';

/**
 * Map the combined trust status to the KPI gate status.
 *
 * Critical health and missing signal data both BLOCK: missing or stale
 * signal data is treated as blocked (B-082). Other non-allowed states
 * HOLD, as does a status that has not loaded yet.
 */
export function trustGateStatus(
  trust: Pick<TrustStatusData, 'automation_allowed' | 'overall_status'> | undefined
): TrustGateKpiStatus {
  if (trust?.automation_allowed) return 'pass';
  if (trust?.overall_status === 'critical' || trust?.overall_status === 'no_data') {
    return 'block';
  }
  return 'hold';
}
