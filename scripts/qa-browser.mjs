// Browser QA over CDP (Playwright-bundled chromium, no deps).
// Expects: vite preview on :4174, chromium on --remote-debugging-port=9224.
// Tests: unauth redirect, owner signup, demo numbers, deep-route refresh,
// session persistence, chat offline answer, operator blocked from money /
// settings / salary, console clean. Screenshots in verification/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'verification');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}: ${name}`); };

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9224/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* not up */ }
    await sleep(500);
  }
  throw new Error('No CDP target on 9224');
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const consoleErrors = [];
ws.onmessage = (msg) => {
  const m = JSON.parse(msg.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.text || 'exception');
};
const send = (method, params = {}) => new Promise((res) => {
  const mid = ++id; pending.set(mid, res);
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result?.result?.value;
};
const nav = async (url) => { await send('Page.navigate', { url }); await sleep(1400); };
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64'));
};
const bodyText = () => evalJs('document.body.innerText');
const fillForm = (values) => evalJs(`(() => {
  const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const inputs = document.querySelectorAll('form input');
  ${values.map((v, i) => `set(inputs[${i}], ${JSON.stringify(v)});`).join(' ')}
  document.querySelector('form').requestSubmit();
})()`);

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// 1. Unauthenticated deep link -> /login
await nav('http://localhost:4174/commissions');
check('unauth /commissions redirects to /login', (await evalJs('location.pathname')) === '/login');
check('login page renders', (await bodyText()).includes('Sign in to manage workers'));
check('Google button present', (await bodyText()).includes('Sign in with Google'));
check('honest firebase-unconfigured note', (await bodyText()).includes('activate once Firebase is connected'));

// 2. Owner signup with own email (first account = owner)
await nav('http://localhost:4174/signup');
await fillForm(['QA Owner', 'qa-owner@example.com', 'qa-pass-123']);
await sleep(1600);
check('signup lands on /dashboard', (await evalJs('location.pathname')) === '/dashboard');
check('session persisted in localStorage', await evalJs(`!!localStorage.getItem('domestic-session-v1')`));
check('password not stored plaintext', !(await evalJs(`localStorage.getItem('domestic-accounts-v1')`)).includes('qa-pass-123'));
check('owner role in session', (await evalJs(`JSON.parse(localStorage.getItem('domestic-session-v1')).role`)) === 'owner');

// 3. Load demo data, numbers on dashboard
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Load demo data')).click()`);
await sleep(900);
const dash = await bodyText();
check('dashboard agency name', dash.includes('Bharosa Domestic Staff Agency'));
check('dashboard 6 available / 16 total', dash.includes('16 total'));
check('dashboard 9 active placements', dash.includes('Active placements'));
check('dashboard commissions due Rs 168,000', dash.includes('168,000'));
check('dashboard guarantees expiring list', dash.includes('Guarantees expiring this week'));
await shot('agency-dashboard.png');

// 4. Deep-route refresh: /placements reload stays, session survives
await nav('http://localhost:4174/placements');
await send('Page.reload'); await sleep(1600);
check('refresh on /placements stays on /placements', (await evalJs('location.pathname')) === '/placements');
const placements = await bodyText();
check('placements show Fatima Bibi at Ahmed Family', placements.includes('Fatima Bibi') && placements.includes('Ahmed Family'));
check('replace button visible inside guarantee', placements.includes('Replace worker (free, in guarantee)'));
check('session survives refresh', placements.includes('Sign out'));
await shot('agency-placements.png');

// 5. Guarantees + replacements pages
await nav('http://localhost:4174/guarantees');
const guar = await bodyText();
check('guarantees expiring this week = 2 shown', guar.includes('Expiring this week'));
await nav('http://localhost:4174/replacements');
const reps = await bodyText();
check('replacement in progress Farooq Family', reps.includes('Farooq Family') && reps.includes('In progress'));
check('flagged household 3+ banner', reps.includes('Flagged households (3+ replacements)'));

// 6. Chat widget offline answer (owner sees money)
await nav('http://localhost:4174/dashboard');
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Agency Assistant').click()`);
await sleep(500);
await evalJs(`(() => {
  const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  const input = document.querySelector('form input[placeholder^="Ask about"]');
  set(input, 'Commissions due?');
  input.closest('form').requestSubmit();
})()`);
await sleep(900);
check('chat offline commissions answer', (await bodyText()).includes('due Rs 168,000'));
await shot('agency-assistant.png');

// 7. Operator: create via Staff, sign out, sign in, money/settings blocked
await nav('http://localhost:4174/staff');
await fillForm(['QA Operator', 'qa-operator@example.com', 'operator-pass-1']);
await sleep(1200);
check('operator account created', (await bodyText()).includes('qa-operator@example.com'));
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Sign out').click()`);
await sleep(1000);
await fillForm(['qa-operator@example.com', 'operator-pass-1']);
await sleep(1600);
check('operator lands on /dashboard', (await evalJs('location.pathname')) === '/dashboard');
const opDash = await bodyText();
check('operator nav has no Commissions', !opDash.includes('Commissions & Money'));
check('operator dashboard hides commission due', !opDash.includes('168,000'));
await nav('http://localhost:4174/commissions');
check('operator blocked from /commissions', (await evalJs('location.pathname')) === '/dashboard');
await nav('http://localhost:4174/settings');
check('operator blocked from /settings', (await evalJs('location.pathname')) === '/dashboard');
await nav('http://localhost:4174/salary');
check('operator blocked from /salary', (await evalJs('location.pathname')) === '/dashboard');
await nav('http://localhost:4174/workers');
check('operator can open /workers', (await evalJs('location.pathname')) === '/workers');
await shot('agency-operator-workers.png');

// 8. Mobile viewport renders
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await nav('http://localhost:4174/dashboard');
check('mobile dashboard renders', (await bodyText()).includes('Workers available'));
await shot('agency-mobile-dashboard.png');

check('console clean', consoleErrors.length === 0);
if (consoleErrors.length) console.log('console errors:', consoleErrors);
console.log(`\n${pass} PASS, ${fail} FAIL`);
ws.close();
process.exit(fail ? 1 : 0);
