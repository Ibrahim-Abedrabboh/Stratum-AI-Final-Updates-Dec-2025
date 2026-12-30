/**
 * Rejecting a user without a CMS role must end the session it just started.
 *
 * CMS login signs the user in first, then checks for a CMS role. Without one
 * it cleared localStorage token keys, but tokens live in sessionStorage, so
 * the session stayed signed in, unrevoked, for the rest of the app.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { mockLogin, mockLogout, mockNavigate } = vi.hoisted(() => ({
  mockLogin: vi.fn(),
  mockLogout: vi.fn(),
  mockNavigate: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ login: mockLogin, logout: mockLogout, user: null }),
}));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

import CMSLogin from './CMSLogin';

function submit() {
  render(
    <MemoryRouter>
      <CMSLogin />
    </MemoryRouter>
  );
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'a@b.co' } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'secret123' } });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
}

describe('CMSLogin', () => {
  beforeEach(() => {
    localStorage.clear();
    mockLogin.mockReset().mockResolvedValue({ success: true });
    mockLogout.mockReset();
    mockNavigate.mockReset();
  });

  it('logs the user out when they have no CMS role', async () => {
    localStorage.setItem('stratum_auth', JSON.stringify({ id: '1', role: 'viewer' }));
    submit();

    await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(await screen.findByText(/no cms role assigned/i)).toBeInTheDocument();
  });

  it('opens the CMS for a user with a CMS role', async () => {
    localStorage.setItem(
      'stratum_auth',
      JSON.stringify({ id: '1', role: 'viewer', cms_role: 'editor' })
    );
    submit();

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/cms'));
    expect(mockLogout).not.toHaveBeenCalled();
  });
});
