// Domestic Staff Agency Desk — data model, demo seed, pure calculations.
// Pure functions here are unit-verified by scripts/verify.mjs (no DOM needed).

export const MODULES = [
  { path: '/dashboard', label: 'Dashboard', roles: ['owner', 'operator'] },
  { path: '/workers', label: 'Workers', roles: ['owner', 'operator'] },
  { path: '/households', label: 'Households', roles: ['owner', 'operator'] },
  { path: '/placements', label: 'Placements', roles: ['owner', 'operator'] },
  { path: '/replacements', label: 'Replacements', roles: ['owner', 'operator'] },
  { path: '/interviews', label: 'Interviews & Trials', roles: ['owner', 'operator'] },
  { path: '/attendance', label: 'Attendance', roles: ['owner', 'operator'] },
  { path: '/guarantees', label: 'Guarantees', roles: ['owner', 'operator'] },
  { path: '/complaints', label: 'Complaints & Feedback', roles: ['owner', 'operator'] },
  { path: '/salary', label: 'Salary Tracking', roles: ['owner'] },
  { path: '/commissions', label: 'Commissions & Money', roles: ['owner'] },
  { path: '/reports', label: 'Reports', roles: ['owner', 'operator'] },
  { path: '/staff', label: 'Staff & Roles', roles: ['owner'] },
  { path: '/settings', label: 'Settings', roles: ['owner'] },
];

export const roleCan = (role, path) => {
  const m = MODULES.find((x) => x.path === path);
  return !!m && m.roles.includes(role);
};
export const homeFor = () => '/dashboard';
export const isOwner = (role) => role === 'owner';

export const WORKER_ROLES = ['maid', 'driver', 'cook', 'nanny', 'guard'];
export const WORKER_STATUSES = ['Available', 'Placed', 'On leave'];
export const HOUSEHOLD_STATUSES = ['Open', 'Matched', 'Placed'];

export const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 9)}`;
export const fmtRs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const todayKey = (d = new Date()) => {
  const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 10);
};
export const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00`); d.setDate(d.getDate() + days);
  return todayKey(d);
};
export const diffDays = (fromStr, toStr) =>
  Math.round((new Date(`${toStr}T00:00:00`) - new Date(`${fromStr}T00:00:00`)) / 86400000);
export const monthKey = (d = new Date()) => todayKey(d).slice(0, 7);

export function emptyState() {
  return {
    workers: [], households: [], placements: [], replacements: [],
    interviews: [], attendance: [], salaryRecords: [], complaints: [],
    settings: {
      agencyName: 'My Domestic Staff Agency', city: 'Lahore',
      defaultGuaranteeDays: 30, commissionRule: 'one-month',
      commissionFixed: 40000, groqKey: '',
    },
  };
}

export const isValidDateStr = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) &&
  !Number.isNaN(new Date(`${v}T00:00:00`).getTime());

// Merge stored data over defaults so old/corrupt localStorage shapes
// (missing arrays or settings fields) can never crash the app.
export function normalizeState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;
  for (const k of ['workers', 'households', 'placements', 'replacements',
    'interviews', 'attendance', 'salaryRecords', 'complaints'])
    if (Array.isArray(raw[k])) base[k] = raw[k].filter((x) => x && typeof x === 'object');
  if (raw.settings && typeof raw.settings === 'object')
    base.settings = { ...base.settings, ...raw.settings };
  return base;
}

// ---------- lookups ----------
export const workerById = (s, id) => s.workers.find((w) => w.id === id);
export const householdById = (s, id) => s.households.find((h) => h.id === id);
export const placementById = (s, id) => s.placements.find((p) => p.id === id);
export const activePlacements = (s) => s.placements.filter((p) => p.status === 'Active');
export const availableWorkers = (s, role) =>
  s.workers.filter((w) => w.status === 'Available' && (!role || w.role === role));
export const openHouseholds = (s) => s.households.filter((h) => h.status !== 'Placed');

// ---------- guarantee logic ----------
export const guaranteeEnd = (p) => addDays(p.startDate, Number(p.guaranteeDays || 0));
export const guaranteeDaysLeft = (p, today = todayKey()) => diffDays(today, guaranteeEnd(p));
export function guaranteeState(p, today = todayKey()) {
  if (p.status !== 'Active') return 'Closed';
  const left = guaranteeDaysLeft(p, today);
  if (left < 0) return 'Expired';
  if (left <= 7) return 'Expiring this week';
  return 'Active';
}
export const insideGuarantee = (p, date = todayKey()) =>
  p.status === 'Active' && date <= guaranteeEnd(p);
export const guaranteesExpiringThisWeek = (s, today = todayKey()) =>
  activePlacements(s)
    .filter((p) => guaranteeState(p, today) === 'Expiring this week')
    .sort((a, b) => guaranteeEnd(a).localeCompare(guaranteeEnd(b)));

// ---------- money logic ----------
export const commissionStatus = (p) =>
  Number(p.commissionPaid || 0) >= Number(p.commission || 0) ? 'Received' : 'Due';
export function commissionTotals(s, month) {
  const rows = s.placements.filter((p) => !month || String(p.startDate || '').slice(0, 7) === month);
  const total = rows.reduce((a, p) => a + Number(p.commission || 0), 0);
  const received = rows.reduce((a, p) => a + Math.min(Number(p.commissionPaid || 0), Number(p.commission || 0)), 0);
  return { total, received, due: total - received, rows: rows.length };
}
export const salaryStatus = (r, today = todayKey()) =>
  Number(r.paidAmount || 0) >= Number(r.amount || 0) ? 'Paid'
    : Number(r.paidAmount || 0) > 0 ? 'Part paid'
    : r.dueDate < today ? 'Overdue' : 'Due';
export function salaryTotals(s, month) {
  const rows = s.salaryRecords.filter((r) => !month || r.month === month);
  const billed = rows.reduce((a, r) => a + Number(r.amount || 0), 0);
  const paid = rows.reduce((a, r) => a + Math.min(Number(r.paidAmount || 0), Number(r.amount || 0)), 0);
  return { billed, paid, balance: billed - paid, rows: rows.length };
}
export function suggestedCommission(settings, salary) {
  if (settings.commissionRule === 'fixed') return Number(settings.commissionFixed || 0);
  if (settings.commissionRule === 'half-month') return Math.round(Number(salary || 0) / 2);
  return Number(salary || 0); // one-month
}

// ---------- replacements ----------
export const replacementCountFor = (s, householdId) =>
  s.replacements.filter((r) => r.householdId === householdId).length;
export const flaggedHouseholds = (s) =>
  s.households.filter((h) => replacementCountFor(s, h.id) >= 3);

// Close an active placement. Worker goes back to Available; household back
// to Open (unless another active placement covers it). Mutates state `s`.
export function closePlacement(s, placementId, { endDate = todayKey(), reason = '' } = {}) {
  const p = placementById(s, placementId);
  if (!p || p.status !== 'Active') throw new Error('Placement is not active.');
  p.status = 'Closed'; p.endDate = endDate; p.closeReason = reason;
  const w = workerById(s, p.workerId);
  if (w && !activePlacements(s).some((x) => x.workerId === w.id)) w.status = 'Available';
  const h = householdById(s, p.householdId);
  if (h && !activePlacements(s).some((x) => x.householdId === h.id)) h.status = 'Open';
  return p;
}

// Create a placement, enforcing one active placement per worker/household.
export function createPlacement(s, fields) {
  const w = workerById(s, fields.workerId);
  const h = householdById(s, fields.householdId);
  if (!w) throw new Error('Choose a worker.');
  if (!h) throw new Error('Choose a household.');
  if (activePlacements(s).some((p) => p.workerId === w.id))
    throw new Error(`${w.name} already has an active placement.`);
  if (activePlacements(s).some((p) => p.householdId === h.id))
    throw new Error(`${h.name} already has an active placement. Close it first.`);
  if (w.status !== 'Available')
    throw new Error(`${w.name} is ${w.status}, not Available. Mark the worker Available before placing.`);
  const salary = Number(fields.salary ?? w.expectedSalary ?? 0);
  const commission = Number(fields.commission ?? suggestedCommission(s.settings, salary));
  const commissionPaid = Number(fields.commissionPaid || 0);
  const guaranteeDays = Number(fields.guaranteeDays ?? s.settings.defaultGuaranteeDays ?? 30);
  const startDate = fields.startDate || todayKey();
  if (!isValidDateStr(startDate)) throw new Error('Start date is not a valid date.');
  if (!(salary > 0)) throw new Error('Monthly salary must be more than Rs 0.');
  if (!(commission >= 0)) throw new Error('Commission cannot be negative.');
  if (!(commissionPaid >= 0) || commissionPaid > commission)
    throw new Error('Commission already received cannot exceed the commission.');
  if (!(guaranteeDays >= 0 && guaranteeDays <= 365)) throw new Error('Guarantee days must be between 0 and 365.');
  const p = {
    id: fields.id || uid('plc'), workerId: w.id, householdId: h.id,
    startDate, endDate: '', closeReason: '',
    salary, commission, commissionPaid, guaranteeDays,
    status: 'Active', isReplacement: !!fields.isReplacement,
  };
  s.placements.push(p);
  w.status = 'Placed'; h.status = 'Placed';
  return p;
}

// Start a replacement: worker left inside the guarantee window. Old
// placement closes with a reason; replacement stays "In progress" until a
// new worker is matched. Free replacement => no new commission.
export function startReplacement(s, placementId, { reason = 'Worker left', date = todayKey() } = {}) {
  const p = placementById(s, placementId);
  if (!p || p.status !== 'Active') throw new Error('Placement is not active.');
  if (!insideGuarantee(p, date))
    throw new Error('Guarantee period has ended. Close the placement and create a new paid placement instead.');
  if (s.replacements.some((r) => r.oldPlacementId === p.id && r.status === 'In progress'))
    throw new Error('A replacement is already in progress for this placement.');
  const rec = {
    id: uid('rep'), householdId: p.householdId, oldPlacementId: p.id,
    oldWorkerId: p.workerId, newWorkerId: '', newPlacementId: '',
    reason, requestedDate: date, completedDate: '', status: 'In progress',
  };
  s.replacements.push(rec);
  closePlacement(s, p.id, { endDate: date, reason: `Replacement: ${reason}` });
  return rec;
}

// Complete an in-progress replacement with a new available worker.
export function completeReplacement(s, replacementId, newWorkerId, { date = todayKey(), salary } = {}) {
  const rec = s.replacements.find((r) => r.id === replacementId);
  if (!rec || rec.status !== 'In progress') throw new Error('Replacement is not in progress.');
  const w = workerById(s, newWorkerId);
  if (!w) throw new Error('Choose the replacement worker.');
  if (w.status !== 'Available') throw new Error(`${w.name} is not Available.`);
  const old = placementById(s, rec.oldPlacementId);
  const p = createPlacement(s, {
    workerId: w.id, householdId: rec.householdId, startDate: date,
    salary: salary ?? old?.salary ?? w.expectedSalary,
    commission: 0, commissionPaid: 0, isReplacement: true,
  });
  rec.newWorkerId = w.id; rec.newPlacementId = p.id;
  rec.completedDate = date; rec.status = 'Completed';
  return { replacement: rec, placement: p };
}

// One-tap replacement from an active placement inside guarantee.
export function replacePlacement(s, placementId, newWorkerId, { reason = 'Worker left', date = todayKey(), salary } = {}) {
  const rec = startReplacement(s, placementId, { reason, date });
  return completeReplacement(s, rec.id, newWorkerId, { date, salary });
}

// Edit a placement's money/dates with validation. Commission can never drop
// below what was already received; a salary change syncs the current
// month's salary record so billed/paid/balance always reconcile.
export function updatePlacement(s, placementId, fields, today = todayKey()) {
  const p = placementById(s, placementId);
  if (!p) throw new Error('Placement not found.');
  const salary = Number(fields.salary ?? p.salary);
  const commission = Number(fields.commission ?? p.commission);
  const guaranteeDays = Number(fields.guaranteeDays ?? p.guaranteeDays);
  const startDate = fields.startDate || p.startDate;
  if (!isValidDateStr(startDate)) throw new Error('Start date is not a valid date.');
  if (!(salary > 0)) throw new Error('Monthly salary must be more than Rs 0.');
  if (!(commission >= 0)) throw new Error('Commission cannot be negative.');
  if (commission < Number(p.commissionPaid || 0))
    throw new Error(`Commission cannot be less than Rs ${Number(p.commissionPaid).toLocaleString('en-PK')} already received.`);
  if (!(guaranteeDays >= 0 && guaranteeDays <= 365)) throw new Error('Guarantee days must be between 0 and 365.');
  p.startDate = startDate; p.salary = salary; p.commission = commission; p.guaranteeDays = guaranteeDays;
  const rec = s.salaryRecords.find((r) => r.placementId === p.id && r.month === today.slice(0, 7));
  if (rec) { rec.amount = salary; rec.paidAmount = Math.min(Number(rec.paidAmount || 0), salary); }
  return p;
}

// Delete guards: records with placement/money history are never deleted
// (that would orphan commissions, salaries and replacement history).
// Linked day-to-day records cascade instead of dangling.
export function deleteWorker(s, workerId) {
  const w = workerById(s, workerId);
  if (!w) throw new Error('Worker not found.');
  if (s.placements.some((p) => p.workerId === workerId) ||
      s.replacements.some((r) => r.oldWorkerId === workerId || r.newWorkerId === workerId))
    throw new Error(`${w.name} has placement history and cannot be deleted. Mark the worker On leave instead.`);
  s.interviews = s.interviews.filter((i) => i.workerId !== workerId);
  s.attendance = s.attendance.filter((a) => a.workerId !== workerId);
  s.complaints.forEach((c) => { if (c.workerId === workerId) c.workerId = ''; });
  s.workers = s.workers.filter((x) => x.id !== workerId);
}
export function deleteHousehold(s, householdId) {
  const h = householdById(s, householdId);
  if (!h) throw new Error('Household not found.');
  if (s.placements.some((p) => p.householdId === householdId) ||
      s.replacements.some((r) => r.householdId === householdId))
    throw new Error(`${h.name} has placement history and cannot be deleted.`);
  s.interviews = s.interviews.filter((i) => i.householdId !== householdId);
  s.complaints = s.complaints.filter((c) => c.householdId !== householdId);
  s.households = s.households.filter((x) => x.id !== householdId);
}
export function deletePlacement(s, placementId) {
  const p = placementById(s, placementId);
  if (!p) throw new Error('Placement not found.');
  if (s.replacements.some((r) => r.oldPlacementId === placementId || r.newPlacementId === placementId))
    throw new Error('This placement is part of a replacement record and cannot be deleted.');
  if (Number(p.commissionPaid || 0) > 0 ||
      s.salaryRecords.some((r) => r.placementId === placementId && Number(r.paidAmount || 0) > 0))
    throw new Error('Money was already received/paid on this placement, so it cannot be deleted. Close it instead.');
  if (p.status === 'Active') closePlacement(s, p.id, { reason: 'Deleted' });
  s.salaryRecords = s.salaryRecords.filter((r) => r.placementId !== placementId);
  s.attendance = s.attendance.filter((a) => a.placementId !== placementId);
  s.placements = s.placements.filter((x) => x.id !== placementId);
}

// ---------- interviews ----------
const toMins = (t) => { const [h, m] = String(t || '00:00').split(':').map(Number); return h * 60 + (m || 0); };
export function interviewConflict(s, candidate, ignoreId) {
  const start = toMins(candidate.time);
  const end = start + Number(candidate.durationMins || 60);
  return s.interviews.find((i) =>
    i.id !== ignoreId && i.workerId === candidate.workerId &&
    i.date === candidate.date && i.status === 'Scheduled' &&
    start < toMins(i.time) + Number(i.durationMins || 60) && toMins(i.time) < end) || null;
}

// ---------- attendance ----------
export function attendanceSummary(s, workerId, month = monthKey()) {
  const rows = s.attendance.filter((a) => a.workerId === workerId && String(a.date || '').slice(0, 7) === month);
  const present = rows.filter((a) => a.status === 'Present').length;
  const absent = rows.filter((a) => a.status === 'Absent').length;
  const leave = rows.filter((a) => a.status === 'Leave').length;
  const marked = rows.length;
  return { present, absent, leave, marked, pct: marked ? Math.round((present / marked) * 100) : 0 };
}

// ---------- dashboard ----------
export function dashboardStats(s, now = new Date()) {
  const today = todayKey(now); const month = today.slice(0, 7);
  return {
    workers: s.workers.length,
    available: s.workers.filter((w) => w.status === 'Available').length,
    placedWorkers: s.workers.filter((w) => w.status === 'Placed').length,
    onLeave: s.workers.filter((w) => w.status === 'On leave').length,
    households: s.households.length,
    openHouseholds: openHouseholds(s).length,
    activePlacements: activePlacements(s).length,
    placementsThisMonth: s.placements.filter((p) => String(p.startDate || '').slice(0, 7) === month).length,
    expiringThisWeek: guaranteesExpiringThisWeek(s, today).length,
    replacementsInProgress: s.replacements.filter((r) => r.status === 'In progress').length,
    flaggedHouseholds: flaggedHouseholds(s).length,
    interviewsUpcoming: s.interviews.filter((i) => i.status === 'Scheduled' && i.date >= today).length,
    openComplaints: s.complaints.filter((c) => c.type === 'Complaint' && c.status !== 'Resolved').length,
    commissions: commissionTotals(s),
    commissionsThisMonth: commissionTotals(s, month),
    salary: salaryTotals(s, month),
  };
}

// ---------- CSV ----------
export function toCSV(rows) {
  // Neutralise spreadsheet formula injection (=, +, -, @ leading cells).
  const esc = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  };
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}
export function placementRegisterCSV(s, { includeMoney = true } = {}) {
  const head = ['Worker', 'Role', 'Household', 'Area', 'Start Date', 'End Date', 'Monthly Salary',
    ...(includeMoney ? ['Commission', 'Commission Paid', 'Commission Status'] : []),
    'Guarantee Days', 'Guarantee Ends', 'Status', 'Replacement'];
  return toCSV([head, ...s.placements.map((p) => {
    const w = workerById(s, p.workerId); const h = householdById(s, p.householdId);
    return [w?.name || '', w?.role || '', h?.name || '', h?.area || '', p.startDate, p.endDate || '',
      p.salary, ...(includeMoney ? [p.commission, p.commissionPaid, commissionStatus(p)] : []),
      p.guaranteeDays, guaranteeEnd(p), p.status, p.isReplacement ? 'Yes' : 'No'];
  })]);
}
export function commissionReportCSV(s, month) {
  const rows = s.placements.filter((p) => !month || String(p.startDate || '').slice(0, 7) === month);
  return toCSV([
    ['Start Date', 'Worker', 'Household', 'Commission', 'Received', 'Due', 'Status'],
    ...rows.map((p) => [p.startDate, workerById(s, p.workerId)?.name || '',
      householdById(s, p.householdId)?.name || '', p.commission,
      Math.min(p.commissionPaid, p.commission), Math.max(0, p.commission - p.commissionPaid),
      commissionStatus(p)]),
  ]);
}
export function workersCSV(s) {
  return toCSV([
    ['Name', 'Role', 'Skills', 'Expected Salary', 'Experience (years)', 'CNIC Verified', 'Police Verified', 'Status'],
    ...s.workers.map((w) => [w.name, w.role, w.skills, w.expectedSalary, w.experienceYears,
      w.cnicVerified ? 'Yes' : 'No', w.policeVerified ? 'Yes' : 'No', w.status]),
  ]);
}

// ---------- demo seed (Lahore agency) ----------
// 16 workers, 11 households, 9 active placements, 2 guarantees expiring
// this week, 1 replacement in progress. All numbers reconcile.
export function demoState(now = new Date()) {
  const s = emptyState();
  const today = todayKey(now);
  const d = (offset) => addDays(today, offset);
  const month = today.slice(0, 7);
  s.settings = {
    agencyName: 'Bharosa Domestic Staff Agency', city: 'Lahore',
    defaultGuaranteeDays: 30, commissionRule: 'one-month',
    commissionFixed: 40000, groqKey: '',
  };

  const W = (id, name, role, skills, salary, exp, cnicV, policeV, status, i) => ({
    id, name, role, skills, expectedSalary: salary, experienceYears: exp,
    cnic: `35202-${1000000 + i * 137}-1`, phone: `0300-${1000000 + i * 111}`,
    cnicVerified: cnicV, policeVerified: policeV, status, notes: '',
  });
  s.workers = [
    W('wrk-1', 'Fatima Bibi', 'maid', 'Full house cleaning, laundry, ironing', 45000, 6, true, true, 'Placed', 1),
    W('wrk-2', 'Shazia Parveen', 'maid', 'Cleaning, kitchen help', 40000, 4, true, true, 'Placed', 2),
    W('wrk-3', 'Naseem Akhtar', 'cook', 'Desi cooking, baking, dawat menus', 55000, 9, true, true, 'Placed', 3),
    W('wrk-4', 'Muhammad Aslam', 'driver', 'Automatic and manual, city routes', 60000, 11, true, true, 'Placed', 4),
    W('wrk-5', 'Rashid Mehmood', 'driver', 'Long route, school pick and drop', 65000, 14, true, true, 'Placed', 5),
    W('wrk-6', 'Imran Shah', 'guard', 'Gate duty, night shift, ex-army', 50000, 8, true, true, 'Placed', 6),
    W('wrk-7', 'Ayesha Khan', 'nanny', 'Infant care, homework help', 50000, 5, true, false, 'Placed', 7),
    W('wrk-8', 'Zainab Tariq', 'nanny', 'Toddler care, meal prep for children', 48000, 3, true, true, 'Placed', 8),
    W('wrk-9', 'Allah Ditta', 'cook', 'BBQ, Chinese, continental', 60000, 12, true, true, 'Placed', 9),
    W('wrk-10', 'Rubina Shaheen', 'maid', 'Cleaning, washing', 38000, 2, true, false, 'Available', 10),
    W('wrk-11', 'Saima Noor', 'maid', 'Deep cleaning, cooking help', 42000, 5, true, true, 'Available', 11),
    W('wrk-12', 'Khalid Hussain', 'driver', 'Automatic, DHA and Cantt routes', 58000, 7, true, true, 'Available', 12),
    W('wrk-13', 'Bushra Iqbal', 'cook', 'Home-style desi, roti and paratha', 52000, 7, false, false, 'Available', 13),
    W('wrk-14', 'Nadia Aslam', 'nanny', 'School-age children, activity planning', 45000, 4, true, true, 'Available', 14),
    W('wrk-15', 'Tariq Aziz', 'guard', 'Day shift, visitor log', 48000, 6, true, false, 'Available', 15),
    W('wrk-16', 'Parveen Akhtar', 'maid', 'Cleaning, elderly care help', 36000, 10, true, true, 'On leave', 16),
  ];

  const H = (id, name, area, contact, phone, role, salary, timings, status) => ({
    id, name, area, contactName: contact, phone, requiredRole: role,
    salaryOffered: salary, timings, status, notes: '',
  });
  s.households = [
    H('hou-1', 'Ahmed Family', 'DHA Phase 5', 'Mrs Ahmed', '0321-5550101', 'maid', 45000, '8 AM - 6 PM', 'Placed'),
    H('hou-2', 'Khan Family', 'Gulberg III', 'Mr Khan', '0321-5550102', 'maid', 40000, '9 AM - 5 PM', 'Placed'),
    H('hou-3', 'Malik Family', 'Cantt', 'Mrs Malik', '0321-5550103', 'cook', 55000, '7 AM - 9 PM', 'Placed'),
    H('hou-4', 'Sheikh Family', 'Model Town', 'Mr Sheikh', '0321-5550104', 'driver', 60000, '8 AM - 8 PM', 'Placed'),
    H('hou-5', 'Chaudhry Family', 'Johar Town', 'Mr Chaudhry', '0321-5550105', 'driver', 65000, '7 AM - 7 PM', 'Placed'),
    H('hou-6', 'Raza Family', 'Bahria Town', 'Mrs Raza', '0321-5550106', 'guard', 50000, 'Night shift', 'Placed'),
    H('hou-7', 'Iqbal Family', 'Valencia Town', 'Mrs Iqbal', '0321-5550107', 'nanny', 50000, '8 AM - 4 PM', 'Placed'),
    H('hou-8', 'Butt Family', 'Wapda Town', 'Mr Butt', '0321-5550108', 'nanny', 48000, '9 AM - 6 PM', 'Placed'),
    H('hou-9', 'Syed Family', 'Askari 10', 'Mrs Syed', '0321-5550109', 'cook', 60000, '6 AM - 10 PM', 'Placed'),
    H('hou-10', 'Farooq Family', 'Garden Town', 'Mrs Farooq', '0321-5550110', 'maid', 42000, '8 AM - 5 PM', 'Open'),
    H('hou-11', 'Qureshi Family', 'Lake City', 'Mr Qureshi', '0321-5550111', 'driver', 58000, '8 AM - 6 PM', 'Matched'),
  ];

  const P = (id, workerId, householdId, startOff, salary, commission, paid, guaranteeDays, status, extra = {}) => ({
    id, workerId, householdId, startDate: d(startOff), endDate: '', closeReason: '',
    salary, commission, commissionPaid: paid, guaranteeDays, status,
    isReplacement: false, ...extra,
  });
  s.placements = [
    // History: Ahmed Family (hou-1) had 3 replacements -> flagged.
    P('plc-h1a', 'wrk-16', 'hou-1', -100, 40000, 40000, 40000, 30, 'Closed', { endDate: d(-80), closeReason: 'Replacement: Worker left for village' }),
    P('plc-h1b', 'wrk-11', 'hou-1', -80, 42000, 0, 0, 30, 'Closed', { endDate: d(-60), closeReason: 'Replacement: Household not satisfied', isReplacement: true }),
    P('plc-h1c', 'wrk-10', 'hou-1', -60, 38000, 0, 0, 30, 'Closed', { endDate: d(-45), closeReason: 'Replacement: Worker left', isReplacement: true }),
    // History: Malik Family (hou-3) had 1 replacement.
    P('plc-h3a', 'wrk-13', 'hou-3', -75, 52000, 52000, 52000, 60, 'Closed', { endDate: d(-40), closeReason: 'Replacement: Cooking style mismatch' }),
    // Farooq Family (hou-10): worker left inside guarantee, replacement in progress.
    P('plc-h10a', 'wrk-16', 'hou-10', -20, 42000, 42000, 42000, 30, 'Closed', { endDate: d(-2), closeReason: 'Replacement: Worker left without notice' }),
    // 9 active placements. Two guarantees expire this week (plc-2 in 5 days, plc-4 in 2 days).
    P('plc-1', 'wrk-1', 'hou-1', -45, 45000, 0, 0, 60, 'Active', { isReplacement: true }),
    P('plc-2', 'wrk-2', 'hou-2', -25, 40000, 40000, 0, 30, 'Active'),
    P('plc-3', 'wrk-3', 'hou-3', -40, 55000, 0, 0, 60, 'Active', { isReplacement: true }),
    P('plc-4', 'wrk-4', 'hou-4', -28, 60000, 60000, 30000, 30, 'Active'),
    P('plc-5', 'wrk-5', 'hou-5', -90, 65000, 65000, 65000, 60, 'Active'),
    P('plc-6', 'wrk-6', 'hou-6', -15, 50000, 50000, 0, 30, 'Active'),
    P('plc-7', 'wrk-7', 'hou-7', -70, 50000, 50000, 50000, 60, 'Active'),
    P('plc-8', 'wrk-8', 'hou-8', -10, 48000, 48000, 0, 30, 'Active'),
    P('plc-9', 'wrk-9', 'hou-9', -35, 60000, 60000, 60000, 60, 'Active'),
  ];

  s.replacements = [
    { id: 'rep-1', householdId: 'hou-1', oldPlacementId: 'plc-h1a', oldWorkerId: 'wrk-16', newWorkerId: 'wrk-11', newPlacementId: 'plc-h1b', reason: 'Worker left for village', requestedDate: d(-80), completedDate: d(-80), status: 'Completed' },
    { id: 'rep-2', householdId: 'hou-1', oldPlacementId: 'plc-h1b', oldWorkerId: 'wrk-11', newWorkerId: 'wrk-10', newPlacementId: 'plc-h1c', reason: 'Household not satisfied', requestedDate: d(-60), completedDate: d(-60), status: 'Completed' },
    { id: 'rep-3', householdId: 'hou-1', oldPlacementId: 'plc-h1c', oldWorkerId: 'wrk-10', newWorkerId: 'wrk-1', newPlacementId: 'plc-1', reason: 'Worker left', requestedDate: d(-45), completedDate: d(-45), status: 'Completed' },
    { id: 'rep-4', householdId: 'hou-3', oldPlacementId: 'plc-h3a', oldWorkerId: 'wrk-13', newWorkerId: 'wrk-3', newPlacementId: 'plc-3', reason: 'Cooking style mismatch', requestedDate: d(-40), completedDate: d(-40), status: 'Completed' },
    { id: 'rep-5', householdId: 'hou-10', oldPlacementId: 'plc-h10a', oldWorkerId: 'wrk-16', newWorkerId: '', newPlacementId: '', reason: 'Worker left without notice', requestedDate: d(-2), completedDate: '', status: 'In progress' },
  ];

  s.interviews = [
    { id: 'int-1', workerId: 'wrk-11', householdId: 'hou-10', type: 'Interview', date: d(1), time: '11:00', durationMins: 60, status: 'Scheduled', outcome: 'Pending', notes: 'Replacement candidate for Farooq Family.' },
    { id: 'int-2', workerId: 'wrk-12', householdId: 'hou-11', type: 'Trial', date: d(2), time: '10:00', durationMins: 120, status: 'Scheduled', outcome: 'Pending', notes: 'Two-hour driving trial, Lake City to Gulberg.' },
    { id: 'int-3', workerId: 'wrk-10', householdId: 'hou-10', type: 'Interview', date: d(-1), time: '12:00', durationMins: 60, status: 'Completed', outcome: 'Rejected', notes: 'Household wants more experience.' },
    { id: 'int-4', workerId: 'wrk-14', householdId: 'hou-7', type: 'Interview', date: d(-12), time: '10:30', durationMins: 60, status: 'Completed', outcome: 'Rejected', notes: 'Ayesha Khan selected instead.' },
    { id: 'int-5', workerId: 'wrk-15', householdId: 'hou-6', type: 'Interview', date: d(3), time: '16:00', durationMins: 60, status: 'Scheduled', outcome: 'Pending', notes: 'Backup guard interview.' },
  ];

  // Salary records for the current month, one per active placement.
  // Billed 473,000; paid 319,000; balance 154,000.
  const paidMap = { 'plc-1': 45000, 'plc-2': 20000, 'plc-3': 55000, 'plc-4': 0, 'plc-5': 65000, 'plc-6': 0, 'plc-7': 50000, 'plc-8': 24000, 'plc-9': 60000 };
  s.salaryRecords = activePlacements(s).map((p, i) => ({
    id: `sal-${i + 1}`, placementId: p.id, month, amount: p.salary,
    paidAmount: paidMap[p.id] ?? 0, dueDate: `${month}-05`,
    paidOn: paidMap[p.id] ? `${month}-04` : '', method: paidMap[p.id] ? 'Cash' : '', note: '',
  }));

  // Attendance: last 10 days for placed workers, deterministic pattern.
  activePlacements(s).forEach((p, wi) => {
    for (let back = 9; back >= 0; back--) {
      const date = d(-back);
      if (date.slice(0, 7) !== month && back > 0) continue;
      s.attendance.push({
        id: `att-${p.workerId}-${date}`, workerId: p.workerId, placementId: p.id, date,
        status: (wi + back) % 13 === 0 ? 'Absent' : (wi + back) % 17 === 0 ? 'Leave' : 'Present',
      });
    }
  });

  s.complaints = [
    { id: 'cmp-1', type: 'Complaint', householdId: 'hou-2', workerId: 'wrk-2', category: 'Punctuality', text: 'Maid arrived late three times this week.', rating: 0, status: 'Open', createdDate: d(-1) },
    { id: 'cmp-2', type: 'Complaint', householdId: 'hou-7', workerId: 'wrk-7', category: 'Mobile phone use', text: 'Nanny uses mobile phone while watching the baby.', rating: 0, status: 'In progress', createdDate: d(-3) },
    { id: 'cmp-3', type: 'Feedback', householdId: 'hou-5', workerId: 'wrk-5', category: 'Driving', text: 'Excellent driver, children reach school on time daily.', rating: 5, status: 'Resolved', createdDate: d(-6) },
    { id: 'cmp-4', type: 'Feedback', householdId: 'hou-9', workerId: 'wrk-9', category: 'Cooking', text: 'Dawat dinner was outstanding. Highly recommended cook.', rating: 5, status: 'Resolved', createdDate: d(-9) },
  ];
  return s;
}
