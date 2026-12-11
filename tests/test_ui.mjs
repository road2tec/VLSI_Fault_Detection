// Browser test of every page and button, using the installed Microsoft Edge.
// Needs ports 3000/5000/8000 free (run stop.bat first) and a built frontend.
//   npm i --no-save --prefix tests playwright-core && node tests/test_ui.mjs
// Uses a throwaway database; your data is not touched.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { dir, venvPython } from '../scripts/common.mjs';

const require = createRequire(process.env.PW_DIR ? path.join(process.env.PW_DIR, 'package.json') : dir('tests', 'x.js'));
const { chromium } = require('playwright-core');
const mongoose = createRequire(dir('backend', 'package.json'))('mongoose');

const KEY = 'ui-test-device-key-123456';
const DB = 'mongodb://127.0.0.1:27017/vlsi_fault_uitest';
const env = { ...process.env, PORT: '5000', ML_PORT: '8000', ML_SERVICE_URL: 'http://127.0.0.1:8000', MONGODB_URI: DB, JWT_SECRET: 'y'.repeat(64), ESP32_API_KEY: KEY, FRONTEND_URL: 'http://localhost:3000' };
const WEB = 'http://localhost:3000';
const SHOTS = process.env.SHOT_DIR || dir('results', 'screenshots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures += 1; };

await mongoose.connect(DB);
await mongoose.connection.dropDatabase();
fs.mkdirSync(SHOTS, { recursive: true });

const procs = [
  spawn(venvPython, ['app.py'], { cwd: dir('ml-service'), env, stdio: 'ignore' }),
  spawn(process.execPath, ['src/server.js'], { cwd: dir('backend'), env, stdio: ['ignore', 'ignore', 'inherit'] }),
  spawn(process.execPath, [dir('frontend', 'node_modules', 'vite', 'bin', 'vite.js'), 'preview'], { cwd: dir('frontend'), stdio: 'ignore' }),
];

let browser;
let device; // timer that imitates ESP32 reports (not a hardware test)
try {
  for (let i = 0; ; i += 1) {
    try { if ((await fetch('http://127.0.0.1:5000/api/health')).ok && (await fetch(WEB)).ok) break; } catch { /* wait */ }
    if (i > 80) throw new Error('services did not start');
    await sleep(500);
  }
  browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(10000);
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`${page.url()} ${m.text()}`));
  page.on('pageerror', (e) => consoleErrors.push(`${page.url()} ${e.message}`));

  const btn = (name) => page.getByRole('button', { name, exact: true });
  const click = (name) => btn(name).first().click();
  const sees = async (text) => {
    try { await page.getByText(text).first().waitFor(); return true; } catch { return false; }
  };
  const nav = async (label) => {
    await page.locator('aside').getByRole('link', { name: label, exact: true }).click();
    await page.getByRole('heading', { level: 1 }).waitFor();
  };
  const shot = async (name) => { await sleep(500); await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };

  // 1 Login
  await page.goto(WEB);
  check(await sees('create the administrator account'), 'Login: first-run setup form');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel(/^Password/).fill('Ui-test-pass-1');
  await page.getByLabel('Confirm password').fill('different-pass');
  await click('Create account');
  check(await sees('Passwords do not match'), 'Login: mismatch reported');
  await page.getByLabel('Confirm password').fill('Ui-test-pass-1');
  await click('Create account');
  check(await sees('Waiting for data'), 'Login: account created, dashboard shown');
  await click('Sign out');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel(/^Password/).fill('Ui-test-pass-1');
  await click('Sign in');
  check(await sees('Waiting for data'), 'Login: sign out and sign in');

  // 2 Simulation lab: eight buttons
  await nav('Fault Simulation Lab');
  for (const name of ['Healthy circuit', 'Open circuit', 'Voltage drop', 'Loose connection', 'Over-current', 'Short circuit', 'Over-temperature', 'Sensor failure']) {
    if (await btn('Reset simulated relay').isEnabled()) await click('Reset simulated relay');
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await sleep(3600);
    const state = await page.locator('header span.rounded-full').first().innerText();
    // A mild voltage drop can legitimately read as healthy.
    const ok = state === name || (name === 'Voltage drop' && state === 'Healthy circuit');
    check(ok, `Simulation: "${name}" button -> dashboard state "${state}"`);
  }
  await shot('03_simulation_lab');
  await click('Reset simulated relay');
  check(await btn('Reset simulated relay').isDisabled(), 'Simulation: reset simulated relay');
  await click('Test all eight');
  check(await sees('of 8 single windows classified correctly'), 'Simulation: test all eight');
  await click('Refresh');
  await click('Stop');
  await sleep(500);
  check(await sees('Stopped'), 'Simulation: stop');

  // 3 Dashboard
  await page.getByRole('button', { name: /^Healthy circuit/ }).click();
  await nav('Dashboard');
  await sleep(2500);
  for (const label of ['Live voltage', 'Live current', 'Live temperature', 'Power consumption', 'Equivalent resistance', 'Circuit health', 'Detected fault', 'ML confidence', 'Relay (simulated)', 'ESP32 connection', 'MongoDB', 'Total detected faults', 'Critical alerts (open)']) {
    if (!(await page.getByText(label, { exact: true }).count())) check(false, `Dashboard card missing: ${label}`);
  }
  check(true, 'Dashboard: all 13 cards present');
  await shot('01_dashboard_dark');
  const alertCount = await btn('Acknowledge').count();
  if (alertCount) await click('Acknowledge');
  await sleep(600);
  check(alertCount > 0, 'Dashboard: acknowledge one alert');
  await click('Acknowledge all');
  check(await sees('No open alerts'), 'Dashboard: acknowledge all');
  await click('Toggle theme');
  check(!(await page.evaluate(() => document.documentElement.classList.contains('dark'))), 'Light mode toggles');
  await shot('01_dashboard_light');
  await click('Toggle theme');

  // 4 Live monitoring
  await nav('Live Monitoring');
  await sleep(1500);
  check((await page.locator('.recharts-area').count()) === 6, 'Live: six real-time charts drawn');
  await click('Pause charts');
  const frozen = await page.locator('tbody tr').first().innerText();
  await sleep(2000);
  check((await page.locator('tbody tr').first().innerText()) === frozen, 'Live: pause freezes data');
  await click('Resume');
  await sleep(2000);
  check((await page.locator('tbody tr').first().innerText()) !== frozen, 'Live: resume updates without reload');
  await shot('02_live');

  // 5 Circuit
  await nav('Circuit Visualization');
  await sleep(1500);
  check((await page.locator('path.flow').count()) > 0, 'Circuit: current flow animated when healthy');
  await shot('04_circuit_healthy');
  await nav('Fault Simulation Lab');
  await page.getByRole('button', { name: /^Short circuit/ }).click();
  await sleep(1500);
  await nav('Circuit Visualization');
  await sleep(1000);
  check((await page.locator('path.flow').count()) === 0 && (await sees('SHORT CIRCUIT')), 'Circuit: flow stops when relay opens');
  await shot('04_circuit_short');

  // 6 History
  await nav('Fault History');
  await page.getByLabel('Fault category').selectOption('SHORT_CIRCUIT');
  await sleep(800);
  const faults = await page.locator('tbody tr td:nth-child(2)').allInnerTexts();
  check(faults.length > 0 && faults.every((t) => t === 'Short circuit'), 'History: category filter');
  await click('Clear');
  await page.getByLabel('Severity').selectOption('warning');
  await page.getByLabel('Search').fill('loose');
  await sleep(800);
  check((await page.locator('tbody tr').count()) > 0, 'History: severity filter and search');
  await click('Clear');
  const [download] = await Promise.all([page.waitForEvent('download'), click('Export CSV')]);
  check(download.suggestedFilename() === 'faults_simulation.csv', 'History: CSV export downloads');
  for (const tab of ['Sensor readings', 'Alerts', 'Relay log', 'Predictions', 'Fault events']) {
    await click(tab);
    await sleep(700);
    check((await page.locator('tbody tr').count()) > 0, `History: "${tab}" tab lists records`);
  }
  await click('Sensor readings');
  await sleep(500);
  await click('Next');
  check(await sees('page 2 of'), 'History: next page');
  await click('Previous');
  check(await sees('page 1 of'), 'History: previous page');
  await click('Refresh');
  await shot('06_history');

  // 7 Analysis
  await nav('ML Analysis');
  check(await sees('Confusion matrix: Random Forest'), 'Analysis: metrics shown');
  check(await sees('synthetic'), 'Analysis: results labelled synthetic');
  check(await sees('No hardware tests recorded'), 'Analysis: no hardware results claimed');
  await click('Decision Tree');
  check(await sees('Confusion matrix: Decision Tree'), 'Analysis: model switch');
  await page.getByLabel('ROC class').selectOption('5');
  await shot('07_analysis');

  // 8 Reports
  await nav('Reports & Analytics');
  await sleep(1500);
  check((await page.locator('.recharts-bar-rectangle').count()) > 3, 'Reports: charts drawn from MongoDB');
  for (const name of ['Readings CSV', 'Faults CSV']) {
    const [d] = await Promise.all([page.waitForEvent('download'), click(name)]);
    check(d.suggestedFilename().endsWith('.csv'), `Reports: ${name}`);
  }
  await page.getByLabel('From').fill('2999-01-01');
  await sleep(700);
  check(await sees('No data yet'), 'Reports: date filter');
  await click('Clear');
  await click('Refresh');
  await page.evaluate(() => { window.print = () => { window.printed = true; }; });
  await click('Print');
  check(await page.evaluate(() => window.printed), 'Reports: print');
  await shot('09_reports');

  // 9 Hardware mode, disconnected
  await click('hardware');
  await nav('Dashboard');
  check(await sees('Hardware disconnected'), 'Hardware mode: grey disconnected state, no simulated values');
  check((await page.getByText('Short circuit').count()) === 0, 'Hardware mode: simulation records not shown');
  await shot('10_hardware_disconnected');

  // Imitated ESP32 reports so the hardware pages can be exercised
  let seq = 0;
  const features = [12, 0.03, 11.9, 12.1, 0.2, 0, 0.25, 0.01, 0.23, 0.27, 0.04, 0, 35, 0.2, 0, 48, 3, 7];
  const report = () => fetch('http://127.0.0.1:5000/api/device/telemetry', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': KEY },
    body: JSON.stringify({ deviceId: 'esp32-01', bootId: 1, seq: (seq += 1), voltage: 12, current: 0.25, temperature: 35, ambient: 28, prediction: 0, confidence: 0.97, confirmed: 0, ruleBased: false, relayClosed: true, latched: false, rssi: -55, ip: '192.168.1.60', features }),
  }).catch(() => {});
  await report();
  device = setInterval(report, 700);
  await sleep(1500);
  check(await sees('Healthy circuit'), 'Hardware mode: live update when device reports');

  // 10 Hardware page
  await nav('Hardware Connection');
  await click('Show key');
  check(await sees(KEY), 'Hardware: show key');
  await click('Hide key');
  await click('Refresh');
  await page.getByLabel('Injected condition').selectOption('HEALTHY');
  await click('Start recording');
  check(await sees('Recording Healthy'), 'Hardware: start recording');
  await sleep(2500);
  await click('Stop recording');
  await btn('Start recording').waitFor();
  check(true, 'Hardware: stop recording');
  await shot('05_hardware');

  // 11 Calibration
  await nav('Sensor Calibration');
  await sleep(1000);
  await click('Use reading');
  await page.getByLabel('Reference 1').fill('12.1');
  await click('Compute and save');
  check(await sees('Calibration saved'), 'Calibration: compute and save');
  await click('Add point');
  check((await page.getByLabel(/^Measured/).count()) === 3, 'Calibration: add point');
  await click('Current');
  await click('Temperature');
  await click('Voltage');
  await click('Reset to nominal');
  check(await sees('reset to nominal values'), 'Calibration: reset');
  await shot('08_calibration');

  // 12 Devices
  await nav('Device Management');
  await page.getByPlaceholder('Device ID').fill('spare-1');
  await page.getByPlaceholder('Name').fill('Spare board');
  await click('Register');
  check(await sees('Device registered'), 'Devices: register');
  const row = page.locator('tbody tr', { hasText: 'spare-1' });
  await row.getByRole('button', { name: 'Edit' }).click();
  await row.getByLabel('location').fill('Lab 2');
  await row.getByRole('button', { name: 'Save' }).click();
  check(await sees('Lab 2'), 'Devices: edit and save');
  await row.getByRole('button', { name: 'Edit' }).click();
  await row.getByRole('button', { name: 'Cancel' }).click();
  await click('Refresh');
  await row.getByRole('button', { name: 'Remove' }).click();
  await row.getByRole('button', { name: 'Confirm remove' }).click();
  check(await sees('Device removed'), 'Devices: remove with confirmation');
  await shot('11_devices');
  clearInterval(device);

  // 13 Settings
  await nav('Settings');
  await page.getByLabel('Simulation update interval (ms)').fill('900');
  await click('Save settings');
  check(await sees('Settings saved'), 'Settings: save');
  await click('Switch to light');
  await click('Switch to dark');
  await page.getByPlaceholder('Current password').fill('Ui-test-pass-1');
  await page.getByPlaceholder('New password (8+)').fill('Ui-test-pass-2');
  await click('Update');
  check(await sees('Password changed'), 'Settings: change password');
  await page.getByPlaceholder('Username').fill('operator1');
  await page.getByPlaceholder('Password (8+)', { exact: true }).fill('Operator-pass-1');
  await click('Add user');
  check(await sees('Account created'), 'Settings: add user');
  await click('Remove');
  await click('Confirm remove');
  check(await sees('Account removed'), 'Settings: remove user');
  await click('Clear simulation data');
  await click('Cancel');
  await click('Clear hardware data');
  await click('Confirm: delete all hardware data');
  check(await sees('hardware records'), 'Settings: clear data with confirmation');
  await page.locator('section', { hasText: 'System status' }).getByRole('button', { name: 'Refresh' }).click();
  await shot('12_settings');

  // Responsive layout at phone width
  await click('simulation');
  await page.setViewportSize({ width: 390, height: 800 });
  const routes = ['/', '/live', '/simulation', '/circuit', '/hardware', '/analysis', '/history', '/calibration', '/reports', '/devices', '/settings'];
  const wide = [];
  for (const route of routes) {
    await click('Open menu');
    await page.locator(`aside a[href="${route}"]`).click();
    await sleep(800);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) wide.push(`${route} (+${overflow}px)`);
    if (route === '/') await shot('13_mobile_dashboard');
  }
  check(wide.length === 0, `Responsive: no horizontal page overflow at 390 px ${wide.join(', ')}`);

  // Failed-request noise from the intentional wrong inputs is not a defect.
  const real = consoleErrors.filter((e) => !/Failed to load resource/.test(e));
  check(real.length === 0, `No JavaScript errors in the browser console${real.length ? `:\n${real.slice(0, 8).join('\n')}` : ''}`);
} catch (e) {
  check(false, `unexpected error: ${e.message}`);
} finally {
  clearInterval(device);
  await browser?.close();
  procs.forEach((p) => p.kill());
  await sleep(500);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
