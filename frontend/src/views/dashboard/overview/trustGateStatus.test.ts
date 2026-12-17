import { describe, expect, it } from 'vitest';
import { trustGateStatus } from './trustGateStatus';

describe('trustGateStatus', () => {
  it('passes only when automation is allowed', () => {
    expect(trustGateStatus({ automation_allowed: true, overall_status: 'ok' })).toBe('pass');
  });

  it('blocks on critical health', () => {
    expect(trustGateStatus({ automation_allowed: false, overall_status: 'critical' })).toBe(
      'block'
    );
  });

  // B-082: missing signal data is BLOCK, not HOLD.
  it('blocks when there is no signal data', () => {
    expect(trustGateStatus({ automation_allowed: false, overall_status: 'no_data' })).toBe('block');
  });

  it('holds on degraded health', () => {
    expect(trustGateStatus({ automation_allowed: false, overall_status: 'degraded' })).toBe('hold');
  });

  it('holds while trust status has not loaded', () => {
    expect(trustGateStatus(undefined)).toBe('hold');
  });
});
