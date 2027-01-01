const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
if (!fs.existsSync(gradlePath)) throw new Error('android/app/build.gradle 不存在，请先运行 expo prebuild --platform android --clean');
const gradle = fs.readFileSync(gradlePath, 'utf8');
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const expectedVersion = escapeRegExp(app.version);
const expectedVersionCode = Number(app.android?.versionCode);
const checks = [
  [/namespace\s+['"]com\.staryou1011\.fitlog['"]/, 'namespace'],
  [/applicationId\s+['"]com\.staryou1011\.fitlog['"]/, 'applicationId'],
  [new RegExp(`versionCode\\s+${expectedVersionCode}\\b`), `versionCode ${app.android?.versionCode}`],
  [new RegExp(`versionName\\s+["']${expectedVersion}["']`), `versionName ${app.version}`],
];
if (app.version !== '1.1.2' || app.android?.versionCode !== 9 || app.android?.package !== 'com.staryou1011.fitlog') {
  throw new Error('app.json Android identity does not match v1.1.2');
}
for (const [pattern, label] of checks) if (!pattern.test(gradle)) throw new Error(`Android static check failed: ${label}`);
const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
const stepsManifest = fs.readFileSync(path.join(root, 'modules/fitlog-steps/android/src/main/AndroidManifest.xml'), 'utf8');
for (const name of ['android.permission.health.READ_STEPS', 'android.permission.ACTIVITY_RECOGNITION']) {
  if (!manifest.includes(`android:name="${name}"`)) throw new Error(`Missing Android permission: ${name}`);
}
if (/android\.permission\.(?:ACCESS_(?:FINE|COARSE|BACKGROUND)_LOCATION|health\.(?!READ_STEPS"))/.test(manifest + stepsManifest)) {
  throw new Error('Unexpected Android health or location permission');
}
for (const declaration of ['android.permission.START_VIEW_PERMISSION_USAGE', 'android.intent.action.VIEW_PERMISSION_USAGE', 'android.intent.category.HEALTH_PERMISSIONS']) {
  if (!stepsManifest.includes(declaration)) throw new Error(`Missing Health Connect privacy declaration: ${declaration}`);
}
const workflow = fs.readFileSync(path.join(root, '.github/workflows/android-apk-release.yml'), 'utf8');
for (const requirement of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) {
  if (!workflow.includes(`secrets.${requirement}`)) throw new Error(`Missing release signing reference: ${requirement}`);
}
if (!/buildTypes\.release\.signingConfig = signingConfigs\.release[\s\S]*verify-android-release\.js --require-release-signing[\s\S]*gradlew assembleRelease[\s\S]*verify-apk-signature\.js/.test(workflow)) {
  throw new Error('Missing release signing or APK verification stage');
}
if (process.argv.includes('--require-release-signing')) {
  if (!/buildTypes\.release\.signingConfig\s*=\s*signingConfigs\.release/.test(gradle)) throw new Error('release signingConfig is not signingConfigs.release');
  if (!/signingConfigs\s*\{[\s\S]*release\s*\{/.test(gradle)) throw new Error('release signing config block missing');
  if (!fs.existsSync(path.join(root, 'android', 'app', 'fitlog-release.keystore'))) throw new Error('fitlog-release.keystore missing');
}
console.log('Android identity and signing configuration static checks passed');
