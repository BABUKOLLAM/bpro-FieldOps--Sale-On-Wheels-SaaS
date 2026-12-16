import { LogBox } from 'react-native';

/**
 * E2E Metro only (VANSALES_E2E=1, see metro.config.js).
 *
 * In debug builds LogBox draws a warning toast along the bottom of the
 * screen, and a tap that lands on it opens the full-screen log inspector
 * instead of reaching the app. On 2026-12-14 (run 49402484088) the app lost
 * its HMR socket to Metro, LogBox showed "Cannot connect to Metro", the
 * flow's "Skip signature" tap (a bottom-of-screen button) opened the
 * inspector, and the next step failed with "Element not found: Collect
 * Payment". Any console.warn can do the same — e.g. PinLock's fallback
 * warning — so silence LogBox entirely for the E2E run. Warnings are still
 * written to the console; only the on-screen overlay is off.
 */
LogBox.ignoreAllLogs(true);

export {};
