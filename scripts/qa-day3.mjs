// Day 3 print + empty-state QA over CDP (no deps).
// Expects: vite preview on :4176, chromium on --remote-debugging-port=9226.
// Covers: empty states on every module with cleared data, filtered
// no-match search, placement agreement print DOM (owner sees commission
// terms + signature lines; operator agreement has NO commission),
// salary slip print totals (paid + balance = salary), commission report
// print totals (received + due = total), print CSS rules present,
// mobile 390px overflow on placements/reports, console clean.
// window.print is stubbed so headless Chrome never opens a print dialog.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'verification');
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:4176';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${name}${cond || !extra ? '' : ` — ${extra}`}`);
};

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9226/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* not up */ }
    await sleep(500);
  }
  throw new Error('No CDP target on 9226');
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
const printText = () => evalJs(`document.querySelector('.print-only')?.textContent.replace(/\\s+/g, ' ') || ''`);
const data = async () => JSON.parse(await evalJs(`localStorage.getItem('domestic-data-v1')`));
const pathNow = () => evalJs('location.pathname');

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
  window.__alerts = [];
  window.alert = (m) => { window.__alerts.push(String(m)); };
  window.confirm = () => true;
  window.__printCalls = 0;
  window.print = () => { window.__printCalls++; };
`;
const inject = () => evalJs(HELPERS);
const setField = async (label, v) => { await inject(); return evalJs(`window.__setField(${JSON.stringify(label)}, ${JSON.stringify(String(v))})`); };
const selectByText = async (label, part) => { await inject(); return evalJs(`window.__selectByText(${JSON.stringify(label)}, ${JSON.stringify(part)})`); };
const clickBtn = async (text, nth = 0) => { await inject(); const ok = await evalJs(`window.__clickBtn(${JSON.stringify(text)}, ${nth})`); await sleep(700); return ok; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// Fresh slate + owner signup
await nav(`${BASE}/login`);
await evalJs(`localStorage.clear()`);
await nav(`${BASE}/signup`);
const month = await evalJs(`(() => { const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 7); })()`);
await inject();
await evalJs(`(() => {
  const inputs = document.querySelectorAll('form input');
  window.__setVal(inputs[0], 'Day3 Owner'); window.__setVal(inputs[1], 'day3-owner@example.com'); window.__setVal(inputs[2], 'day3-pass-123');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1400);
check('owner signup lands on dashboard', (await pathNow()) === '/dashboard');

// 1. Empty states with cleared data — every module
const EMPTY = [
  ['workers', 'No workers yet'],
  ['households', 'No households yet'],
  ['placements', 'No active placements'],
  ['replacements', 'No replacements in progress'],
  ['interviews', 'No interviews scheduled'],
  ['attendance', 'No placed workers'],
  ['guarantees', 'No active placements'],
  ['complaints', 'Nothing logged yet'],
  ['salary', 'No salary records'],
  ['commissions', 'No commissions in this period'],
  ['reports', 'No placements to report yet'],
];
for (const [route, title] of EMPTY) {
  await nav(`${BASE}/${route}`);
  check(`empty state /${route}`, (await bodyText()).includes(title));
}
// placements All filter on empty data says "yet", Closed filter says no-match
await nav(`${BASE}/placements`);
await clickBtn('All');
check('placements All empty wording', (await bodyText()).includes('No placements yet'));
await clickBtn('Closed');
check('placements Closed filtered wording', (await bodyText()).includes('No closed placements'));

// 2. Seed one worker + household + placement (salary/commission Rs 45,000)
await nav(`${BASE}/workers`);
await clickBtn('Add worker');
await setField('Full name', 'Amina Bibi');
await setField('Skills', 'Cleaning, laundry');
await setField('Expected salary', 40000);
await setField('CNIC number', '35202-1111111-1');
await clickBtn('Add worker');
check('worker created', (await data()).workers.length === 1);

// filtered search with no matches
await inject();
await evalJs(`(() => { const i = document.querySelector('input[placeholder^="Search"]'); window.__setVal(i, 'zzz-no-such-worker'); })()`);
await sleep(500);
check('workers filtered no-match empty state', (await bodyText()).includes('No workers match your search'));
await nav(`${BASE}/households`);
await clickBtn('Add household');
await setField('Household name', 'Ahmed Family');
await setField('Area', 'DHA Phase 5');
await setField('Salary offered', 45000);
await clickBtn('Add household');
await inject();
await evalJs(`(() => { const i = document.querySelector('input[placeholder^="Search"]'); window.__setVal(i, 'zzz-no-such-house'); })()`);
await sleep(500);
check('households filtered no-match empty state', (await bodyText()).includes('No households match your search'));

await nav(`${BASE}/placements`);
await clickBtn('New placement');
await selectByText('Worker', 'Amina Bibi');
await selectByText('Household', 'Ahmed Family');
await sleep(400);
await clickBtn('Create placement');
let s = await data();
check('placement created 45k/45k', s.placements.length === 1 && s.placements[0].salary === 45000 && s.placements[0].commission === 45000);

// 3. Owner placement agreement print
await inject();
await clickBtn('Print agreement');
await sleep(400);
let pt = await printText();
check('window.print called for agreement', (await evalJs('window.__printCalls')) >= 1);
check('agreement title + parties', pt.includes('Placement Agreement') && pt.includes('Amina Bibi') && pt.includes('Ahmed Family') && pt.includes('DHA Phase 5'), pt.slice(0, 200));
check('agreement salary + guarantee end', pt.includes('Rs 45,000 / month') && /Guarantee/.test(pt) && pt.includes(s.placements[0].startDate));
check('owner agreement shows commission terms', pt.includes('Agency commission') && pt.includes('Rs 45,000 one-time'));
check('agreement signature lines Worker/Household/Agency',
  pt.includes('Worker signature') && pt.includes('Household signature') && pt.includes('Agency signature'));
check('agreement agency header present', pt.includes('Domestic Staff Agency'));
// print-media screenshot evidence
await send('Emulation.setEmulatedMedia', { media: 'print' });
await sleep(400);
await shot('day3-print-agreement.png');
const printVisible = await evalJs(`getComputedStyle(document.querySelector('.print-only')).display`);
const screenHidden = await evalJs(`getComputedStyle(document.querySelector('.screen-only')).display`);
check('print media shows print-only, hides screen UI', printVisible === 'block' && screenHidden === 'none',
  `${printVisible}/${screenHidden}`);
await send('Emulation.setEmulatedMedia', { media: '' });

// print CSS rules shipped in stylesheet
const cssText = await evalJs(`[...document.styleSheets].flatMap(sh => { try { return [...sh.cssRules].map(r => r.cssText); } catch { return []; } }).join(' ')`);
check('print CSS: @page margins', /@page/.test(cssText));
check('print CSS: thead repeat + row break avoid', /table-header-group/.test(cssText) && /break-inside: avoid/.test(cssText));
check('print CSS: totals + signature styling', /print-total/.test(cssText) && /print-signature/.test(cssText));

// 4. Commission part payment -> commission report print reconciles
await nav(`${BASE}/commissions`);
await inject();
await evalJs(`window.prompt = () => '20000'`);
await clickBtn('Record part payment');
s = await data();
check('commission part received 20k', s.placements[0].commissionPaid === 20000);
await inject();
await clickBtn('Print report');
await sleep(400);
pt = await printText();
check('commission report totals row 45k/20k/25k',
  pt.includes('Total') && pt.includes('Rs 45,000') && pt.includes('Rs 20,000') && pt.includes('Rs 25,000'), pt.slice(0, 300));
check('commission report received+due=total foot', pt.includes('Received Rs 20,000 + due Rs 25,000 = total Rs 45,000'));

// reports-page monthly commission print reconciles too
await nav(`${BASE}/reports`);
await inject();
await clickBtn('Print report');
await sleep(400);
pt = await printText();
check('reports commission print reconciles', pt.includes('Received Rs 20,000 + due Rs 25,000 = total Rs 45,000'), pt.slice(0, 300));

// 5. Salary generate + part pay -> slip print reconciles
await nav(`${BASE}/salary`);
await clickBtn(`Generate ${month} salaries`);
await clickBtn('Record payment');
await inject();
await evalJs(`(() => { const inp = [...document.querySelectorAll('input[type=number]')].pop(); window.__setVal(inp, '15000'); })()`);
await clickBtn('Save payment');
s = await data();
check('salary part paid 15k of 45k', s.salaryRecords[0].paidAmount === 15000 && s.salaryRecords[0].amount === 45000);
await inject();
await clickBtn('Print slip');
await sleep(400);
pt = await printText();
check('salary slip amounts 45k/15k/30k + Part paid',
  pt.includes('Salary Slip') && pt.includes('Rs 45,000') && pt.includes('Rs 15,000') && pt.includes('Rs 30,000') && pt.includes('Part paid'), pt.slice(0, 300));
check('salary slip paid+balance=salary foot', pt.includes('Paid Rs 15,000 + balance Rs 30,000 = salary Rs 45,000'));
check('salary slip signature lines', pt.includes('Worker signature') && pt.includes('Household signature'));

// 6. Mobile 390px overflow: placements + reports
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
for (const route of ['placements', 'reports']) {
  await nav(`${BASE}/${route}`);
  const overflow = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
  check(`mobile 390 no horizontal overflow /${route}`, overflow <= 1, `overflow=${overflow}px`);
  await shot(`day3-mobile-${route}.png`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

// 7. Operator agreement must NOT contain commission money
await nav(`${BASE}/staff`);
await inject();
await evalJs(`(() => {
  window.__setField('Name', 'Day3 Operator'); window.__setField('Email', 'day3-operator@example.com');
  window.__setField('Password', 'operator-pass-1');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1100);
check('operator created via Staff', (await bodyText()).includes('day3-operator@example.com'));
await clickBtn('Sign out');
await sleep(600);
await nav(`${BASE}/login`);
await inject();
await evalJs(`(() => {
  const inputs = document.querySelectorAll('form input');
  window.__setVal(inputs[0], 'day3-operator@example.com'); window.__setVal(inputs[1], 'operator-pass-1');
  document.querySelector('form').requestSubmit();
})()`);
await sleep(1400);
check('operator lands on dashboard', (await pathNow()) === '/dashboard');
await nav(`${BASE}/placements`);
await inject();
await clickBtn('Print agreement');
await sleep(400);
pt = await printText();
check('operator agreement prints parties + salary', pt.includes('Amina Bibi') && pt.includes('Rs 45,000 / month'));
check('operator agreement has NO commission', !/commission/i.test(pt), pt.slice(0, 300));
check('operator agreement still has signature lines',
  pt.includes('Worker signature') && pt.includes('Household signature') && pt.includes('Agency signature'));

check('console clean', consoleErrors.length === 0, consoleErrors.join(' | '));
console.log(`\n${pass} PASS, ${fail} FAIL`);
ws.close();
process.exit(fail ? 1 : 0);
