jest.mock('react-native-keychain', () => ({
  ACCESS_CONTROL: {
    BIOMETRY_ANY_OR_DEVICE_PASSCODE: 'BiometryAnyOrDevicePasscode',
  },
  getGenericPassword: jest.fn(),
  setGenericPassword: jest.fn(),
  getSupportedBiometryType: jest.fn(),
}));

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import * as Keychain from 'react-native-keychain';
import {
  PROTECTED_WRITE_TIMEOUT_MS,
  PinProvider,
  usePinLock,
} from '../src/auth/PinLock';
import { KeychainTimeoutError, withTimeout } from '../src/auth/keychainSafe';

const getGenericPassword = Keychain.getGenericPassword as jest.Mock;
const setGenericPassword = Keychain.setGenericPassword as jest.Mock;
const getSupportedBiometryType = Keychain.getSupportedBiometryType as jest.Mock;

const PIN_SERVICE = 'vansales.devicepin';
const META_SERVICE = 'vansales.devicepin.meta';

type Ctx = ReturnType<typeof usePinLock>;

async function renderProvider(): Promise<{ current: Ctx }> {
  const ref = {} as { current: Ctx };
  function Capture() {
    ref.current = usePinLock();
    return null;
  }
  await act(async () => {
    renderer.create(
      <PinProvider>
        <Capture />
      </PinProvider>
    );
  });
  return ref;
}

function protectedWriteCalls() {
  return setGenericPassword.mock.calls.filter(
    ([, , opts]) => opts?.service === PIN_SERVICE && opts.accessControl
  );
}
function plainWriteCalls() {
  return setGenericPassword.mock.calls.filter(
    ([, , opts]) => opts?.service === PIN_SERVICE && !opts.accessControl
  );
}
function metaWrites() {
  return setGenericPassword.mock.calls
    .filter(([, , opts]) => opts?.service === META_SERVICE)
    .map(([, value]) => value);
}

beforeEach(() => {
  jest.useRealTimers();
  getGenericPassword.mockReset().mockResolvedValue(false);
  setGenericPassword.mockReset().mockResolvedValue(true);
  getSupportedBiometryType.mockReset().mockResolvedValue(null);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  (console.warn as jest.Mock).mockRestore();
});

describe('withTimeout', () => {
  it('resolves with the value when the promise settles in time', async () => {
    await expect(withTimeout(Promise.resolve(7), 1000, 'x')).resolves.toBe(7);
  });

  it('passes through a rejection that comes in time', async () => {
    const boom = new Error('boom');
    await expect(withTimeout(Promise.reject(boom), 1000, 'x')).rejects.toBe(
      boom
    );
  });

  it('rejects with KeychainTimeoutError when the promise never settles', async () => {
    jest.useFakeTimers();
    const pending = withTimeout(new Promise(() => {}), 500, 'stuck call');
    jest.advanceTimersByTime(500);
    await expect(pending).rejects.toBeInstanceOf(KeychainTimeoutError);
    await expect(pending).rejects.toThrow(
      'stuck call did not finish within 500ms'
    );
  });
});

describe('PinProvider.setPin', () => {
  it('stores the PIN with access control and records it as protected', async () => {
    const ctx = await renderProvider();

    await act(async () => {
      await ctx.current.setPin('1234');
    });

    expect(protectedWriteCalls()).toHaveLength(1);
    expect(plainWriteCalls()).toHaveLength(0);
    expect(metaWrites()).toEqual(['protected']);
    expect(ctx.current.hasPinSet).toBe(true);
    expect(ctx.current.isUnlocked).toBe(true);
    expect(ctx.current.pinProtected).toBe(true);
  });

  it('falls back to a plain write when the protected write fails (unchanged)', async () => {
    setGenericPassword.mockImplementation((_u, _p, opts) =>
      opts?.accessControl
        ? Promise.reject(new Error('no passcode set'))
        : Promise.resolve(true)
    );
    const ctx = await renderProvider();

    await act(async () => {
      await ctx.current.setPin('1234');
    });

    expect(plainWriteCalls()).toHaveLength(1);
    expect(metaWrites()).toEqual(['unprotected']);
    expect(ctx.current.hasPinSet).toBe(true);
    expect(ctx.current.pinProtected).toBe(false);
  });

  it('gives up after the time limit without a fallback write when the protected write hangs', async () => {
    setGenericPassword.mockImplementation((_u, _p, opts) =>
      opts?.accessControl ? new Promise(() => {}) : Promise.resolve(true)
    );
    const ctx = await renderProvider();
    jest.useFakeTimers();

    let caught: unknown;
    await act(async () => {
      const saving = ctx.current.setPin('1234').catch((err) => {
        caught = err;
      });
      jest.advanceTimersByTime(PROTECTED_WRITE_TIMEOUT_MS);
      await saving;
    });

    expect(caught).toBeInstanceOf(KeychainTimeoutError);
    // Any further Keychain call would queue behind the stuck one.
    expect(plainWriteCalls()).toHaveLength(0);
    expect(metaWrites()).toEqual([]);
    expect(ctx.current.hasPinSet).toBe(false);
    expect(ctx.current.isUnlocked).toBe(false);
  });
});
