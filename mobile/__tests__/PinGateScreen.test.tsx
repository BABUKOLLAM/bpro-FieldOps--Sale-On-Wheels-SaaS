jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockSetPin = jest.fn();
jest.mock('../src/auth/PinLock', () => ({
  usePinLock: () => ({
    hasPinSet: false,
    initError: false,
    retryInit: jest.fn(),
    pinProtected: false,
    setPin: mockSetPin,
    unlockWithPin: jest.fn(),
    unlockWithBiometrics: jest.fn(),
    biometryType: null,
  }),
}));

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import PinGateScreen from '../src/screens/auth/PinGateScreen';
import { LanguageProvider } from '../src/i18n/LanguageContext';
import { dictionaries } from '../src/i18n/locales';
import { KeychainTimeoutError } from '../src/auth/keychainSafe';

const en = dictionaries.en.pinGate;

async function renderScreen() {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <LanguageProvider>
        <PinGateScreen />
      </LanguageProvider>
    );
  });
  return tree;
}

async function enterPin(tree: renderer.ReactTestRenderer, pin: string) {
  for (const digit of pin) {
    const key = tree.root
      .findAllByType(TouchableOpacity)
      .find((k) =>
        k.findAllByType(Text).some((t) => t.props.children === digit)
      );
    await act(async () => {
      key!.props.onPress();
    });
  }
}

function shownText(tree: renderer.ReactTestRenderer) {
  return tree.root.findAllByType(Text).map((t) => t.props.children);
}

beforeEach(() => mockSetPin.mockReset());

it('tells the user to restart the app when saving the PIN times out', async () => {
  mockSetPin.mockRejectedValue(
    new KeychainTimeoutError('PinLock.setPin protected write', 10000)
  );
  const tree = await renderScreen();

  await enterPin(tree, '1234');
  await enterPin(tree, '1234');

  expect(mockSetPin).toHaveBeenCalledWith('1234');
  expect(shownText(tree)).toContain(en.storageNotResponding);
  expect(shownText(tree)).toContain(en.setupTitle);
});

it('keeps the generic message for other save failures', async () => {
  mockSetPin.mockRejectedValue(new Error('something else'));
  const tree = await renderScreen();

  await enterPin(tree, '1234');
  await enterPin(tree, '1234');

  expect(shownText(tree)).toContain(en.genericError);
  expect(shownText(tree)).not.toContain(en.storageNotResponding);
});
