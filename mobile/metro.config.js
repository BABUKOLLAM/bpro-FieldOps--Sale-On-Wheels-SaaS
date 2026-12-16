const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const defaultConfig = getDefaultConfig(__dirname);

/**
 * VANSALES_E2E=1 is set only where CI starts Metro for the Maestro run
 * (.github/workflows/mobile-ios-ci.yml). It makes Metro prefer a
 * `name.e2e.ts` / `name.e2e.tsx` file over the plain `name.ts` beside it —
 * see src/devOverlays.e2e.ts. Local dev, Jest, tsc and release bundles never
 * set it, so they always get the plain file.
 */
const e2eConfig =
  process.env.VANSALES_E2E === '1'
    ? {
        resolver: {
          sourceExts: [
            'e2e.ts',
            'e2e.tsx',
            ...defaultConfig.resolver.sourceExts,
          ],
        },
      }
    : {};

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 */
const config = {};

module.exports = mergeConfig(defaultConfig, e2eConfig, config);
