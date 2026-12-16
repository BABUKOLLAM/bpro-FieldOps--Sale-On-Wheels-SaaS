/**
 * Runs a Keychain call and falls back on rejection instead of leaving the
 * caller's async init effect to throw — a Keychain read/write can reject
 * for reasons other than "no entry" (e.g. iOS before-first-unlock state),
 * and an unhandled rejection here would otherwise hang whatever `isLoading`
 * flag depends on it forever.
 */
export async function safeKeychainCall<T>(
  fn: () => Promise<T>,
  fallback: T | (() => Promise<T>)
): Promise<T> {
  try {
    return await fn();
  } catch {
    return typeof fallback === 'function'
      ? await (fallback as () => Promise<T>)()
      : fallback;
  }
}

/**
 * Thrown by withTimeout when a Keychain call hasn't settled in time.
 *
 * react-native-keychain (iOS) runs every native call on one serial queue,
 * so a call that never returns blocks every Keychain call after it for the
 * rest of the app session. Callers must NOT respond to this by trying
 * another Keychain call — it would queue behind the stuck one — but by
 * telling the user to restart the app.
 */
export class KeychainTimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} did not finish within ${ms}ms`);
    this.name = 'KeychainTimeoutError';
  }
}

/**
 * Rejects with KeychainTimeoutError if `promise` hasn't settled within `ms`.
 * The native call is not cancelled (react-native-keychain can't) and may
 * still complete later.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new KeychainTimeoutError(label, ms)),
      ms
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
