import type { AutopilotDecisionRow } from './types';

type UiAction = AutopilotDecisionRow['action'];

/** Short label for an autopilot action in the overview tables. */
export const ACTION_LABEL: Record<UiAction, string> = {
  budget_increase: 'Budget +',
  budget_decrease: 'Budget −',
  pause: 'Pause',
  enable: 'Enable',
  bid_adjust: 'Bid adjust',
  other: 'Other',
};

const BACKEND_ACTION: Record<string, UiAction> = {
  budget_increase: 'budget_increase',
  budget_decrease: 'budget_decrease',
  pause: 'pause',
  pause_campaign: 'pause',
  pause_adset: 'pause',
  pause_creative: 'pause',
  enable: 'enable',
  enable_campaign: 'enable',
  enable_adset: 'enable',
  enable_creative: 'enable',
  bid_increase: 'bid_adjust',
  bid_decrease: 'bid_adjust',
  bid_adjust: 'bid_adjust',
};

/** Map a backend action_type to the overview's action. Unknown types stay unknown. */
export function toUiAction(actionType: string): UiAction {
  return BACKEND_ACTION[actionType] ?? 'other';
}
