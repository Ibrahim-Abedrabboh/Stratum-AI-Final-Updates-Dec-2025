import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/i18n';
import { KpiStrip } from './KpiStrip';

const base = {
  signalHealth: { score: 90, status: 'healthy' as const },
  roas: { value: 3.2, changePercent: null },
  pacing: { onTrack: 5, breaches: 0 },
};

describe('KpiStrip trust gate card', () => {
  it('shows Pass when the gate passes', () => {
    render(<KpiStrip kpis={{ ...base, trustGate: { status: 'pass', holds: 0 } }} />);
    expect(screen.getByText('Pass')).toBeInTheDocument();
    expect(screen.getByText('All automations clear')).toBeInTheDocument();
  });

  // B-082: a blocked gate (critical or missing signal data) must read as
  // blocked, never as "Hold" with "All automations clear".
  it('shows Block and a blocked footnote when the gate blocks', () => {
    render(<KpiStrip kpis={{ ...base, trustGate: { status: 'block', holds: 0 } }} />);
    expect(screen.getByText('Block')).toBeInTheDocument();
    expect(screen.queryByText('Hold')).not.toBeInTheDocument();
    expect(screen.queryByText('All automations clear')).not.toBeInTheDocument();
    expect(screen.getByText('Automation blocked')).toBeInTheDocument();
  });

  it('shows Hold when the gate holds', () => {
    render(<KpiStrip kpis={{ ...base, trustGate: { status: 'hold', holds: 2 } }} />);
    expect(screen.getByText('Hold')).toBeInTheDocument();
    expect(screen.getByText('2 holds active')).toBeInTheDocument();
  });

  it('does not say automations are clear while the gate holds', () => {
    render(<KpiStrip kpis={{ ...base, trustGate: { status: 'hold', holds: 0 } }} />);
    expect(screen.queryByText('All automations clear')).not.toBeInTheDocument();
  });
});

describe('KpiStrip without data', () => {
  it('shows dashes and no figures', () => {
    const { container } = render(
      <KpiStrip kpis={{ trustGate: null, signalHealth: null, roas: null, pacing: null }} />
    );
    expect(screen.getAllByText('—')).toHaveLength(4);
    expect(container.textContent).not.toMatch(/\d/);
    expect(screen.queryByText('Operational')).not.toBeInTheDocument();
  });

  it('shows no change figure when the API has none', () => {
    const { container } = render(
      <KpiStrip kpis={{ ...base, trustGate: { status: 'pass', holds: 0 } }} />
    );
    expect(container.textContent).not.toMatch(/[+−]\d/);
  });

  it('says there are no targets instead of 0/0', () => {
    render(
      <KpiStrip
        kpis={{ ...base, trustGate: null, pacing: { onTrack: 0, breaches: 0 } }}
      />
    );
    expect(screen.queryByText('0/0')).not.toBeInTheDocument();
    expect(screen.getByText('No active targets')).toBeInTheDocument();
  });
});
