jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockPinLock = {
  hasPinSet: false,
  initError: false,
  retryInit: jest.fn(),
  pinProtected: false,
  setPin: jest.fn(),
  unlockWithPin: jest.fn(),
  unlockWithBiometrics: jest.fn(),
  biometryType: null,
};
jest.mock('../src/auth/PinLock', () => ({
  usePinLock: () => mockPinLock,
}));

import React from 'react';
import renderer, { act, ReactTestRenderer } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import PinGateScreen from '../src/screens/auth/PinGateScreen';
import { LanguageProvider } from '../src/i18n/LanguageContext';

async function mount() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <LanguageProvider>
        <PinGateScreen />
      </LanguageProvider>
    );
  });
  return tree;
}

function key(tree: ReactTestRenderer, label: string) {
  return tree.root.find(
    (node) =>
      node.type === TouchableOpacity &&
      node.findAllByType(Text).some((t) => t.props.children === label)
  );
}

const texts = (tree: ReactTestRenderer) =>
  tree.root.findAllByType(Text).map((t) => t.props.children);

/** Presses every key inside ONE act(), so React doesn't re-render between
 * taps: the same situation as taps outrunning a slow device's renders. */
async function tapQuickly(tree: ReactTestRenderer, digits: string) {
  await act(async () => {
    for (const d of digits) {
      key(tree, d).props.onPress();
    }
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPinLock.hasPinSet = false;
  mockPinLock.setPin.mockResolvedValue(undefined);
  mockPinLock.unlockWithPin.mockResolvedValue(true);
});

describe('PinGateScreen with taps faster than re-renders', () => {
  it('keeps every digit when setting up a PIN', async () => {
    const tree = await mount();
    await tapQuickly(tree, '1234');
    expect(texts(tree)).toContain('Confirm your PIN');
    await tapQuickly(tree, '1234');
    expect(mockPinLock.setPin).toHaveBeenCalledTimes(1);
    expect(mockPinLock.setPin).toHaveBeenCalledWith('1234');
  });

  it('keeps every digit when unlocking, and submits only once', async () => {
    mockPinLock.hasPinSet = true;
    let finish!: (ok: boolean) => void;
    mockPinLock.unlockWithPin.mockReturnValue(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      })
    );
    const tree = await mount();
    // Extra taps while the first four are being checked are ignored.
    await tapQuickly(tree, '123456');
    expect(mockPinLock.unlockWithPin).toHaveBeenCalledTimes(1);
    expect(mockPinLock.unlockWithPin).toHaveBeenCalledWith('1234');
    await act(async () => finish(true));
  });

  it('reports a mismatch when the confirmation differs', async () => {
    const tree = await mount();
    await tapQuickly(tree, '1234');
    await tapQuickly(tree, '1235');
    expect(mockPinLock.setPin).not.toHaveBeenCalled();
    expect(texts(tree)).not.toContain('Confirm your PIN');
  });

  it('backspace removes the latest digit, even between quick taps', async () => {
    mockPinLock.hasPinSet = true;
    const tree = await mount();
    const backspace = tree.root.find(
      (node) =>
        node.type === TouchableOpacity &&
        node.props.accessibilityLabel !== undefined
    );
    await act(async () => {
      key(tree, '1').props.onPress();
      key(tree, '2').props.onPress();
      backspace.props.onPress();
      key(tree, '3').props.onPress();
      key(tree, '4').props.onPress();
      key(tree, '5').props.onPress();
    });
    expect(mockPinLock.unlockWithPin).toHaveBeenCalledWith('1345');
  });
});
