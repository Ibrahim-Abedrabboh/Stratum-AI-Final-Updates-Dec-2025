/**
 * Keeps what someone is typing in a CMS editor until it is saved or cancelled.
 *
 * When a session expires the app reloads at the sign-in page, which used to
 * throw the text away. A copy now lives in sessionStorage: it survives signing
 * in again or a reload in the same tab, and goes when the tab closes. It is
 * stored under the person's id, so the next person to sign in never sees it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalAuth } from '@/contexts/AuthContext';

const PREFIX = 'stratum_unsaved:';

interface Stored<T> {
  value: T;
  savedAt: string;
}

function read<T>(key: string): Stored<T> | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Stored<T>) : null;
  } catch {
    return null;
  }
}

function write<T>(key: string, value: T): void {
  try {
    const entry: Stored<T> = { value, savedAt: new Date().toISOString() };
    sessionStorage.setItem(PREFIX + key, JSON.stringify(entry));
  } catch {
    // Storage is full or blocked. Typing must go on regardless.
  }
}

export interface UnsavedText {
  /** When the text now in the form was typed, if it was brought back. */
  restoredAt: string | null;
  /** Go back to the version the editor opened with. */
  discard: () => void;
  /** Forget the copy: the text was saved or given up. */
  clear: () => void;
}

/**
 * @param item what is being edited, e.g. `page:42`; null while the editor is
 *   closed or still loading. Closing the editor forgets the copy.
 * @param value everything the form holds
 * @param apply puts a value into the form
 */
export function useUnsavedText<T>(
  item: string | null,
  value: T,
  apply: (value: T) => void
): UnsavedText {
  const userId = useOptionalAuth()?.user?.id ?? 'unknown';
  const key = item && `${userId}:${item}`;
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const opened = useRef<{ key: string; value: T; json: string } | null>(null);
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  useEffect(() => {
    const previous = opened.current;
    if (previous?.key !== (key ?? undefined)) {
      if (previous) sessionStorage.removeItem(PREFIX + previous.key);
      opened.current = null;
      setRestoredAt(null);
      if (!key) return;

      const json = JSON.stringify(value);
      opened.current = { key, value, json };
      const stored = read<T>(key);
      if (stored && JSON.stringify(stored.value) !== json) {
        applyRef.current(stored.value);
        setRestoredAt(stored.savedAt);
      }
      return;
    }
    if (!key || !previous) return;
    if (JSON.stringify(value) === previous.json) sessionStorage.removeItem(PREFIX + key);
    else write(key, value);
  }, [key, value]);

  const discard = useCallback(() => {
    if (opened.current) applyRef.current(opened.current.value);
    setRestoredAt(null);
  }, []);

  const clear = useCallback(() => {
    if (opened.current) sessionStorage.removeItem(PREFIX + opened.current.key);
  }, []);

  return { restoredAt, discard, clear };
}
