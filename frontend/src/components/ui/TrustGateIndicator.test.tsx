/**
 * TrustGateIndicator shows the tenant's real trust gate, on every dashboard
 * page. Without a measurement it must never show a score or a PASS.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@/i18n';

const gate = vi.hoisted(() => ({ data: undefined as unknown }));
const useTrustGateStatus = vi.hoisted(() => vi.fn());
vi.mock('@/api/trustLayer', () => ({ useTrustGateStatus }));

import { TrustGateIndicator } from './TrustGateIndicator';

const status = (score: number, over = {}) => ({
  data_available: true,
  autopilot_mode: 'normal',
  signal_health: { score, status: 'ok', components: { emq: 90, freshness: 88.4 }, issues: [] },
  thresholds: { pass_threshold: 70, hold_threshold: 40 },
  ...over,
});

describe('TrustGateIndicator', () => {
  beforeEach(() => {
    sessionStorage.clear();
    gate.data = undefined;
    useTrustGateStatus.mockImplementation(() => ({ data: gate.data }));
  });

  it('asks for the given tenant', () => {
    render(<TrustGateIndicator tenantId={7} />);
    expect(useTrustGateStatus).toHaveBeenCalledWith(7);
  });

  it('shows nothing while the gate status is unknown', () => {
    const { container } = render(<TrustGateIndicator tenantId={7} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows BLOCK and no score when there is no signal data', () => {
    gate.data = status(0, { data_available: false, autopilot_mode: 'frozen' });
    render(<TrustGateIndicator tenantId={7} />);
    expect(screen.getByText('BLOCK')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    expect(screen.getByText('No signal data')).toBeInTheDocument();
  });

  it.each([
    [85, 'PASS'],
    [70, 'PASS'],
    [69.6, 'HOLD'],
    [40, 'HOLD'],
    [25, 'BLOCK'],
  ])('shows a score of %s as %s', (score, label) => {
    gate.data = status(score);
    render(<TrustGateIndicator tenantId={7} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('uses the thresholds the API sends', () => {
    gate.data = status(75, { thresholds: { pass_threshold: 80, hold_threshold: 50 } });
    render(<TrustGateIndicator tenantId={7} />);
    expect(screen.getByText('HOLD')).toBeInTheDocument();
  });

  it('describes the gate to assistive technology', () => {
    gate.data = status(85);
    render(<TrustGateIndicator tenantId={7} />);
    expect(screen.getByRole('button', { name: 'Trust gate: PASS. Signal health: 85' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('shows the measured components when expanded', () => {
    gate.data = status(85, { autopilot_mode: 'limited' });
    render(<TrustGateIndicator tenantId={7} />);
    expect(screen.queryByText('emq')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Trust gate/ }));
    expect(screen.getByText('emq')).toBeInTheDocument();
    expect(screen.getByText('90')).toBeInTheDocument();
    expect(screen.getByText('88')).toBeInTheDocument();
    expect(screen.getByText('Autopilot: Limited')).toBeInTheDocument();
  });

  it('stays dismissed for the session', () => {
    gate.data = status(85);
    const { container, unmount } = render(<TrustGateIndicator tenantId={7} />);
    fireEvent.click(screen.getByRole('button', { name: /Dismiss/ }));
    expect(container).toBeEmptyDOMElement();
    unmount();
    const second = render(<TrustGateIndicator tenantId={7} />);
    expect(second.container).toBeEmptyDOMElement();
  });

  it('applies a custom className', () => {
    gate.data = status(85);
    const { container } = render(<TrustGateIndicator tenantId={7} className="my-custom" />);
    expect(container.firstChild).toHaveClass('my-custom');
  });
});
