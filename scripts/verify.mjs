// Verification: demo numbers reconcile, guarantee/replacement logic, role
// permissions, chat answers + PII exclusion, source has real routes and
// no secrets / unsafe HTML / seeded login.
import { readFileSync } from 'node:fs';
import {
  demoState, dashboardStats, commissionTotals, commissionStatus, salaryTotals,
  salaryStatus, guaranteeEnd, guaranteeDaysLeft, guaranteeState,
  guaranteesExpiringThisWeek, insideGuarantee, replacementCountFor,
  flaggedHouseholds, startReplacement, completeReplacement, replacePlacement,
  closePlacement, createPlacement, interviewConflict, attendanceSummary,
  placementRegisterCSV, commissionReportCSV, workersCSV, suggestedCommission,
  roleCan, homeFor, todayKey, monthKey, addDays, availableWorkers,
  openHouseholds, activePlacements, updatePlacement, deleteWorker,
  deleteHousehold, deletePlacement, normalizeState, emptyState, toCSV,
} from '../src/lib/store.js';
import { agencyContext, offlineAnswer } from '../src/lib/chat.js';

let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : (fail++, console.log('FAIL:', name)); };

const now = new Date();
const s = demoState(now);
const d = dashboardStats(s, now);
const month = monthKey(now);
const today = todayKey(now);

// --- demo shape (Prompt 18: 16 workers, 11 households, 9 active, 2 expiring, 1 replacement in progress)
check('16 workers', s.workers.length === 16);
check('11 households', s.households.length === 11);
check('9 active placements', d.activePlacements === 9);
check('2 guarantees expiring this week', d.expiringThisWeek === 2);
check('1 replacement in progress', d.replacementsInProgress === 1);
check('workers by status reconcile 6+9+1=16', d.available === 6 && d.placedWorkers === 9 && d.onLeave === 1);
check('households 9 placed + 2 open = 11', openHouseholds(s).length === 2 && d.households - d.openHouseholds === 9);
check('every active placement worker is Placed', activePlacements(s).every((p) => s.workers.find((w) => w.id === p.workerId).status === 'Placed'));
check('every active placement household is Placed', activePlacements(s).every((p) => s.households.find((h) => h.id === p.householdId).status === 'Placed'));
check('no worker double-placed', new Set(activePlacements(s).map((p) => p.workerId)).size === 9);
check('no household double-placed', new Set(activePlacements(s).map((p) => p.householdId)).size === 9);
check('all 5 worker roles present', ['maid', 'driver', 'cook', 'nanny', 'guard'].every((r) => s.workers.some((w) => w.role === r)));
check('available workers exist per open role', availableWorkers(s, 'maid').length >= 1 && availableWorkers(s, 'driver').length >= 1);

// --- money reconciliation
const c = commissionTotals(s);
check('commissions reconcile total=received+due', c.total === c.received + c.due);
check('commission total = 507,000', c.total === 507000);
check('commission received = 339,000', c.received === 339000);
check('commission due = 168,000', c.due === 168000);
check('replacement placements charge no commission', s.placements.filter((p) => p.isReplacement).every((p) => p.commission === 0));
check('commissionStatus due', commissionStatus({ commission: 100, commissionPaid: 40 }) === 'Due');
check('commissionStatus received', commissionStatus({ commission: 100, commissionPaid: 100 }) === 'Received');
check('commissionStatus zero is received', commissionStatus({ commission: 0, commissionPaid: 0 }) === 'Received');
const sal = salaryTotals(s, month);
check('salary rows = 9 (one per active placement)', sal.rows === 9);
check('salary reconcile billed=paid+balance', sal.billed === sal.paid + sal.balance);
check('salary billed = 473,000', sal.billed === 473000);
check('salary paid = 319,000', sal.paid === 319000);
check('salary balance = 154,000', sal.balance === 154000);
check('salary billed equals active placement salaries', sal.billed === activePlacements(s).reduce((a, p) => a + p.salary, 0));
check('salaryStatus paid/part/overdue/due',
  salaryStatus({ amount: 100, paidAmount: 100, dueDate: '2000-01-01' }) === 'Paid' &&
  salaryStatus({ amount: 100, paidAmount: 50, dueDate: '2000-01-01' }) === 'Part paid' &&
  salaryStatus({ amount: 100, paidAmount: 0, dueDate: '2000-01-01' }) === 'Overdue' &&
  salaryStatus({ amount: 100, paidAmount: 0, dueDate: '2999-01-01' }) === 'Due');
check('suggestedCommission one-month', suggestedCommission({ commissionRule: 'one-month' }, 45000) === 45000);
check('suggestedCommission half-month', suggestedCommission({ commissionRule: 'half-month' }, 45000) === 22500);
check('suggestedCommission fixed', suggestedCommission({ commissionRule: 'fixed', commissionFixed: 30000 }, 45000) === 30000);

// --- guarantee logic
const expiring = guaranteesExpiringThisWeek(s, today);
check('expiring list has 2', expiring.length === 2);
check('expiring ends within 0-7 days', expiring.every((p) => guaranteeDaysLeft(p, today) >= 0 && guaranteeDaysLeft(p, today) <= 7));
check('guaranteeEnd = start + days', guaranteeEnd({ startDate: '2026-01-01', guaranteeDays: 30 }) === '2026-01-31');
check('guaranteeState expiring', guaranteeState({ status: 'Active', startDate: addDays(today, -25), guaranteeDays: 30 }, today) === 'Expiring this week');
check('guaranteeState active', guaranteeState({ status: 'Active', startDate: today, guaranteeDays: 30 }, today) === 'Active');
check('guaranteeState expired', guaranteeState({ status: 'Active', startDate: addDays(today, -40), guaranteeDays: 30 }, today) === 'Expired');
check('guaranteeState closed', guaranteeState({ status: 'Closed', startDate: today, guaranteeDays: 30 }, today) === 'Closed');
check('insideGuarantee true on last day', insideGuarantee({ status: 'Active', startDate: addDays(today, -30), guaranteeDays: 30 }, today));
check('insideGuarantee false after end', !insideGuarantee({ status: 'Active', startDate: addDays(today, -31), guaranteeDays: 30 }, today));

// --- replacements
check('Ahmed Family flagged with 3 replacements', replacementCountFor(s, 'hou-1') === 3 && flaggedHouseholds(s).some((h) => h.id === 'hou-1'));
check('only 1 flagged household', flaggedHouseholds(s).length === 1);

// one-tap replacement flow on a fresh copy
{
  const t = demoState(now);
  const before = commissionTotals(t);
  const { replacement, placement } = replacePlacement(t, 'plc-2', 'wrk-11', { reason: 'Worker left', date: today });
  check('replace: old placement closed with reason', t.placements.find((p) => p.id === 'plc-2').status === 'Closed' &&
    t.placements.find((p) => p.id === 'plc-2').closeReason.includes('Worker left'));
  check('replace: old worker back to Available', t.workers.find((w) => w.id === 'wrk-2').status === 'Available');
  check('replace: new worker Placed', t.workers.find((w) => w.id === 'wrk-11').status === 'Placed');
  check('replace: household stays Placed', t.households.find((h) => h.id === 'hou-2').status === 'Placed');
  check('replace: new placement active, free (commission 0)', placement.status === 'Active' && placement.commission === 0 && placement.isReplacement);
  check('replace: record completed + count increments', replacement.status === 'Completed' && replacementCountFor(t, 'hou-2') === 1);
  check('replace: active placements still 9', activePlacements(t).length === 9);
  check('replace: commission totals unchanged by free replacement', commissionTotals(t).total === before.total);
}
// replacement outside guarantee is refused
{
  const t = demoState(now);
  let threw = false;
  try { startReplacement(t, 'plc-5', { date: today }); } catch { threw = true; } // plc-5 guarantee expired
  check('replace outside guarantee refused', threw);
  check('refused replacement left placement active', t.placements.find((p) => p.id === 'plc-5').status === 'Active');
}
// complete the in-progress demo replacement
{
  const t = demoState(now);
  const { placement } = completeReplacement(t, 'rep-5', 'wrk-11', { date: today });
  check('complete in-progress: household Placed again', t.households.find((h) => h.id === 'hou-10').status === 'Placed');
  check('complete in-progress: active placements 10', activePlacements(t).length === 10);
  check('complete in-progress: salary carried from old placement', placement.salary === 42000);
  let threw = false;
  try { completeReplacement(t, 'rep-5', 'wrk-10', { date: today }); } catch { threw = true; }
  check('completing twice refused', threw);
}
// start replacement then household opens
{
  const t = demoState(now);
  const rec = startReplacement(t, 'plc-6', { reason: 'Guard resigned', date: today });
  check('start replacement: in progress + household Open', rec.status === 'In progress' &&
    t.households.find((h) => h.id === 'hou-6').status === 'Open');
  let threw = false;
  try { completeReplacement(t, rec.id, 'wrk-1', { date: today }); } catch { threw = true; } // wrk-1 already Placed
  check('replacement with placed worker refused', threw);
}
// close + create placement guards
{
  const t = demoState(now);
  closePlacement(t, 'plc-9', { reason: 'Contract ended' });
  check('close: worker Available, household Open',
    t.workers.find((w) => w.id === 'wrk-9').status === 'Available' &&
    t.households.find((h) => h.id === 'hou-9').status === 'Open');
  let threw = false;
  try { createPlacement(t, { workerId: 'wrk-1', householdId: 'hou-9' }); } catch { threw = true; }
  check('create with already-placed worker refused', threw);
  const p = createPlacement(t, { workerId: 'wrk-13', householdId: 'hou-9', salary: 55000 });
  check('create: commission defaults to one month salary', p.commission === 55000 && p.guaranteeDays === 30);
}

// --- interviews conflict check
check('interview conflict same worker overlapping', !!interviewConflict(s,
  { workerId: 'wrk-11', date: addDays(today, 1), time: '11:30', durationMins: 60 }));
check('no conflict different worker', !interviewConflict(s,
  { workerId: 'wrk-10', date: addDays(today, 1), time: '11:30', durationMins: 60 }));
check('no conflict back-to-back', !interviewConflict(s,
  { workerId: 'wrk-11', date: addDays(today, 1), time: '12:00', durationMins: 60 }));
check('no conflict different day', !interviewConflict(s,
  { workerId: 'wrk-11', date: addDays(today, 5), time: '11:00', durationMins: 60 }));

// --- attendance
const att = attendanceSummary(s, 'wrk-1', month);
check('attendance marked days > 0', att.marked > 0);
check('attendance counts reconcile', att.present + att.absent + att.leave === att.marked);
check('attendance pct in range', att.pct >= 0 && att.pct <= 100);

// --- CSVs
check('placement register CSV lines = placements + header', placementRegisterCSV(s).split('\n').length === s.placements.length + 1);
check('placement register CSV without money hides commission', !placementRegisterCSV(s, { includeMoney: false }).includes('Commission'));
check('commission CSV lines', commissionReportCSV(s).split('\n').length === s.placements.length + 1);
check('workers CSV 17 lines', workersCSV(s).split('\n').length === 17);

// --- role permissions (QA gate item 3)
for (const p of ['/dashboard', '/workers', '/households', '/placements', '/replacements', '/interviews', '/attendance', '/guarantees', '/complaints', '/salary', '/commissions', '/reports', '/staff', '/settings'])
  check(`owner -> ${p}`, roleCan('owner', p));
for (const p of ['/dashboard', '/workers', '/households', '/placements', '/replacements', '/interviews', '/attendance', '/guarantees', '/complaints', '/reports'])
  check(`operator -> ${p}`, roleCan('operator', p));
check('operator blocked from commissions (money)', !roleCan('operator', '/commissions'));
check('operator blocked from salary (money)', !roleCan('operator', '/salary'));
check('operator blocked from settings', !roleCan('operator', '/settings'));
check('operator blocked from staff', !roleCan('operator', '/staff'));
check('home is dashboard', homeFor('operator') === '/dashboard' && homeFor('owner') === '/dashboard');

// --- source checks: real routing, no seeded login, no secrets, English UI
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../src/lib/auth.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../src/lib/chat.js', import.meta.url), 'utf8');
const store = readFileSync(new URL('../src/lib/store.js', import.meta.url), 'utf8');
for (const route of ['/login', '/signup', '/dashboard', '/workers', '/households', '/placements', '/replacements', '/interviews', '/attendance', '/guarantees', '/complaints', '/salary', '/commissions', '/reports', '/staff', '/settings'])
  check(`route ${route} exists`, app.includes(`path="${route}"`));
check('no dangerouslySetInnerHTML', !app.includes('dangerouslySetInnerHTML'));
check('no seeded demo password', !/demo123|admin123|password123/.test(app + auth));
check('passwords hashed (SHA-256)', auth.includes("crypto.subtle.digest('SHA-256'"));
check('first account is owner, rest operator', auth.includes("accounts.length === 0 ? 'owner' : 'operator'"));
check('Google sign-in wired', auth.includes('signInWithPopup') && auth.includes('GoogleAuthProvider'));
check('email verification wired', auth.includes('sendEmailVerification'));
check('firebase lazy-loaded', auth.includes("import('firebase/app')") && auth.includes("import('firebase/auth')"));
check('honest message when firebase unconfigured', auth.includes('Google sign-in activates once Firebase is connected'));
check('no API key literals', !/sk-[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9]{10,}/.test(app + auth + chat + store));
check('English UI (no Urdu footer line)', !app.includes('bharosa, hisaab') && !app.includes('Ghar ka bharosa'));
check('no purple-blue gradient classes', !/from-purple|to-blue|via-indigo/.test(app));
check('double-submit guard present', app.includes('useSubmitGuard'));
check('delete confirmations present', app.includes('confirmDelete'));
check('print views present', app.includes('Placement Register') && app.includes('Commission Report') && app.includes('print-only'));
check('load demo button owner-gated', app.includes('Load demo data') && app.includes('owner &&'));
check('groq key field in settings, empty by default', s.settings.groqKey === '' && app.includes('Groq API key'));

// --- chatbot: offline answers from live data, no PII, operator money gate
const ctxOwner = agencyContext(s, 'owner', now);
const ctxOperator = agencyContext(s, 'operator', now);
check('chat context has commission due for owner', ctxOwner.includes('168,000'));
check('chat context hides money from operator', !ctxOperator.includes('168,000') && !ctxOperator.includes('507,000'));
check('chat context excludes CNICs', !ctxOwner.includes(s.workers[0].cnic));
check('chat context excludes worker phones', !ctxOwner.includes(s.workers[0].phone));
check('chat context excludes household phones', !ctxOwner.includes(s.households[0].phone));
check('offline available workers answer', offlineAnswer(s, 'Which workers are available?', 'operator', now).includes('Available workers (6)'));
check('offline available drivers answer', offlineAnswer(s, 'Available drivers?', 'operator', now).includes('Khalid Hussain'));
check('offline commissions answer reconciles', offlineAnswer(s, 'Commissions due?', 'owner', now).includes('due Rs 168,000'));
check('offline commissions refused for operator', offlineAnswer(s, 'Commissions due?', 'operator', now).includes('owner only'));
check('offline guarantees answer lists 2', offlineAnswer(s, 'Guarantees expiring?', 'operator', now).includes('Guarantees expiring this week (2)'));
check('offline open households answer', offlineAnswer(s, 'Open households?', 'operator', now).includes('Farooq Family'));
check('offline replacements answer', offlineAnswer(s, 'Replacements in progress?', 'operator', now).includes('Farooq Family'));
check('offline interviews answer', offlineAnswer(s, 'Upcoming interviews?', 'operator', now).includes('Saima Noor'));
check('offline complaints answer', offlineAnswer(s, 'Open complaints?', 'operator', now).includes('Punctuality'));
check('offline fallback guides', offlineAnswer(s, 'hello', 'operator', now).includes('Which workers are available?'));

// --- Day 2 fixes: validation, delete guards/cascades, CSV injection, chat order
{
  const t = demoState(now);
  let threw = 0;
  try { createPlacement(t, { workerId: 'wrk-16', householdId: 'hou-10', salary: 40000 }); } catch { threw++; } // On leave
  try { createPlacement(t, { workerId: 'wrk-10', householdId: 'hou-10', salary: 0 }); } catch { threw++; }
  try { createPlacement(t, { workerId: 'wrk-10', householdId: 'hou-10', salary: 40000, commission: 100, commissionPaid: 200 }); } catch { threw++; }
  try { createPlacement(t, { workerId: 'wrk-10', householdId: 'hou-10', salary: 40000, guaranteeDays: 999 }); } catch { threw++; }
  try { createPlacement(t, { workerId: 'wrk-10', householdId: 'hou-10', salary: 40000, startDate: 'not-a-date' }); } catch { threw++; }
  check('createPlacement validation (on-leave/zero salary/paid>commission/guarantee/date)', threw === 5);
  check('failed creates left state untouched', t.placements.length === s.placements.length);
}
{
  const t = demoState(now);
  let threw = false;
  try { updatePlacement(t, 'plc-5', { commission: 1000 }); } catch { threw = true; } // 65,000 already received
  check('updatePlacement commission below received refused', threw && t.placements.find((p) => p.id === 'plc-5').commission === 65000);
  updatePlacement(t, 'plc-2', { salary: 44000 });
  const rec = t.salaryRecords.find((r) => r.placementId === 'plc-2' && r.month === month);
  check('updatePlacement salary syncs current-month salary record', rec.amount === 44000);
  check('salary totals still reconcile after edit', salaryTotals(t, month).billed === salaryTotals(t, month).paid + salaryTotals(t, month).balance);
}
{
  const t = demoState(now);
  let threw = 0;
  try { deleteWorker(t, 'wrk-1'); } catch { threw++; } // placement history
  try { deleteHousehold(t, 'hou-1'); } catch { threw++; } // placement history
  try { deletePlacement(t, 'plc-5'); } catch { threw++; } // commission received
  try { deletePlacement(t, 'plc-1'); } catch { threw++; } // replacement record + salary paid
  check('delete guards protect placement/money history', threw === 4);
  t.workers.push({ id: 'wrk-x', name: 'Temp', role: 'maid', status: 'Available' });
  t.interviews.push({ id: 'int-x', workerId: 'wrk-x', householdId: 'hou-10', date: today, time: '09:00', durationMins: 60, status: 'Scheduled' });
  t.complaints.push({ id: 'cmp-x', type: 'Complaint', householdId: 'hou-10', workerId: 'wrk-x', category: 'X', text: 'x', status: 'Open', createdDate: today });
  deleteWorker(t, 'wrk-x');
  check('deleteWorker cascades interviews, unlinks complaints',
    !t.interviews.some((i) => i.id === 'int-x') && t.complaints.find((c) => c.id === 'cmp-x').workerId === '');
  const p = createPlacement(t, { workerId: 'wrk-10', householdId: 'hou-10', salary: 40000 });
  deletePlacement(t, p.id);
  check('deletePlacement (no money) frees worker + household',
    t.workers.find((w) => w.id === 'wrk-10').status === 'Available' &&
    t.households.find((h) => h.id === 'hou-10').status === 'Open' &&
    !t.placements.some((x) => x.id === p.id));
}
check('CSV formula injection neutralised', toCSV([['=2+5', '+cmd', '@x', 'normal']]).includes(`"'=2+5"`) &&
  toCSV([['=2+5']]).startsWith(`"'=`));
check('normalizeState repairs corrupt shape', (() => {
  const n = normalizeState({ workers: 'nope', settings: { agencyName: 'X' } });
  return Array.isArray(n.workers) && n.settings.agencyName === 'X' && n.settings.defaultGuaranteeDays === 30;
})());
check('normalizeState null -> empty', normalizeState(null).workers.length === 0 && emptyState().placements.length === 0);
check('chat replacement intent beats worker intent',
  offlineAnswer(s, 'Which replacement worker left?', 'operator', now).includes('Replacements in progress'));
check('chat guarantees-due is not a commission answer',
  offlineAnswer(s, 'Guarantees due this week?', 'operator', now).includes('Guarantees expiring'));
check('public signup blocked after owner exists (source)', auth.includes('already has an owner account'));
check('session validated against accounts (source)', auth.includes('role always comes from the account'));
check('last owner cannot be removed (source)', auth.includes('Never remove the last owner'));
check('future attendance blocked (source)', app.includes('Future dates cannot be marked'));
check('duplicate CNIC guard (source)', app.includes('CNIC already exists'));
check('synchronous update so validation errors surface (source)', app.includes('structuredClone(data)'));

console.log(`\n${pass} PASS, ${fail} FAIL`);
console.log(`Demo reconciliation: workers 16 (6 available / 9 placed / 1 on leave), households 11 (9 placed / 2 open), active placements 9, guarantees expiring ${d.expiringThisWeek}, replacements in progress ${d.replacementsInProgress}`);
console.log(`Commissions: total Rs ${c.total.toLocaleString('en-PK')} = received Rs ${c.received.toLocaleString('en-PK')} + due Rs ${c.due.toLocaleString('en-PK')}`);
console.log(`Salaries ${month}: billed Rs ${sal.billed.toLocaleString('en-PK')} = paid Rs ${sal.paid.toLocaleString('en-PK')} + balance Rs ${sal.balance.toLocaleString('en-PK')}`);
process.exit(fail ? 1 : 0);
