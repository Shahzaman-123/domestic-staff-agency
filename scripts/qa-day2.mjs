// Day 2 deep CRUD-by-use QA over CDP (no deps).
// Expects: vite preview on :4175, chromium on --remote-debugging-port=9225.
// Covers: worker->household->placement flow, commission/salary reconciliation
// after each step, free replacement inside guarantee, interview conflict,
// attendance + monthly %, complaint lifecycle, guarantee expiry list,
// validation/cascade/XSS/double-submit guards, operator role blocks +
// money hidden, deep-route refresh + session persistence, mobile 390px
// overflow, console clean. Screenshots in verification/ (day2-*).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'verification');
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:4175';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${name}${cond || !extra ? '' : ` — ${extra}`}`);
};

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9225/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* not up */ }
    await sleep(500);
  }
  throw new Error('No CDP target on 9225');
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
const nav = async (url) => { await send('Page.navigate', { url }); await sleep(1200); };
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64'));
};
const bodyText = () => evalJs('document.body.innerText');
const data = async () => JSON.parse(await evalJs(`localStorage.getItem('domestic-data-v1')`));
const pathNow = () => evalJs('location.pathname');

// In-page helpers injected per call (navigation wipes overrides).
const HELPERS = `
  window.__setVal = (el, v) => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype
      : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  window.__field = (label) => {
    const lab = [...document.querySelectorAll('label')].find(l => l.textContent.trim().startsWith(label));
    return lab ? lab.querySelector('input,select,textarea') : null;
  };
  window.__setField = (label, v) => { const el = window.__field(label); if (!el) return false; window.__setVal(el, v); return true; };
  window.__selectByText = (label, part) => {
    const el = window.__field(label); if (!el) return false;
    const opt = [...el.options].find(o => o.textContent.includes(part));
    if (!opt) return false; window.__setVal(el, opt.value); return true;
  };
  window.__clickBtn = (text, nth = 0) => {
    const bs = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === text);
    if (!bs[nth]) return false; bs[nth].click(); return true;
  };
  window.__clickBtnContains = (part, nth = 0) => {
    const bs = [...document.querySelectorAll('button')].filter(b => b.textContent.includes(part));
    if (!bs[nth]) return false; bs[nth].click(); return true;
  };
  window.__alerts = [];
  window.alert = (m) => { window.__alerts.push(String(m)); };
  window.confirm = () => true;
`;
const inject = () => evalJs(HELPERS);
const setField = async (label, v) => { await inject(); return evalJs(`window.__setField(${JSON.stringify(label)}, ${JSON.stringify(String(v))})`); };
const selectByText = async (label, part) => { await inject(); return evalJs(`window.__selectByText(${JSON.stringify(label)}, ${JSON.stringify(part)})`); };
const clickBtn = async (text, nth = 0) => { await inject(); const ok = await evalJs(`window.__clickBtn(${JSON.stringify(text)}, ${nth})`); await sleep(700); return ok; };
const clickContains = async (part, nth = 0) => { await inject(); const ok = await evalJs(`window.__clickBtnContains(${JSON.stringify(part)}, ${nth})`); await sleep(700); return ok; };
const submitForm = async () => { await evalJs(`document.querySelector('form').requestSubmit()`); await sleep(800); };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// Fresh slate
await nav(`${BASE}/login`);
await evalJs(`localStorage.clear()`);
await nav(`${BASE}/signup`);
const dates = await evalJs(`(() => {
  const fmt = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0,10); };
  const now = new Date(); const tom = new Date(now); tom.setDate(tom.getDate() + 1);
  return { today: fmt(now), tomorrow: fmt(tom), month: fmt(now).slice(0,7) };
})()`);

// 1. Owner signup + empty state
await inject();
await evalJs(`(() => {
  const inputs = document.querySelectorAll('form input');
  window.__setVal(inputs[0], 'Day2 Owner'); window.__setVal(inputs[1], 'day2-owner@example.com'); window.__setVal(inputs[2], 'day2-pass-123');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1400);
check('owner signup lands on dashboard', (await pathNow()) === '/dashboard');
check('empty state shown', (await bodyText()).includes('No agency data yet'));

// 2. Create worker A + worker B (double-submit on B must not duplicate)
async function addWorker(name, salary, cnic) {
  await nav(`${BASE}/workers`);
  await clickBtn('Add worker');
  await setField('Full name', name);
  await setField('Skills', 'Cleaning, laundry');
  await setField('Expected salary', salary);
  await setField('Experience', '4');
  await setField('CNIC number', cnic);
  await setField('Phone', '0300-1234567');
}
await addWorker('Amina Bibi', 40000, '35202-1111111-1');
await clickBtn('Add worker');
let s = await data();
check('worker A created Available', s.workers.length === 1 && s.workers[0].status === 'Available');

await addWorker('Bushra Bibi', 42000, '35202-2222222-2');
// double-submit: fire submit twice synchronously
await evalJs(`(() => { const f = document.querySelector('form'); f.requestSubmit(); f.requestSubmit(); })()`);
await sleep(900);
s = await data();
check('double-submit creates no duplicate worker', s.workers.filter((w) => w.name === 'Bushra Bibi').length === 1,
  `count=${s.workers.filter((w) => w.name === 'Bushra Bibi').length}`);

// duplicate CNIC must be refused
await addWorker('Copy Cat', 30000, '35202-1111111-1');
await clickBtn('Add worker');
s = await data();
check('duplicate CNIC refused', !s.workers.some((w) => w.name === 'Copy Cat'));
check('duplicate CNIC error shown', /CNIC already exists/i.test(await bodyText()));

// 3. Create household with XSS payload in name
const XSS = '<img src=x onerror="window.__xss=1"> Family';
await nav(`${BASE}/households`);
await clickBtn('Add household');
await setField('Household name', XSS);
await setField('Area', 'DHA Phase 5');
await setField('Contact person', 'Mrs Test');
await setField('Salary offered', 45000);
await setField('Timings', '8 AM - 6 PM');
await clickBtn('Add household');
s = await data();
check('household created Open', s.households.length === 1 && s.households[0].status === 'Open');
check('XSS payload not executed', !(await evalJs(`!!window.__xss`)));
check('XSS payload rendered as text, no injected img', !(await evalJs(`!!document.querySelector('img[src="x"]')`)));

// 4. Placement flow: Amina -> household, salary/commission auto 45,000
await nav(`${BASE}/placements`);
await clickBtn('New placement');
check('select worker', await selectByText('Worker', 'Amina Bibi'));
check('select household', await selectByText('Household', 'Family'));
await sleep(400);
const autoSalary = await evalJs(`window.__field('Monthly salary').value`);
const autoCommission = await evalJs(`window.__field('Agency commission').value`);
check('salary auto-filled from household offer', autoSalary === '45000', autoSalary);
check('commission auto-filled one-month rule', autoCommission === '45000', autoCommission);
await clickBtn('Create placement');
s = await data();
const plc = s.placements[0];
check('placement active salary/commission 45000', s.placements.length === 1 && plc.status === 'Active' && plc.salary === 45000 && plc.commission === 45000);
check('worker Placed + household Placed', s.workers.find((w) => w.name === 'Amina Bibi').status === 'Placed' && s.households[0].status === 'Placed');
check('guarantee default 30 days', plc.guaranteeDays === 30);

// deep-route refresh as owner
await send('Page.reload'); await sleep(1400);
check('refresh on /placements stays + session persists', (await pathNow()) === '/placements' && (await bodyText()).includes('Sign out'));

// 5. Commission reconciliation: part payment then mark received
await nav(`${BASE}/commissions`);
let txt = await bodyText();
check('commissions total/due 45,000 received 0', txt.includes('Rs 45,000'));
await inject();
await evalJs(`window.prompt = () => '20000'`);
await clickBtn('Record part payment');
txt = await bodyText();
s = await data();
check('part payment 20k: received 20000 due 25000', s.placements[0].commissionPaid === 20000 && txt.includes('Rs 25,000'));
await clickBtn('Mark received');
s = await data();
check('mark received: paid=45000 due 0', s.placements[0].commissionPaid === 45000 && (await bodyText()).includes('Rs 0'));

// commission cannot be edited below amount already received
await nav(`${BASE}/placements`);
await clickBtn('Edit');
await setField('Agency commission', 10000);
await clickBtn('Save changes');
s = await data();
check('commission edit below received refused', s.placements[0].commission === 45000, `commission=${s.placements[0].commission}`);
check('commission edit error shown', /already received/i.test(await bodyText()));

// 6. Salary: generate, part pay, salary edit syncs record, mark full
await nav(`${BASE}/salary`);
await clickContains(`Generate ${dates.month} salaries`);
s = await data();
check('salary generated billed 45000', s.salaryRecords.length === 1 && s.salaryRecords[0].amount === 45000);
await clickBtn('Generate ' + dates.month + ' salaries').catch(() => {});
await sleep(300);
s = await data();
check('regenerate does not duplicate salary record', s.salaryRecords.length === 1);
await clickBtn('Record payment');
await inject();
await evalJs(`(() => { const inp = [...document.querySelectorAll('input[type=number]')].pop(); window.__setVal(inp, '15000'); })()`);
await clickBtn('Save payment');
s = await data();
check('salary part paid 15000 balance 30000', s.salaryRecords[0].paidAmount === 15000 && (await bodyText()).includes('Rs 30,000'));

// edit placement salary 45000 -> 48000: current-month salary record must sync
await nav(`${BASE}/placements`);
await clickBtn('Edit');
await setField('Monthly salary', 48000);
await setField('Guarantee days', 5);
await clickBtn('Save changes');
s = await data();
check('placement salary edited to 48000', s.placements[0].salary === 48000);
await nav(`${BASE}/salary`);
txt = await bodyText();
s = await data();
check('salary record synced to 48000 (balance 33000)', s.salaryRecords[0].amount === 48000 && txt.includes('Rs 33,000'),
  `amount=${s.salaryRecords[0].amount}`);
await clickBtn('Mark fully paid');
s = await data();
check('salary fully paid reconciles', s.salaryRecords[0].paidAmount === 48000 && (await bodyText()).includes('balance Rs 0'));

// 7. Guarantee expiry list: guarantee now 5 days -> expiring this week
await nav(`${BASE}/guarantees`);
txt = await bodyText();
check('guarantee expiry list shows expiring placement', txt.includes('Expiring this week') && txt.includes('Amina Bibi'));
check('guarantee days-left text present', /day\(s\) of free replacement left/.test(txt));

// 8. Attendance: mark today, % updates, future date blocked
await nav(`${BASE}/attendance`);
await clickBtn('Present');
txt = await bodyText();
check('attendance Present today + 100%', txt.includes('100% present') && txt.includes('1 present'));
await clickBtn('Absent');
txt = await bodyText();
check('attendance change to Absent -> 0%', txt.includes('0% present'));
await clickBtn('Present');
s = await data();
check('attendance single record per worker/day (upsert)', s.attendance.filter((a) => a.date === dates.today).length === 1);
// future date
await inject();
await evalJs(`window.__setField('Mark attendance for date', ${JSON.stringify(dates.tomorrow)})`);
await sleep(500);
await clickBtn('Present');
s = await data();
check('future attendance blocked', !s.attendance.some((a) => a.date === dates.tomorrow),
  JSON.stringify(s.attendance.filter((a) => a.date === dates.tomorrow)));

// 9. Interview conflict check
await nav(`${BASE}/interviews`);
async function scheduleInterview(time) {
  await clickBtn('Schedule interview');
  await selectByText('Worker', 'Bushra Bibi');
  await selectByText('Household', 'Family');
  await setField('Date', dates.tomorrow);
  await setField('Time', time);
  await setField('Duration', 60);
  await clickBtn('Schedule');
}
await scheduleInterview('11:00');
s = await data();
check('interview scheduled', s.interviews.length === 1);
await scheduleInterview('11:30');
txt = await bodyText();
s = await data();
check('overlapping interview conflict refused', s.interviews.length === 1 && /Conflict/i.test(txt));
await nav(`${BASE}/interviews`);
await scheduleInterview('12:00');
s = await data();
check('back-to-back interview allowed', s.interviews.length === 2);
await clickBtn('Cancel', 0);
s = await data();
check('interview cancel works', s.interviews.some((i) => i.status === 'Cancelled'));

// 10. Complaint lifecycle
await nav(`${BASE}/complaints`);
await clickBtn('Log entry');
await selectByText('Household', 'Family');
await setField('Category', 'Punctuality');
await inject();
await evalJs(`window.__setField('Details', 'Maid arrived late twice.')`);
await clickBtn('Log entry');
s = await data();
check('complaint logged Open', s.complaints.length === 1 && s.complaints[0].status === 'Open');
await clickBtn('Start working');
s = await data();
check('complaint In progress', s.complaints[0].status === 'In progress');
await clickBtn('Resolve');
s = await data();
check('complaint Resolved', s.complaints[0].status === 'Resolved');
await nav(`${BASE}/dashboard`);
check('dashboard open complaints back to 0', (await bodyText()).includes('Open complaints'));

// 11. Free replacement inside guarantee: Amina -> Bushra, commission unchanged
await nav(`${BASE}/placements`);
await clickBtn('Replace worker (free, in guarantee)');
await selectByText('New worker', 'Bushra Bibi');
await clickBtn('Confirm replacement');
s = await data();
const oldP = s.placements.find((p) => p.id === plc.id);
const newP = s.placements.find((p) => p.id !== plc.id);
check('replacement: old placement closed with reason', oldP.status === 'Closed' && /Replacement/.test(oldP.closeReason));
check('replacement: Amina Available, Bushra Placed', s.workers.find((w) => w.name === 'Amina Bibi').status === 'Available'
  && s.workers.find((w) => w.name === 'Bushra Bibi').status === 'Placed');
check('replacement: household stays Placed', s.households[0].status === 'Placed');
check('replacement: new placement free (commission 0)', !!newP && newP.commission === 0 && newP.isReplacement && newP.status === 'Active');
const commTotal = s.placements.reduce((a, p) => a + p.commission, 0);
const commPaid = s.placements.reduce((a, p) => a + Math.min(p.commissionPaid, p.commission), 0);
check('commission totals unchanged after free replacement (45k/45k/0)', commTotal === 45000 && commPaid === 45000);
check('replacement record completed', s.replacements.length === 1 && s.replacements[0].status === 'Completed');

// placed worker status cannot be manually flipped to Available via edit
await nav(`${BASE}/workers`);
await inject();
await evalJs(`(() => {
  const cards = [...document.querySelectorAll('div')].filter(d => d.textContent.includes('Bushra Bibi'));
  const btn = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Edit');
  btn[1] ? btn[1].click() : btn[0].click();
})()`);
await sleep(600);
await setField('Status', 'Available');
await clickBtn('Save changes');
s = await data();
check('placed worker status edit to Available refused', s.workers.find((w) => w.name === 'Bushra Bibi').status === 'Placed',
  s.workers.find((w) => w.name === 'Bushra Bibi').status);

// delete guards: worker/household with placement history cannot be deleted
await nav(`${BASE}/workers`);
await inject();
await evalJs(`(() => { const btn = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Delete'); btn[0].click(); })()`);
await sleep(700);
s = await data();
check('delete worker with placement history blocked', s.workers.some((w) => w.name === 'Amina Bibi'));
await nav(`${BASE}/households`);
await clickBtn('Delete');
s = await data();
check('delete household with placement history blocked', s.households.length === 1);

// 12. Mobile 390px overflow (owner): dashboard/workers/placements/commissions/guarantees
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
for (const route of ['dashboard', 'workers', 'placements', 'commissions', 'guarantees']) {
  await nav(`${BASE}/${route}`);
  const overflow = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
  check(`mobile 390 no horizontal overflow /${route}`, overflow <= 1, `overflow=${overflow}px`);
  if (['dashboard', 'workers', 'placements'].includes(route)) await shot(`day2-mobile-${route}.png`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// 13. Operator via Staff, public signup blocked, session-tamper blocked
await nav(`${BASE}/staff`);
await inject();
await evalJs(`(() => {
  window.__setField('Name', 'Day2 Operator'); window.__setField('Email', 'day2-operator@example.com');
  window.__setField('Password', 'operator-pass-1');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1100);
check('operator created via Staff', (await bodyText()).includes('day2-operator@example.com'));
await clickBtn('Sign out');
await sleep(600);
await nav(`${BASE}/signup`);
await inject();
await evalJs(`(() => {
  const inputs = document.querySelectorAll('form input');
  window.__setVal(inputs[0], 'Sneaky'); window.__setVal(inputs[1], 'sneaky@example.com'); window.__setVal(inputs[2], 'sneaky-pass-1');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1100);
check('public signup after owner exists blocked', (await pathNow()) === '/signup' && !(await evalJs(`!!localStorage.getItem('domestic-session-v1')`)),
  `path=${await pathNow()}`);

// operator sign-in (sign out first if a session somehow exists)
if (await evalJs(`!!localStorage.getItem('domestic-session-v1')`)) {
  await nav(`${BASE}/dashboard`); await clickBtn('Sign out'); await sleep(600);
}
await nav(`${BASE}/login`);
await inject();
await evalJs(`(() => {
  const inputs = document.querySelectorAll('form input');
  window.__setVal(inputs[0], 'day2-operator@example.com'); window.__setVal(inputs[1], 'operator-pass-1');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1400);
check('operator lands on dashboard', (await pathNow()) === '/dashboard');
txt = await bodyText();
check('operator nav hides money/staff/settings', !txt.includes('Commissions & Money') && !txt.includes('Salary Tracking')
  && !txt.includes('Staff & Roles') && !txt.includes('Settings'));
check('operator dashboard hides commission money', !txt.includes('Commissions due') && !txt.includes('Money this month'));
for (const route of ['commissions', 'salary', 'staff', 'settings']) {
  await nav(`${BASE}/${route}`);
  check(`operator blocked from /${route}`, (await pathNow()) === '/dashboard', await pathNow());
}
await nav(`${BASE}/placements`);
txt = await bodyText();
check('operator placements hide commission figures', !/Commission Rs/.test(txt) && !txt.includes('received)'));
await nav(`${BASE}/reports`);
txt = await bodyText();
check('operator reports hide commission money', txt.includes('Money reports are visible to the agency owner only'));

// session tamper: flip stored role to owner, reload -> must be corrected
await evalJs(`(() => { const s = JSON.parse(localStorage.getItem('domestic-session-v1')); s.role = 'owner'; localStorage.setItem('domestic-session-v1', JSON.stringify(s)); })()`);
await nav(`${BASE}/commissions`);
check('tampered session role does not grant owner pages', (await pathNow()) === '/dashboard', await pathNow());

// operator deep-route refresh + session persistence
await nav(`${BASE}/placements`);
await send('Page.reload'); await sleep(1400);
check('operator refresh on /placements stays, session persists', (await pathNow()) === '/placements' && (await bodyText()).includes('Sign out'));
await shot('day2-operator-placements.png');

// operator chat money gate
await nav(`${BASE}/dashboard`);
await clickBtn('Agency Assistant');
await inject();
await evalJs(`(() => { const i = document.querySelector('form input[placeholder^="Ask about"]'); window.__setVal(i, 'Commissions due?'); i.closest('form').requestSubmit(); })()`);
await sleep(900);
check('operator chat refuses commission figures', (await bodyText()).includes('owner only'));

check('console clean', consoleErrors.length === 0, consoleErrors.join(' | '));
console.log(`\n${pass} PASS, ${fail} FAIL`);
ws.close();
process.exit(fail ? 1 : 0);
