const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const apk = process.argv[2];
if (!apk || !fs.existsSync(apk)) throw new Error(`APK not found: ${apk || '<missing>'}`);
const androidHome = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!androidHome) throw new Error('ANDROID_HOME or ANDROID_SDK_ROOT is required');
const buildTools = path.join(androidHome, 'build-tools');
const versions = fs.readdirSync(buildTools).sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }));
if (!versions.length) throw new Error('Android build-tools not found');
const executable = process.platform === 'win32' ? 'apksigner.bat' : 'apksigner';
const signer = path.join(buildTools, versions.at(-1), executable);
const output = cp.execFileSync(signer, ['verify', '--print-certs', apk], { encoding: 'utf8' });
const expected = (process.env.FITLOG_V2_CERT_SHA256 || 'DB:51:C0:93:BC:6D:9C:AE:A3:54:99:6B:46:73:0E:C6:A7:68:5E:1E:E3:5F:46:E0:28:47:E5:17:C6:F8:F2:D5').replace(/[^a-f0-9]/gi, '').toUpperCase();
const actual = (output.match(/SHA-256 digest:\s*([0-9A-F:]+)/i) || [])[1]?.replace(/[^a-f0-9]/gi, '').toUpperCase();
if (!actual || actual !== expected) throw new Error(`APK signing certificate mismatch. Expected ${expected}, got ${actual || '<missing>'}`);
console.log('APK signature matches the configured v2 certificate');
