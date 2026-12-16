/**
 * Hook for E2E-only changes to React Native's dev overlays. Normal builds
 * resolve this empty module; CI's E2E Metro (VANSALES_E2E=1, see
 * metro.config.js) resolves devOverlays.e2e.ts instead.
 */
export {};
