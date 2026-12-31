/**
 * B-071: refused requests must reach the user as a readable message.
 */
import { describe, expect, it } from 'vitest';

import { getApiErrorMessage } from './apiError';

const axiosError = (status: number, detail?: unknown) => ({
  isAxiosError: true,
  response: { status, data: detail === undefined ? {} : { detail } },
  message: `Request failed with status code ${status}`,
});

describe('getApiErrorMessage', () => {
  it('explains a 403 in plain words', () => {
    expect(getApiErrorMessage(axiosError(403, 'Role not authorized'))).toMatch(
      /permission/i
    );
  });

  it('uses the server detail for other errors', () => {
    expect(getApiErrorMessage(axiosError(400, 'Plan not found'))).toBe('Plan not found');
  });

  it('asks the user to sign in again on 401', () => {
    expect(getApiErrorMessage(axiosError(401))).toMatch(/sign in/i);
  });

  it('falls back to a generic message for unknown errors', () => {
    expect(getApiErrorMessage(undefined)).toMatch(/something went wrong/i);
    expect(getApiErrorMessage(new Error('boom'))).toBe('boom');
  });

  it('names the field when the server rejects one', () => {
    const detail = [{ loc: ['body', 'meta_title'], msg: 'String should have at most 70 characters' }];
    expect(getApiErrorMessage(axiosError(422, detail))).toBe(
      'meta title: String should have at most 70 characters'
    );
    expect(getApiErrorMessage(axiosError(422, []))).toMatch(/something went wrong/i);
  });
});
