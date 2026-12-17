import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KpiStrip } from './KpiStrip';

const base = {
  signalHealth: { score: 90, delta: 0, status: 'healthy' as const },
  roas: { value: 3.2, delta: 0 },
  pacing: { onTrack: 5, breaches: 0, deltaPercent: 0 },
};

describe('KpiStrip trust gate card', () => {
  it('shows Pass when the gate passes', () => {
    render(<KpiStrip kpis={{ ...base, trustGate: { status: 'pass', holds: 0, delta: 0 } }} />);
    expect(screen.getByText('Pass')).toBeInTheDocument();
    expect(screen.getByText('All automations clear')).toBeInTheDocument();
  });

  // B-082: a blocked gate (critical or missing signal data) must read as
  // blocked, never as "Hold" with "All automations clear".
  it('shows Block and a blocked footnote when the gate blocks', () => {
    render(<KpiStrip kpis={{ ...base, trustGate: { status: 'block', holds: 0, delta: 0 } }} />);
    expect(screen.getByText('Block')).toBeInTheDocument();
    expect(screen.queryByText('Hold')).not.toBeInTheDocument();
    expect(screen.queryByText('All automations clear')).not.toBeInTheDocument();
    expect(screen.getByText('Automation blocked')).toBeInTheDocument();
  });

  it('shows Hold when the gate holds', () => {
    render(<KpiStrip kpis={{ ...base, trustGate: { status: 'hold', holds: 2, delta: 0 } }} />);
    expect(screen.getByText('Hold')).toBeInTheDocument();
    expect(screen.getByText('2 holds active')).toBeInTheDocument();
  });
});
