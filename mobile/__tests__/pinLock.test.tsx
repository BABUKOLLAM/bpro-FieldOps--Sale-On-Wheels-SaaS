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
import { PinProvider, usePinLock } from '../src/auth/PinLock';

const setGenericPassword = Keychain.setGenericPassword as jest.Mock;
const getGenericPassword = Keychain.getGenericPassword as jest.Mock;
const getSupportedBiometryType = Keychain.getSupportedBiometryType as jest.Mock;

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

beforeEach(() => {
  ctx = undefined;
  jest.clearAllMocks();
});

describe('PinProvider start-up', () => {
  const storedPin = ({ service }: { service: string }) =>
    Promise.resolve(
      service === 'vansales.devicepin'
        ? { username: 'device-pin', password: '1234' }
        : { username: 'meta', password: 'protected' }
    );

  it("doesn't wait for a slow biometry probe before showing the PIN screen", async () => {
    // Cold iOS 18 simulator: LocalAuthentication took up to ~100 s to answer.
    let answerBiometry!: (type: string | null) => void;
    getSupportedBiometryType.mockReturnValue(
      new Promise((resolve) => {
        answerBiometry = resolve;
      })
    );
    getGenericPassword.mockImplementation(storedPin);
    await mount();
    expect(ctx!.isLoading).toBe(false);
    expect(ctx!.hasPinSet).toBe(true);
    expect(ctx!.pinProtected).toBe(true);
    expect(ctx!.biometryType).toBeNull();

    // The biometric option shows up once the probe finally answers.
    await act(async () => answerBiometry('FaceID'));
    expect(ctx!.biometryType).toBe('FaceID');
  });

  it('asks the Keychain for the PIN before probing biometry', async () => {
    // react-native-keychain runs its native calls one at a time, so a probe
    // issued first would hold the PIN reads up behind it.
    getSupportedBiometryType.mockResolvedValue(null);
    getGenericPassword.mockImplementation(storedPin);
    await mount();
    const firstProbe = getSupportedBiometryType.mock.invocationCallOrder[0];
    const pinReads = getGenericPassword.mock.invocationCallOrder;
    expect(pinReads).toHaveLength(2);
    expect(Math.max(...pinReads)).toBeLessThan(firstProbe);
  });

  it('treats a failed biometry probe as "no biometry"', async () => {
    getSupportedBiometryType.mockRejectedValue(new Error('LA unavailable'));
    getGenericPassword.mockResolvedValue(false);
    await mount();
    expect(ctx!.isLoading).toBe(false);
    expect(ctx!.hasPinSet).toBe(false);
    expect(ctx!.biometryType).toBeNull();
  });

  it('reports a failed PIN read as an error, not as "no PIN"', async () => {
    getSupportedBiometryType.mockResolvedValue(null);
    getGenericPassword.mockRejectedValue(new Error('locked'));
    await mount();
    expect(ctx!.isLoading).toBe(false);
    expect(ctx!.initError).toBe(true);
    expect(ctx!.hasPinSet).toBe(false);
  });
});

describe('PinProvider.setPin', () => {
  const pinWrites = () =>
    setGenericPassword.mock.calls.filter(([user]) => user === 'device-pin');
  const metaValue = () =>
    setGenericPassword.mock.calls.find(([user]) => user === 'meta')?.[1];

  beforeEach(() => {
    getGenericPassword.mockResolvedValue(false);
    getSupportedBiometryType.mockResolvedValue(null);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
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
});
