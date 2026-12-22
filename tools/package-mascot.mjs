import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stage = path.join(root, 'build-mascot');
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });

for (const f of ['main.cjs', 'imessage.cjs', 'applemail.cjs', 'applenotes.cjs', 'preload.cjs', 'index.html', 'mascot.js', 'brok.png', 'ptt-tap', 'flow-insert', 'keytap.node', 'brokkit.node', 'appwindow.cjs', 'windowpreload.cjs', 'hands.cjs', 'bar.html', 'barpreload.cjs', 'stage.html', 'stage.js', 'stage.css', 'stagepreload.cjs', 'day.js', 'day.css', 'work.js', 'work.css', 'meet.js', 'meet.css', 'calls.cjs', 'anywhere.cjs', 'anywhere.html', 'anywherepreload.cjs']) {
  fs.copyFileSync(path.join(root, 'mascot', f), path.join(stage, f));
}
fs.chmodSync(path.join(stage, 'ptt-tap'), 0o755);
fs.chmodSync(path.join(stage, 'flow-insert'), 0o755);
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: 'brok-mascot', version: '1.0.0', productName: 'Brok', main: 'main.cjs' }, null, 2));

const be = (await import('./stage-backend.mjs')).stageBackend(root);

const pk = ['node_modules', 'shell/node_modules'].map(d => path.join(root, d, '@electron/packager/dist/index.js')).find(f => fs.existsSync(f));
if (!pk) throw new Error('Run npm install in the Brok folder first');
const { packager } = await import(pk);
const out = path.join(root, 'dist.noindex');
fs.rmSync(path.join(out, 'Brok-darwin-arm64'), { recursive: true, force: true });
const [appPath] = await packager({
  dir: stage, name: 'Brok', executableName: 'Brok', out, overwrite: true,
  electronVersion: '43.8.9', platform: 'darwin', arch: process.arch, asar: false, prune: false,
  icon: path.join(root, 'vendor/icon.icns'), appBundleId: 'local.brok.mascot', extraResource: [be], derefSymlinks: true, appCategoryType: 'public.app-category.productivity',
  extendInfo: {
    LSUIElement: true,
    NSMicrophoneUsageDescription: 'Brok uses the microphone so you can talk to it.',
    NSAudioCaptureUsageDescription: 'Brok listens to the sound of a call when you ask it to take meeting notes.',
    NSCalendarsFullAccessUsageDescription: 'Brok reads and adds events when you ask your Bots about your calendar.',
    NSCalendarsUsageDescription: 'Brok reads and adds events when you ask your Bots about your calendar.',
    NSRemindersFullAccessUsageDescription: 'Brok reads, adds and ticks off reminders when you ask your Bots.',
    NSRemindersUsageDescription: 'Brok reads, adds and ticks off reminders when you ask your Bots.',
    NSContactsUsageDescription: 'Brok looks up people in your contacts when you ask your Bots.',
    NSAppleEventsUsageDescription: 'Brok uses Notes and Mail when you ask your Bots to.',
  },
});
const final = path.join(out, 'Brok.app');
fs.rmSync(final, { recursive: true, force: true });
fs.renameSync(path.join(appPath, 'Brok.app'), final);
fs.rmSync(appPath, { recursive: true, force: true });
const { execSync } = await import('node:child_process');
const kc = path.join(root, 'build/brok-signing.keychain-db');
const IDENT = 'Brok Local Signing';
function sign(target, deep = false) {
  execSync(`codesign --force ${deep ? '--deep ' : ''}--keychain "${kc}" --sign "${IDENT}" "${target}"`, { stdio: 'inherit' });
}
if (fs.existsSync(kc)) {
  const pass = process.env.BROK_KEYCHAIN_PASS || fs.readFileSync(path.join(root, 'build/keychain.pass'), 'utf8').trim();
  execSync(`security unlock-keychain -p "${pass}" "${kc}"`, { stdio: 'inherit' });
  const res = path.join(final, 'Contents/Resources/app');
  for (const b of ['keytap.node', 'brokkit.node']) execSync(`strip -S -x "${path.join(res, b)}"`, { stdio: ['ignore', 'inherit', 'ignore'] });
  for (const b of ['ptt-tap', 'flow-insert', 'keytap.node', 'brokkit.node']) sign(path.join(res, b));
  // Deep-sign so the nested Electron frameworks and helper apps are validly signed too. Without this the
  // bundle fails deep validation, so TCC cannot validate the running process and Accessibility grants never
  // take effect (the toggle shows on but AXIsProcessTrusted stays false). The verify below gates bad builds.
  sign(final, true);
  execSync(`codesign --verify --deep --strict --verbose=2 "${final}"`, { stdio: 'inherit' });
  console.log('packaged + deep-signed (verified)', final);
} else {
  execSync(`codesign --force --deep --sign - "${final}"`, { stdio: 'inherit' });
  console.log('packaged (adhoc, no stable keychain)', final);
}
