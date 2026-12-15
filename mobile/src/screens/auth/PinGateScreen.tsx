import React, { useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { usePinLock } from '../../auth/PinLock';
import { useTranslation } from '../../i18n/LanguageContext';
import { colors } from '../../theme/colors';
import { Icon } from '../../components/IconChip';

// Sentinel for the backspace key (drawn as the Lucide `delete` icon).
const BACKSPACE = 'backspace';

const PIN_LENGTH = 4;

/** Large-touch-target PIN pad — no typing, per the BRD's minimal-training
 * UI requirement. Doubles as setup (first run) and unlock (every
 * subsequent cold start), gating both app access and JWT retrieval.
 * Biometric unlock (offered below the pad once a PIN exists) is a
 * convenience layered on the same underlying secret — see auth/PinLock. */
export default function PinGateScreen() {
  const { t } = useTranslation();
  const {
    hasPinSet,
    initError,
    retryInit,
    pinProtected,
    setPin,
    unlockWithPin,
    unlockWithBiometrics,
    biometryType,
  } = usePinLock();
  const [entry, setEntryState] = useState('');
  const [confirmStage, setConfirmStageState] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Taps can land faster than the screen re-renders (slow phones, quick
  // fingers, UI automation), so the handlers read the live values from
  // refs, not from the render they were created in. Building the next
  // entry from a stale `entry` lost digits: two taps before a re-render
  // both appended to the same old value (iOS CI run 49558851032 was left
  // on "Confirm your PIN" with 2 of 4 dots after four taps).
  const entryRef = useRef('');
  const confirmStageRef = useRef(false);
  const firstEntryRef = useRef('');

  function setEntry(value: string) {
    entryRef.current = value;
    setEntryState(value);
  }

  function setConfirmStage(value: boolean) {
    confirmStageRef.current = value;
    setConfirmStageState(value);
  }

  function resetPinSetup() {
    setConfirmStage(false);
    firstEntryRef.current = '';
    setEntry('');
  }

  function handleBackspace() {
    // A full entry is being checked or saved; leave it alone until the
    // result clears it.
    if (entryRef.current.length >= PIN_LENGTH) {
      return;
    }
    setEntry(entryRef.current.slice(0, -1));
  }

  async function handleDigit(digit: string) {
    // Same while a full entry is in flight: ignore extra taps instead of
    // submitting the same four digits again.
    if (entryRef.current.length >= PIN_LENGTH) {
      return;
    }
    const next = entryRef.current + digit;
    setEntry(next);
    if (next.length !== PIN_LENGTH) {
      return;
    }

    try {
      if (!hasPinSet) {
        if (!confirmStageRef.current) {
          firstEntryRef.current = next;
          setConfirmStage(true);
          setEntry('');
        } else if (next === firstEntryRef.current) {
          await setPin(next);
        } else {
          setError(t.pinGate.pinMismatch);
          resetPinSetup();
        }
      } else {
        const ok = await unlockWithPin(next);
        if (!ok) {
          setError(t.pinGate.incorrectPin);
          setEntry('');
        }
      }
    } catch {
      setError(t.pinGate.genericError);
      resetPinSetup();
    }
  }

  // A Keychain read failure isn't the same as "no PIN configured" — see
  // PinLock.tsx's loadPinState. Never fall through to the setup pad on
  // this: that would let a transient error be "fixed" by silently
  // overwriting a PIN that may already exist.
  if (initError) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>{t.pinGate.errorTitle}</Text>
        <Text style={styles.error}>{t.pinGate.errorBody}</Text>
        <TouchableOpacity style={styles.biometricButton} onPress={retryInit}>
          <Text style={styles.biometricText}>{t.pinGate.retry}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const title = !hasPinSet
    ? confirmStage
      ? t.pinGate.confirmTitle
      : t.pinGate.setupTitle
    : t.pinGate.unlockTitle;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      {error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.dots}>
        {Array.from({ length: PIN_LENGTH }).map((_, i) => (
          <View
            key={i}
            style={[styles.dot, i < entry.length && styles.dotFilled]}
          />
        ))}
      </View>

      <View style={styles.pad}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', BACKSPACE].map(
          (key, i) => (
            <TouchableOpacity
              key={i}
              style={styles.key}
              disabled={key === ''}
              accessibilityLabel={
                key === BACKSPACE ? t.pinGate.deleteDigit : undefined
              }
              onPress={() =>
                key === BACKSPACE ? handleBackspace() : key && handleDigit(key)
              }
            >
              {key === BACKSPACE ? (
                <Icon name="backspace" size={26} color={colors.textPrimary} />
              ) : (
                <Text style={styles.keyText}>{key}</Text>
              )}
            </TouchableOpacity>
          )
        )}
      </View>

      {hasPinSet && pinProtected && biometryType && (
        <TouchableOpacity
          style={styles.biometricButton}
          onPress={unlockWithBiometrics}
        >
          <Text style={styles.biometricText}>
            {t.pinGate.useBiometricPrefix} {biometryType}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '600',
    marginBottom: 24,
  },
  error: { color: colors.danger, marginBottom: 12 },
  dots: { flexDirection: 'row', marginBottom: 32 },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    marginHorizontal: 8,
  },
  dotFilled: { backgroundColor: colors.primary, borderColor: colors.primary },
  pad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 280,
    justifyContent: 'center',
  },
  key: {
    width: 80,
    height: 80,
    justifyContent: 'center',
    alignItems: 'center',
    margin: 6,
    borderRadius: 40,
    backgroundColor: colors.surface,
  },
  keyText: { color: colors.textPrimary, fontSize: 26, fontWeight: '500' },
  biometricButton: { marginTop: 24 },
  biometricText: { color: colors.primary, fontSize: 16, fontWeight: '600' },
});
