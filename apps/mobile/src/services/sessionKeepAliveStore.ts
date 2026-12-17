import {
  clearSessionCircuitBreaker,
  createDefaultSessionKeepAliveState,
  normalizeSessionKeepAliveState,
  recordAutoReauthFailure,
  type SessionKeepAliveState,
} from '@tautracker/moodle-client';
import { getPreference, removePreference, setPreference } from './database';

export const SESSION_KEEP_ALIVE_PREF = 'session_keep_alive_state';

const invalidCredentialsListeners = new Set<() => void>();

/**
 * Registers a callback invoked immediately whenever stored TAU credentials
 * are rejected by NIDP so UI state can prompt the user to re-authenticate.
 */
export function subscribeCredentialsInvalidated(cb: () => void): () => void {
  invalidCredentialsListeners.add(cb);
  return () => {
    invalidCredentialsListeners.delete(cb);
  };
}

function notifyCredentialsInvalidated(): void {
  for (const cb of Array.from(invalidCredentialsListeners)) {
    try {
      cb();
    } catch (err) {
      console.warn('[sessionKeepAlive] credentialsInvalidated listener error:', err);
    }
  }
}

export function getMobileSessionKeepAliveState(): SessionKeepAliveState {
  try {
    const raw = getPreference(SESSION_KEEP_ALIVE_PREF);
    if (!raw) return createDefaultSessionKeepAliveState();
    return normalizeSessionKeepAliveState(JSON.parse(raw));
  } catch {
    return createDefaultSessionKeepAliveState();
  }
}

export function saveMobileSessionKeepAliveState(
  state: SessionKeepAliveState
): SessionKeepAliveState {
  const normalized = normalizeSessionKeepAliveState(state);
  try {
    setPreference(SESSION_KEEP_ALIVE_PREF, JSON.stringify(normalized));
  } catch (err) {
    console.warn('[sessionKeepAlive] Failed to persist state:', err);
  }
  return normalized;
}

export function clearMobileSessionKeepAliveState(): void {
  try {
    removePreference(SESSION_KEEP_ALIVE_PREF);
  } catch (err) {
    console.warn('[sessionKeepAlive] Failed to clear state:', err);
  }
}

/**
 * Trips the invalid-credentials circuit breaker and notifies subscribers
 * so no further automated password submissions can lock the user's TAU account.
 */
export function tripMobileInvalidCredentialsBreaker(
  nowMs: number = Date.now()
): SessionKeepAliveState {
  const current = getMobileSessionKeepAliveState();
  const next = recordAutoReauthFailure(current, 'invalid_credentials', nowMs);
  saveMobileSessionKeepAliveState(next);
  notifyCredentialsInvalidated();
  return next;
}

export function resetMobileCircuitBreaker(): SessionKeepAliveState {
  const current = getMobileSessionKeepAliveState();
  const next = clearSessionCircuitBreaker(current);
  saveMobileSessionKeepAliveState(next);
  return next;
}
