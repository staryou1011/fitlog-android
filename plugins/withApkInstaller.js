const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const permissions = [
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
];

module.exports = function withApkInstaller(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    // User-entered LAN IPs cannot be enumerated at build time. The feed service
    // limits direct HTTP endpoints to local addresses and uses platform TLS for HTTPS.
    AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults).$['android:usesCleartextTraffic'] = 'true';
    const declared = manifest['uses-permission'] ??= [];
    const declaredNames = new Set(declared.map((permission) => permission.$['android:name']));
    for (const name of permissions) {
      if (!declaredNames.has(name)) declared.push({ $: { 'android:name': name } });
    }

    // Expo SDK 52 merges its FileProvider subclass at ${applicationId}.FileSystemFileProvider.
    // Its file_system_provider_paths already exposes the cache via getContentUriAsync.
    return config;
  });
};
