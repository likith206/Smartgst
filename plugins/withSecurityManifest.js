const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

/**
 * Hardens generated AndroidManifest.xml via Expo CNG:
 * - Disables ADB/cloud backup of local SQLite databases (android:allowBackup="false")
 * - Disables cleartext HTTP traffic (android:usesCleartextTraffic="false")
 */
module.exports = function withSecurityManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    AndroidConfig.Manifest.ensureToolsAvailable(manifest);
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    app.$['android:allowBackup'] = 'false';
    app.$['android:usesCleartextTraffic'] = 'false';

    const existingReplace = app.$['tools:replace']
      ? String(app.$['tools:replace'])
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    if (!existingReplace.includes('android:allowBackup')) {
      existingReplace.push('android:allowBackup');
    }
    app.$['tools:replace'] = existingReplace.join(',');
    return cfg;
  });
};
