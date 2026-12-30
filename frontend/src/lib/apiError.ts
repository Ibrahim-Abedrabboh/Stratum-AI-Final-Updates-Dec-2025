/**
 * Turn an API error into a short, user-facing message (B-071).
 *
 * Mutations that the backend refuses used to fail silently. Views render this
 * in a role="alert" region instead.
 */
interface ErrorLike {
  isAxiosError?: boolean;
  message?: string;
  response?: { status?: number; data?: { detail?: unknown; message?: unknown } };
}

interface InvalidField {
  loc?: (string | number)[];
  msg?: unknown;
}

export function getApiErrorMessage(error: unknown): string {
  const err = (error ?? {}) as ErrorLike;
  const status = err.response?.status;

  if (status === 403) {
    return "You don't have permission to do this. Ask an administrator if you need access.";
  }
  if (status === 401) {
    return 'Your session has expired. Please sign in again.';
  }

  const detail = err.response?.data?.detail ?? err.response?.data?.message;
  if (typeof detail === 'string' && detail.trim()) {
    return detail;
  }
  // A rejected field: FastAPI answers with a list of { loc, msg }.
  const invalid = Array.isArray(detail) ? (detail[0] as InvalidField | undefined) : undefined;
  if (typeof invalid?.msg === 'string') {
    const field = invalid.loc?.[invalid.loc.length - 1];
    return typeof field === 'string' ? `${field.replace(/_/g, ' ')}: ${invalid.msg}` : invalid.msg;
  }
  if (!err.isAxiosError && typeof err.message === 'string' && err.message.trim()) {
    return err.message;
  }
  return 'Something went wrong. Please try again.';
}
