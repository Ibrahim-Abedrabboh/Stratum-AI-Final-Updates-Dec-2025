/**
 * Maps the EMQ and recommendation APIs to the shared trust components.
 *
 * Used by every page that shows a tenant's trust data, so they all leave out
 * the same figures the API estimates rather than measures.
 */
import type { EmqIncident, EmqScore, PlaybookItem as ApiPlaybookItem } from '@/api/emqV2'
import type { TenantRecommendation } from '@/api/hooks'
import type { Action, ActionType } from './ActionCard'
import type { PlaybookItem } from './EmqFixPlaybookPanel'
import type { TimelineEvent } from './EmqTimeline'

/**
 * The measured EMQ score, or null. Without signal data the API sends a
 * placeholder score marked noData.
 */
export function measuredEmq(emq: EmqScore | undefined): number | null {
  return emq && !emq.noData ? emq.score : null
}

/** Fixes for a measured score. Without one, the API picks fixes from a placeholder. */
export function toPlaybookItems(
  items: ApiPlaybookItem[] | undefined,
  emqScore: number | null
): PlaybookItem[] {
  if (emqScore === null) return []
  return (items ?? []).map((item) => ({
    ...item,
    owner: item.owner ?? undefined,
    estimatedTime: item.estimatedTime ?? undefined,
    platform: item.platform ?? undefined,
    actionUrl: item.actionUrl ?? undefined,
  }))
}

/** emqImpact is left out: the API measures it against a fixed score of 80. */
export function toTimelineEvents(incidents: EmqIncident[] | undefined): TimelineEvent[] {
  return (incidents ?? []).map((i) => ({
    id: i.id,
    type: i.type,
    title: i.title,
    description: i.description ?? undefined,
    timestamp: new Date(i.timestamp),
    platform: i.platform ?? undefined,
    severity: i.severity,
    recoveryHours: i.recoveryHours ?? undefined,
  }))
}

function actionType(type: string): ActionType {
  if (type === 'anomaly_investigation') return 'risk'
  if (['fix_campaign', 'signal_health', 'creative_refresh'].includes(type)) return 'fix'
  return 'recommendation'
}

/**
 * Recommendations are advice, not queued autopilot actions: they have no
 * action ID, so show them read-only.
 */
export function toActions(recommendations: TenantRecommendation[] | undefined): Action[] {
  return (recommendations ?? []).map((r, index) => ({
    id: `recommendation-${index}`,
    type: actionType(r.type),
    title: r.title,
    description: r.description,
    status: 'pending',
    priority: r.priority === 'critical' || r.priority === 'high' ? 1 : 2,
  }))
}
