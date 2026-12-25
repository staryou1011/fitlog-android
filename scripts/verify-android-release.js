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
if (app.version !== '1.0.0' || app.android?.versionCode !== 5 || app.android?.package !== 'com.staryou1011.fitlog') {
  throw new Error('app.json Android identity does not match v1.0.0');
}
for (const [pattern, label] of checks) if (!pattern.test(gradle)) throw new Error(`Android static check failed: ${label}`);
if (process.argv.includes('--require-release-signing')) {
  if (!/buildTypes\.release\.signingConfig\s*=\s*signingConfigs\.release/.test(gradle)) throw new Error('release signingConfig is not signingConfigs.release');
  if (!/signingConfigs\s*\{[\s\S]*release\s*\{/.test(gradle)) throw new Error('release signing config block missing');
  if (!fs.existsSync(path.join(root, 'android', 'app', 'fitlog-release.keystore'))) throw new Error('fitlog-release.keystore missing');
}
console.log('Android identity and signing configuration static checks passed');
