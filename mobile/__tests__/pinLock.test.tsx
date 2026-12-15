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
  PinProvider,
  PROTECTED_WRITE_TIMEOUT_MS,
  usePinLock,
} from '../src/auth/PinLock';
import { withTimeout } from '../src/auth/keychainSafe';

const setGenericPassword = Keychain.setGenericPassword as jest.Mock;
const getGenericPassword = Keychain.getGenericPassword as jest.Mock;
const getSupportedBiometryType = Keychain.getSupportedBiometryType as jest.Mock;

describe('withTimeout', () => {
  afterEach(() => jest.useRealTimers());

  it('resolves with the value when the promise settles in time', async () => {
    await expect(withTimeout(Promise.resolve(42), 1000, 'x')).resolves.toBe(42);
  });

  it('passes a rejection through unchanged', async () => {
    const err = new Error('no passcode set');
    await expect(withTimeout(Promise.reject(err), 1000, 'x')).rejects.toBe(err);
  });

  it('rejects with a labelled error once the time is up', async () => {
    jest.useFakeTimers();
    const pending = withTimeout(new Promise(() => {}), 500, 'Protected write');
    jest.advanceTimersByTime(500);
    await expect(pending).rejects.toThrow(
      'Protected write timed out after 500 ms'
    );
  });

  it('ignores a rejection that arrives after the timeout', async () => {
    jest.useFakeTimers();
    let lateReject: (e: Error) => void = () => {};
    const slow = new Promise<number>((_, reject) => {
      lateReject = reject;
    });
    const pending = withTimeout(slow, 500, 'x');
    jest.advanceTimersByTime(500);
    await expect(pending).rejects.toThrow('timed out');
    lateReject(new Error('late'));
    // Handled inside withTimeout: nothing left to surface as unhandled.
    await Promise.resolve();
  });
});

describe('PinProvider start-up', () => {
  let ctx: ReturnType<typeof usePinLock> | undefined;
  function Probe() {
    ctx = usePinLock();
    return null;
  }

  beforeEach(() => {
    ctx = undefined;
    jest.clearAllMocks();
  });

  it("doesn't wait for a slow biometry probe before showing the PIN screen", async () => {
    // Cold iOS 18 simulator: LocalAuthentication took ~100 s to answer.
    let answerBiometry!: (type: string | null) => void;
    getSupportedBiometryType.mockReturnValue(
      new Promise((resolve) => {
        answerBiometry = resolve;
      })
    );
    getGenericPassword.mockImplementation(({ service }) =>
      Promise.resolve(
        service === 'vansales.devicepin'
          ? { username: 'device-pin', password: '1234' }
          : { username: 'meta', password: 'protected' }
      )
    );
    await act(async () => {
      renderer.create(
        <PinProvider>
          <Probe />
        </PinProvider>
      );
    });
    expect(ctx!.isLoading).toBe(false);
    expect(ctx!.hasPinSet).toBe(true);
    expect(ctx!.pinProtected).toBe(true);
    expect(ctx!.biometryType).toBeNull();

    // The biometric option shows up once the probe finally answers.
    await act(async () => answerBiometry('FaceID'));
    expect(ctx!.biometryType).toBe('FaceID');
  });

  it('treats a failed biometry probe as "no biometry"', async () => {
    getSupportedBiometryType.mockRejectedValue(new Error('LA unavailable'));
    getGenericPassword.mockResolvedValue(false);
    await act(async () => {
      renderer.create(
        <PinProvider>
          <Probe />
        </PinProvider>
      );
    });
    expect(ctx!.isLoading).toBe(false);
    expect(ctx!.hasPinSet).toBe(false);
    expect(ctx!.biometryType).toBeNull();
  });
});

describe('PinProvider.setPin', () => {
  let ctx: ReturnType<typeof usePinLock> | undefined;
  function Probe() {
    ctx = usePinLock();
    return null;
  }

  async function mount() {
    await act(async () => {
      renderer.create(
        <PinProvider>
          <Probe />
        </PinProvider>
      );
    });
    return ctx!;
  }

  const pinWrites = () =>
    setGenericPassword.mock.calls.filter(([user]) => user === 'device-pin');
  const metaValue = () =>
    setGenericPassword.mock.calls.find(([user]) => user === 'meta')?.[1];

  beforeEach(() => {
    ctx = undefined;
    jest.clearAllMocks();
    getGenericPassword.mockResolvedValue(false);
    getSupportedBiometryType.mockResolvedValue(null);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    (console.warn as jest.Mock).mockRestore();
  });

  it('stores the PIN behind access control when the protected write works', async () => {
    setGenericPassword.mockResolvedValue(true);
    const pin = await mount();
    await act(async () => {
      await pin.setPin('1234');
    });
    expect(pinWrites()).toHaveLength(1);
    expect(pinWrites()[0][2]).toMatchObject({
      accessControl: 'BiometryAnyOrDevicePasscode',
    });
    expect(metaValue()).toBe('protected');
    expect(ctx!.pinProtected).toBe(true);
    expect(ctx!.isUnlocked).toBe(true);
  });

  it('falls back to plain storage when the protected write is rejected', async () => {
    setGenericPassword
      .mockRejectedValueOnce(new Error('no passcode set'))
      .mockResolvedValue(true);
    const pin = await mount();
    await act(async () => {
      await pin.setPin('1234');
    });
    expect(pinWrites()).toHaveLength(2);
    expect(pinWrites()[1][2]).not.toHaveProperty('accessControl');
    expect(metaValue()).toBe('unprotected');
    expect(ctx!.pinProtected).toBe(false);
    expect(ctx!.isUnlocked).toBe(true);
  });

  it('falls back to plain storage when the protected write never settles', async () => {
    const pin = await mount();
    jest.useFakeTimers();
    setGenericPassword
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValue(true);

    let done = false;
    let setting!: Promise<void>;
    act(() => {
      setting = pin.setPin('1234').then(() => {
        done = true;
      });
    });
    // Still waiting on the stalled write just before the limit...
    await act(async () => {
      jest.advanceTimersByTime(PROTECTED_WRITE_TIMEOUT_MS - 1);
    });
    expect(done).toBe(false);
    expect(pinWrites()).toHaveLength(1);

    // ...and unblocked by the fallback once it passes.
    await act(async () => {
      jest.advanceTimersByTime(1);
      await setting;
    });
    expect(done).toBe(true);
    expect(pinWrites()).toHaveLength(2);
    expect(pinWrites()[1][2]).not.toHaveProperty('accessControl');
    expect(metaValue()).toBe('unprotected');
    expect(ctx!.pinProtected).toBe(false);
    expect(ctx!.hasPinSet).toBe(true);
    expect(ctx!.isUnlocked).toBe(true);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('protected write failed'),
      expect.objectContaining({ message: expect.stringContaining('timed out') })
    );
  });
});
