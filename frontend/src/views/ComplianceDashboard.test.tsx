/**
 * B-071: the compliance tabs used raw fetch with `catch { ignore }` and never
 * checked res.ok, so a refused request (403, expired session) rendered as an
 * empty table indistinguishable from "no data".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import ComplianceDashboard from './ComplianceDashboard';

function respond(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

describe('ComplianceDashboard error states', () => {
  beforeEach(() => {
    sessionStorage.setItem('access_token', 'tok');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('shows a refused audit-log search instead of an empty table', async () => {
    vi.stubGlobal('fetch', respond(403, { detail: 'Role not authorized' }));
    render(<ComplianceDashboard />);

    fireEvent.click(screen.getByRole('button', { name: /search/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/permission/i);
  });

  it('shows a refused retention-policy save', async () => {
    vi.stubGlobal('fetch', respond(403, { detail: 'Role not authorized' }));
    render(<ComplianceDashboard />);
    fireEvent.click(screen.getByRole('button', { name: /gdpr & retention/i }));

    fireEvent.click(screen.getByRole('button', { name: /save policy/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/permission/i);
  });

  it('shows no error when the search succeeds', async () => {
    vi.stubGlobal(
      'fetch',
      respond(200, { success: true, data: { entries: [], total: 0 } })
    );
    render(<ComplianceDashboard />);

    fireEvent.click(screen.getByRole('button', { name: /search/i }));
    await screen.findByRole('button', { name: /search/i });

    expect(screen.queryByRole('alert')).toBeNull();
  });
});
