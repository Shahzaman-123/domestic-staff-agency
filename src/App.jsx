import { useEffect, useRef, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, Link } from 'react-router-dom';
import {
  MODULES, roleCan, homeFor, isOwner, emptyState, demoState, dashboardStats,
  workerById, householdById, activePlacements, availableWorkers, openHouseholds,
  guaranteeEnd, guaranteeDaysLeft, guaranteeState, guaranteesExpiringThisWeek,
  insideGuarantee, commissionStatus, commissionTotals, salaryStatus, salaryTotals,
  suggestedCommission, replacementCountFor, flaggedHouseholds, closePlacement,
  createPlacement, startReplacement, completeReplacement, replacePlacement,
  interviewConflict, attendanceSummary, placementRegisterCSV, commissionReportCSV,
  updatePlacement, deleteWorker, deleteHousehold, deletePlacement, normalizeState,
  workersCSV, fmtRs, cap, todayKey, monthKey, uid, WORKER_ROLES,
  WORKER_STATUSES, HOUSEHOLD_STATUSES,
} from './lib/store.js';
import { getSession, signUp, signIn, signInGoogle, logOut, listAccounts, createStaffAccount, removeAccount, firebaseReady } from './lib/auth.js';
import { askAssistant } from './lib/chat.js';

const DATA_KEY = 'domestic-data-v1';
function loadData() {
  try { return normalizeState(JSON.parse(localStorage.getItem(DATA_KEY))); }
  catch { return emptyState(); }
}

const btn = 'rounded-lg bg-[#5b7a5e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3f5a43] disabled:opacity-50';
const btnGhost = 'rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-50 disabled:opacity-50';
const btnDanger = 'rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm';
const card = 'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm';
const badge = (tone) => `inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`;
const TONES = {
  green: 'bg-[#e6efe4] text-[#3f5a43]', amber: 'bg-amber-100 text-amber-800',
  red: 'bg-red-100 text-red-700', stone: 'bg-stone-100 text-stone-600',
  blue: 'bg-sky-100 text-sky-800',
};
const statusTone = (st) => ({
  Available: TONES.green, Placed: TONES.blue, 'On leave': TONES.amber,
  Open: TONES.amber, Matched: TONES.blue, Active: TONES.green, Closed: TONES.stone,
  Due: TONES.amber, Received: TONES.green, Paid: TONES.green, 'Part paid': TONES.amber,
  Overdue: TONES.red, 'In progress': TONES.amber, Completed: TONES.green,
  Scheduled: TONES.blue, Cancelled: TONES.stone, Resolved: TONES.green,
  'Expiring this week': TONES.red, Expired: TONES.stone, Present: TONES.green,
  Absent: TONES.red, Leave: TONES.amber,
}[st] || TONES.stone);
const Badge = ({ children }) => <span className={badge(statusTone(children))}>{children}</span>;

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

// Double-submit guard: a double-click / double Enter can never create a
// duplicate record. Returns [busy, run] where run(fn) executes fn once.
function useSubmitGuard() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = (fn) => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { fn(); } finally { setTimeout(() => { lock.current = false; setBusy(false); }, 600); }
  };
  return [busy, run];
}
function EmptyState({ title, hint }) {
  return <div className={`${card} text-center`}><p className="font-semibold">{title}</p><p className="mt-1 text-sm text-stone-500">{hint}</p></div>;
}
function PageHead({ title, sub, children }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-bold">{title}</h1>{sub && <p className="mt-1 text-sm text-stone-500">{sub}</p>}</div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
const Field = ({ label, children }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium text-stone-600">{label}</span>{children}</label>
);
const confirmDelete = (what) => window.confirm(`Delete ${what}? This cannot be undone.`);

export default function App() {
  const [session, setSessionState] = useState(() => getSession());
  const [data, setData] = useState(loadData);
  useEffect(() => { localStorage.setItem(DATA_KEY, JSON.stringify(data)); }, [data]);
  const update = (fn) => { const next = structuredClone(data); fn(next); setData(next); };
  const [printDoc, setPrintDoc] = useState(null);
  const print = (doc) => { setPrintDoc(doc); setTimeout(() => window.print(), 80); };
  const ctx = { data, update, session, setSessionState, print, printDoc };

  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to={homeFor(session.role)} replace /> : <AuthPage mode="login" {...ctx} />} />
      <Route path="/signup" element={session ? <Navigate to={homeFor(session.role)} replace /> : <AuthPage mode="signup" {...ctx} />} />
      <Route path="/*" element={session ? <Shell {...ctx} /> : <Navigate to="/login" replace />} />
    </Routes>
  );
}

function AuthPage({ mode, setSessionState }) {
  const nav = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault(); if (busy) return;
    setError(''); setBusy(true);
    try {
      if (mode === 'signup') {
        const { session, notice: n } = await signUp(form);
        setNotice(n); setSessionState(session); nav(homeFor(session.role));
      } else {
        const session = await signIn(form);
        setSessionState(session); nav(homeFor(session.role));
      }
    } catch (err) { setError(err.message.replace('Firebase: ', '')); }
    setBusy(false);
  }
  async function google() {
    if (busy) return;
    setError(''); setBusy(true);
    try { const s = await signInGoogle(); setSessionState(s); nav(homeFor(s.role)); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
      <div className={card}>
        <img src="/favicon.svg" alt="" className="h-14 w-14 rounded-2xl" />
        <h1 className="mt-3 text-xl font-bold">Domestic Staff Agency Desk</h1>
        <p className="mt-1 text-sm text-stone-500">
          {mode === 'signup'
            ? 'Create the owner account with your own email. The first account becomes the agency owner.'
            : 'Sign in to manage workers, households, placements, replacements and commissions.'}
        </p>
        {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {notice && <p className="mt-4 rounded-lg bg-[#e6efe4] px-3 py-2 text-sm text-[#3f5a43]">{notice}</p>}
        <form onSubmit={submit} className="mt-5 space-y-3">
          {mode === 'signup' && <input className={input} placeholder="Your name" required value={form.name} onChange={set('name')} />}
          <input className={input} type="email" placeholder="Email" required value={form.email} onChange={set('email')} />
          <input className={input} type="password" placeholder="Password (min 6 characters)" required minLength={6} value={form.password} onChange={set('password')} />
          <button className={`${btn} w-full`} disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create owner account' : 'Sign in'}</button>
        </form>
        <button onClick={google} disabled={busy} className={`${btnGhost} mt-3 w-full py-2`}>Sign in with Google</button>
        {!firebaseReady && <p className="mt-2 text-center text-xs text-stone-400">Google sign-in and email verification activate once Firebase is connected. Email accounts work now.</p>}
        <p className="mt-4 text-center text-sm text-stone-500">
          {mode === 'signup'
            ? <>Already have an account? <Link className="font-semibold text-[#3f5a43]" to="/login">Sign in</Link></>
            : <>New agency? <Link className="font-semibold text-[#3f5a43]" to="/signup">Create owner account</Link></>}
        </p>
      </div>
    </div>
  );
}

function Guard({ session, path, children }) {
  if (!roleCan(session.role, path)) return <Navigate to={homeFor(session.role)} replace />;
  return children;
}

function Shell({ data, update, session, setSessionState, print, printDoc }) {
  const nav = useNavigate();
  const links = MODULES.filter((m) => m.roles.includes(session.role));
  async function out() { await logOut(); setSessionState(null); nav('/login'); }
  const g = (path, el) => <Guard session={session} path={path}>{el}</Guard>;
  return (
    <>
    <div className="screen-only flex min-h-screen">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-[#3f5a43] text-white md:flex">
        <div className="p-5">
          <img src="/favicon.svg" alt="" className="mb-3 h-12 w-12 rounded-xl bg-white p-1" />
          <p className="text-lg font-bold leading-tight">{data.settings.agencyName}</p>
          <p className="text-xs text-[#cfe0cb]">{data.settings.city} · Domestic Staff Agency</p>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {links.map((m) => (
            <NavLink key={m.path} to={m.path}
              className={({ isActive }) => `block rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-white font-semibold text-[#3f5a43]' : 'text-[#eef4ec] hover:bg-white/10'}`}>
              {m.label}
            </NavLink>
          ))}
        </nav>
        <div className="p-4 text-xs text-[#cfe0cb]">
          <p className="font-semibold text-white">{session.name}</p>
          <p>{session.email} · {session.role}</p>
          <button onClick={out} className="mt-2 rounded-lg bg-white/10 px-3 py-1.5 font-semibold text-white hover:bg-white/20">Sign out</button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-10 border-b border-stone-200 bg-[#fbfaf6]/95 px-4 py-3 backdrop-blur md:hidden">
          <p className="font-bold text-[#3f5a43]">{data.settings.agencyName}</p>
          <nav className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {links.map((m) => (
              <NavLink key={m.path} to={m.path}
                className={({ isActive }) => `whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${isActive ? 'bg-[#5b7a5e] text-white' : 'border border-stone-200 bg-white text-stone-600'}`}>
                {m.label}
              </NavLink>
            ))}
            <button onClick={out} className="whitespace-nowrap rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-semibold">Sign out</button>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">
          <Routes>
            <Route path="/" element={<Navigate to={homeFor(session.role)} replace />} />
            <Route path="/dashboard" element={g('/dashboard', <Dashboard data={data} update={update} session={session} />)} />
            <Route path="/workers" element={g('/workers', <Workers data={data} update={update} />)} />
            <Route path="/households" element={g('/households', <Households data={data} update={update} />)} />
            <Route path="/placements" element={g('/placements', <Placements data={data} update={update} session={session} print={print} />)} />
            <Route path="/replacements" element={g('/replacements', <Replacements data={data} update={update} />)} />
            <Route path="/interviews" element={g('/interviews', <Interviews data={data} update={update} />)} />
            <Route path="/attendance" element={g('/attendance', <Attendance data={data} update={update} />)} />
            <Route path="/guarantees" element={g('/guarantees', <Guarantees data={data} />)} />
            <Route path="/complaints" element={g('/complaints', <Complaints data={data} update={update} />)} />
            <Route path="/salary" element={g('/salary', <Salary data={data} update={update} print={print} />)} />
            <Route path="/commissions" element={g('/commissions', <Commissions data={data} update={update} print={print} />)} />
            <Route path="/reports" element={g('/reports', <Reports data={data} session={session} print={print} />)} />
            <Route path="/staff" element={g('/staff', <Staff session={session} />)} />
            <Route path="/settings" element={g('/settings', <Settings data={data} update={update} />)} />
            <Route path="*" element={<Navigate to={homeFor(session.role)} replace />} />
          </Routes>
          <footer className="mt-10 border-t border-stone-200 pt-4 text-center text-xs text-stone-400">
            {data.settings.agencyName} · Workers, households, placements, replacements and commissions in one place.
          </footer>
        </main>
      </div>
      <ChatWidget data={data} session={session} />
    </div>
    {printDoc && (
      <div className="print-only">
        <div className="print-head">
          <img src="/favicon.svg" alt="" />
          <div>
            <h1>{data.settings.agencyName}</h1>
            <p className="print-agency-sub">{data.settings.city} · Domestic Staff Agency</p>
          </div>
        </div>
        <h2 className="print-title">{printDoc.title}</h2>
        {printDoc.subtitle && <p className="print-sub">{printDoc.subtitle}</p>}
        <table>
          <thead><tr>{printDoc.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{printDoc.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          {printDoc.totalRow && (
            <tfoot><tr className="print-total">{printDoc.totalRow.map((c, j) => <td key={j}>{c}</td>)}</tr></tfoot>
          )}
        </table>
        {printDoc.foot && <p className="print-foot">{printDoc.foot}</p>}
        {printDoc.signatures && (
          <div className="print-signatures">
            {printDoc.signatures.map((label) => (
              <div key={label} className="print-signature">
                <span className="print-signature-line" />
                <span>{label} signature</span>
                <span className="print-signature-date">Date: _______________</span>
              </div>
            ))}
          </div>
        )}
        <p className="print-foot">Printed {new Date().toLocaleString('en-GB')}</p>
      </div>
    )}
    </>
  );
}

function Dashboard({ data, update, session }) {
  const d = dashboardStats(data);
  const owner = isOwner(session.role);
  const [busy, run] = useSubmitGuard();
  const empty = data.workers.length === 0 && data.households.length === 0;
  const expiring = guaranteesExpiringThisWeek(data);
  const stat = (label, value, hint) => (
    <div className={card}><p className="text-sm text-stone-500">{label}</p>
      <p className="mt-1 text-3xl font-bold">{value}</p>{hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}</div>
  );
  return (
    <>
      <PageHead title="Dashboard" sub={`${data.settings.agencyName} · ${data.settings.city}`}>
        {owner && <button className={btn} disabled={busy} onClick={() => run(() => {
          if (empty || window.confirm('Load demo data? This replaces current agency data.'))
            update((s) => Object.assign(s, demoState()));
        })}>Load demo data</button>}
      </PageHead>
      {empty && <div className="mb-5"><EmptyState title="No agency data yet"
        hint={owner ? 'Add workers and households, or load the demo data to see a working Lahore agency.' : 'Ask the owner to add workers and households or load demo data.'} /></div>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stat('Workers available', d.available, `${d.workers} total · ${d.placedWorkers} placed · ${d.onLeave} on leave`)}
        {stat('Active placements', d.activePlacements, `${d.placementsThisMonth} started this month`)}
        {stat('Open households', d.openHouseholds, `${d.households} households total`)}
        {stat('Guarantees expiring', d.expiringThisWeek, 'Expiring within 7 days')}
        {stat('Replacements in progress', d.replacementsInProgress, d.flaggedHouseholds ? `${d.flaggedHouseholds} household(s) flagged 3+ replacements` : 'No household flagged')}
        {stat('Interviews upcoming', d.interviewsUpcoming, 'Scheduled interviews and trials')}
        {stat('Open complaints', d.openComplaints, 'Complaints not yet resolved')}
        {owner
          ? stat('Commissions due', fmtRs(d.commissions.due), `${fmtRs(d.commissions.received)} received of ${fmtRs(d.commissions.total)}`)
          : stat('Households placed', d.households - d.openHouseholds, 'Money figures are owner-only')}
      </div>
      {owner && (
        <div className={`${card} mt-5`}>
          <h2 className="font-bold">Money this month</h2>
          <p className="mt-2 text-sm text-stone-600">
            Commissions this month: {fmtRs(d.commissionsThisMonth.received)} received, {fmtRs(d.commissionsThisMonth.due)} due
            (total {fmtRs(d.commissionsThisMonth.total)}). Salaries: {fmtRs(d.salary.paid)} paid of {fmtRs(d.salary.billed)} billed,
            balance {fmtRs(d.salary.balance)}.
          </p>
        </div>
      )}
      <div className={`${card} mt-5`}>
        <h2 className="font-bold">Guarantees expiring this week</h2>
        {expiring.length === 0
          ? <p className="mt-2 text-sm text-stone-500">No guarantees expire in the next 7 days.</p>
          : <ul className="mt-2 space-y-2 text-sm">{expiring.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{workerById(data, p.workerId)?.name} at {householdById(data, p.householdId)?.name}</span>
                <span className="text-stone-500">Ends {guaranteeEnd(p)} · {guaranteeDaysLeft(p)} days left</span>
                <Badge>Expiring this week</Badge>
              </li>))}</ul>}
      </div>
    </>
  );
}

function ChatWidget({ data, session }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([{ role: 'assistant', text: 'Assalam-o-Alaikum. Ask me about available workers, open households, guarantees expiring, or replacements.' }]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  async function ask(e) {
    e.preventDefault();
    const question = q.trim(); if (!question || busy) return;
    setQ(''); setBusy(true);
    const history = msgs.filter((m) => m.role === 'user' || m.role === 'assistant');
    setMsgs((m) => [...m, { role: 'user', text: question }]);
    try {
      const { text, source } = await askAssistant(data, question, session.role, history);
      setMsgs((m) => [...m, { role: 'assistant', text, source }]);
    } catch (err) {
      setMsgs((m) => [...m, { role: 'assistant', text: err.message }]);
    }
    setBusy(false);
  }
  if (!open) return (
    <button onClick={() => setOpen(true)}
      className="no-print fixed bottom-5 right-5 z-20 rounded-full bg-[#5b7a5e] px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-[#3f5a43]">
      Agency Assistant
    </button>
  );
  return (
    <div className="no-print fixed bottom-5 right-5 z-20 flex max-h-[75vh] w-[min(92vw,380px)] flex-col rounded-2xl border border-stone-200 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
        <p className="font-bold">Agency Assistant</p>
        <button onClick={() => setOpen(false)} className={btnGhost}>Close</button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {msgs.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'text-right' : ''}>
            <div className={`inline-block whitespace-pre-line rounded-2xl px-3 py-2 text-left ${m.role === 'user' ? 'bg-[#5b7a5e] text-white' : 'bg-[#e6efe4] text-stone-800'}`}>{m.text}</div>
            {m.source && <p className="mt-0.5 text-[11px] text-stone-400">{m.source === 'groq' ? 'Answered by Groq from live data' : 'Answered offline from live data'}</p>}
          </div>
        ))}
        {busy && <p className="text-stone-400">Thinking…</p>}
      </div>
      <form onSubmit={ask} className="flex gap-2 border-t border-stone-100 p-3">
        <input className={input} placeholder="Ask about workers, guarantees…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={btn} disabled={busy}>Ask</button>
      </form>
    </div>
  );
}

function Workers({ data, update }) {
  const blank = { name: '', role: 'maid', skills: '', expectedSalary: '', experienceYears: '', cnic: '', phone: '', cnicVerified: false, policeVerified: false, status: 'Available', notes: '' };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [busy, run] = useSubmitGuard();
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const rows = data.workers.filter((w) =>
    (roleFilter === 'All' || w.role === roleFilter) &&
    (statusFilter === 'All' || w.status === statusFilter) &&
    (`${w.name} ${w.role} ${w.skills}`.toLowerCase().includes(search.toLowerCase())));

  function submit(e) {
    e.preventDefault(); setError('');
    const cnicDigits = String(form.cnic || '').replace(/\D/g, '');
    if (cnicDigits && cnicDigits.length !== 13) { setError('CNIC must be 13 digits (e.g. 35202-0000000-1).'); return; }
    if (cnicDigits && data.workers.some((w) => w.id !== editId && String(w.cnic || '').replace(/\D/g, '') === cnicDigits)) {
      setError('A worker with this CNIC already exists on the roster.'); return;
    }
    const hasActive = editId && activePlacements(data).some((p) => p.workerId === editId);
    if (hasActive && form.status !== 'Placed') { setError('This worker has an active placement, so the status must stay Placed. Close or replace the placement first.'); return; }
    if (!hasActive && form.status === 'Placed') { setError('A worker becomes Placed only through a placement. Choose Available or On leave.'); return; }
    run(() => update((s) => {
      const rec = { ...form, name: form.name.trim(), expectedSalary: Math.max(0, Number(form.expectedSalary || 0)), experienceYears: Math.max(0, Number(form.experienceYears || 0)) };
      if (editId) Object.assign(s.workers.find((w) => w.id === editId), rec);
      else s.workers.push({ id: uid('wrk'), ...rec });
    }));
    setForm(blank); setEditId(null); setShowForm(false);
  }
  const startEdit = (w) => { setForm({ ...w }); setEditId(w.id); setShowForm(true); setError(''); };
  const remove = (w) => {
    if (!confirmDelete(`worker ${w.name}`)) return;
    try { update((s) => deleteWorker(s, w.id)); } catch (err) { window.alert(err.message); }
  };
  const setStatus = (w, status) => update((s) => { s.workers.find((x) => x.id === w.id).status = status; });

  return (
    <>
      <PageHead title="Workers" sub={`${data.workers.length} on roster · ${availableWorkers(data).length} available`}>
        <button className={btnGhost} onClick={() => download('workers.csv', workersCSV(data))}>Export CSV</button>
        <button className={btn} onClick={() => { setForm(blank); setEditId(null); setShowForm(!showForm); setError(''); }}>{showForm ? 'Close form' : 'Add worker'}</button>
      </PageHead>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {showForm && (
        <form onSubmit={submit} className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
          <Field label="Full name"><input className={input} required value={form.name} onChange={set('name')} /></Field>
          <Field label="Role"><select className={input} value={form.role} onChange={set('role')}>{WORKER_ROLES.map((r) => <option key={r} value={r}>{cap(r)}</option>)}</select></Field>
          <Field label="Status"><select className={input} value={form.status} onChange={set('status')}>{WORKER_STATUSES.map((r) => <option key={r}>{r}</option>)}</select></Field>
          <Field label="Skills"><input className={input} placeholder="Cleaning, laundry, ironing" value={form.skills} onChange={set('skills')} /></Field>
          <Field label="Expected salary (Rs / month)"><input className={input} type="number" min="0" required value={form.expectedSalary} onChange={set('expectedSalary')} /></Field>
          <Field label="Experience (years)"><input className={input} type="number" min="0" value={form.experienceYears} onChange={set('experienceYears')} /></Field>
          <Field label="CNIC number"><input className={input} placeholder="35202-0000000-1" value={form.cnic} onChange={set('cnic')} /></Field>
          <Field label="Phone"><input className={input} placeholder="0300-0000000" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Notes"><input className={input} value={form.notes} onChange={set('notes')} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.cnicVerified} onChange={set('cnicVerified')} /> CNIC verified</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.policeVerified} onChange={set('policeVerified')} /> Police verification done</label>
          <div className="flex items-end"><button className={btn} disabled={busy}>{editId ? 'Save changes' : 'Add worker'}</button></div>
        </form>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        <input className={`${input} max-w-xs`} placeholder="Search name, role or skills…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={`${input} w-auto`} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option>All</option>{WORKER_ROLES.map((r) => <option key={r} value={r}>{cap(r)}</option>)}
        </select>
        <select className={`${input} w-auto`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option>All</option>{WORKER_STATUSES.map((r) => <option key={r}>{r}</option>)}
        </select>
      </div>
      {rows.length === 0
        ? <EmptyState title={data.workers.length === 0 ? 'No workers yet' : 'No workers match your search'}
            hint={data.workers.length === 0 ? 'Add your first worker with the Add worker button above.' : 'No worker matches this search or filter. Clear the search or choose All to see the full roster.'} />
        : <div className="grid gap-4 md:grid-cols-2">
            {rows.map((w) => (
              <div key={w.id} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="font-bold">{w.name}</p><p className="text-sm text-stone-500">{cap(w.role)} · {w.experienceYears} yrs experience</p></div>
                  <Badge>{w.status}</Badge>
                </div>
                <p className="mt-2 text-sm text-stone-600">{w.skills || 'No skills listed'}</p>
                <p className="mt-1 text-sm">Expected {fmtRs(w.expectedSalary)} / month</p>
                <p className="mt-2 flex flex-wrap gap-2 text-xs">
                  <span className={badge(w.cnicVerified ? TONES.green : TONES.red)}>CNIC {w.cnicVerified ? 'verified' : 'not verified'}</span>
                  <span className={badge(w.policeVerified ? TONES.green : TONES.red)}>Police {w.policeVerified ? 'verified' : 'not verified'}</span>
                </p>
                {w.phone && <p className="mt-2 text-xs text-stone-400">{w.phone}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {w.status !== 'Available' && !activePlacements(data).some((p) => p.workerId === w.id) &&
                    <button className={btnGhost} onClick={() => setStatus(w, 'Available')}>Mark available</button>}
                  {w.status === 'Available' && <button className={btnGhost} onClick={() => setStatus(w, 'On leave')}>Mark on leave</button>}
                  <button className={btnGhost} onClick={() => startEdit(w)}>Edit</button>
                  <button className={btnDanger} onClick={() => remove(w)}>Delete</button>
                </div>
              </div>
            ))}
          </div>}
    </>
  );
}

function Households({ data, update }) {
  const blank = { name: '', area: '', contactName: '', phone: '', requiredRole: 'maid', salaryOffered: '', timings: '', status: 'Open', notes: '' };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [busy, run] = useSubmitGuard();
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const rows = data.households.filter((h) =>
    (statusFilter === 'All' || h.status === statusFilter) &&
    (`${h.name} ${h.area} ${h.requiredRole}`.toLowerCase().includes(search.toLowerCase())));

  function submit(e) {
    e.preventDefault(); setError('');
    const hasActive = editId && activePlacements(data).some((p) => p.householdId === editId);
    if (hasActive && form.status !== 'Placed') { setError('This household has an active placement, so the status must stay Placed. Close the placement first.'); return; }
    if (!hasActive && form.status === 'Placed') { setError('A household becomes Placed only through a placement. Choose Open or Matched.'); return; }
    run(() => update((s) => {
      const rec = { ...form, name: form.name.trim(), salaryOffered: Math.max(0, Number(form.salaryOffered || 0)) };
      if (editId) Object.assign(s.households.find((h) => h.id === editId), rec);
      else s.households.push({ id: uid('hou'), ...rec });
    }));
    setForm(blank); setEditId(null); setShowForm(false);
  }
  const startEdit = (h) => { setForm({ ...h }); setEditId(h.id); setShowForm(true); setError(''); };
  const remove = (h) => {
    if (!confirmDelete(`household ${h.name}`)) return;
    try { update((s) => deleteHousehold(s, h.id)); } catch (err) { window.alert(err.message); }
  };
  const setStatus = (h, status) => update((s) => { s.households.find((x) => x.id === h.id).status = status; });

  return (
    <>
      <PageHead title="Households" sub={`${data.households.length} clients · ${openHouseholds(data).length} open requirements`}>
        <button className={btn} onClick={() => { setForm(blank); setEditId(null); setShowForm(!showForm); setError(''); }}>{showForm ? 'Close form' : 'Add household'}</button>
      </PageHead>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {showForm && (
        <form onSubmit={submit} className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
          <Field label="Household name"><input className={input} required placeholder="Ahmed Family" value={form.name} onChange={set('name')} /></Field>
          <Field label="Area"><input className={input} required placeholder="DHA Phase 5" value={form.area} onChange={set('area')} /></Field>
          <Field label="Contact person"><input className={input} value={form.contactName} onChange={set('contactName')} /></Field>
          <Field label="Phone"><input className={input} placeholder="0321-0000000" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Required role"><select className={input} value={form.requiredRole} onChange={set('requiredRole')}>{WORKER_ROLES.map((r) => <option key={r} value={r}>{cap(r)}</option>)}</select></Field>
          <Field label="Salary offered (Rs / month)"><input className={input} type="number" min="0" required value={form.salaryOffered} onChange={set('salaryOffered')} /></Field>
          <Field label="Timings"><input className={input} placeholder="8 AM - 6 PM" value={form.timings} onChange={set('timings')} /></Field>
          <Field label="Status"><select className={input} value={form.status} onChange={set('status')}>{HOUSEHOLD_STATUSES.map((r) => <option key={r}>{r}</option>)}</select></Field>
          <Field label="Notes"><input className={input} value={form.notes} onChange={set('notes')} /></Field>
          <div className="flex items-end"><button className={btn} disabled={busy}>{editId ? 'Save changes' : 'Add household'}</button></div>
        </form>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        <input className={`${input} max-w-xs`} placeholder="Search household, area or role…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={`${input} w-auto`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option>All</option>{HOUSEHOLD_STATUSES.map((r) => <option key={r}>{r}</option>)}
        </select>
      </div>
      {rows.length === 0
        ? <EmptyState title={data.households.length === 0 ? 'No households yet' : 'No households match your search'}
            hint={data.households.length === 0 ? 'Add your first household with the Add household button above.' : 'No household matches this search or filter. Clear the search or choose All to see every client.'} />
        : <div className="grid gap-4 md:grid-cols-2">
            {rows.map((h) => {
              const reps = replacementCountFor(data, h.id);
              const matches = availableWorkers(data, h.requiredRole).length;
              return (
                <div key={h.id} className={card}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><p className="font-bold">{h.name}</p><p className="text-sm text-stone-500">{h.area} · {h.contactName}</p></div>
                    <Badge>{h.status}</Badge>
                  </div>
                  <p className="mt-2 text-sm">Needs a <strong>{h.requiredRole}</strong> · offers {fmtRs(h.salaryOffered)} / month · {h.timings}</p>
                  <p className="mt-1 text-sm text-stone-500">{matches} available {h.requiredRole}(s) on roster · {reps} replacement(s) so far</p>
                  {reps >= 3 && <p className="mt-2"><span className={badge(TONES.red)}>Flagged: 3+ replacements</span></p>}
                  {h.phone && <p className="mt-2 text-xs text-stone-400">{h.phone}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {h.status === 'Open' && <button className={btnGhost} onClick={() => setStatus(h, 'Matched')}>Mark matched</button>}
                    {h.status === 'Matched' && <button className={btnGhost} onClick={() => setStatus(h, 'Open')}>Reopen</button>}
                    <button className={btnGhost} onClick={() => startEdit(h)}>Edit</button>
                    <button className={btnDanger} onClick={() => remove(h)}>Delete</button>
                  </div>
                </div>
              );
            })}
          </div>}
    </>
  );
}

function Placements({ data, update, session, print }) {
  const owner = isOwner(session.role);
  const blank = { workerId: '', householdId: '', startDate: todayKey(), salary: '', commission: '', guaranteeDays: data.settings.defaultGuaranteeDays };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [filter, setFilter] = useState('Active');
  const [error, setError] = useState('');
  const [replaceFor, setReplaceFor] = useState(null);
  const [replaceWorker, setReplaceWorker] = useState('');
  const [replaceReason, setReplaceReason] = useState('Worker left');
  const [busy, run] = useSubmitGuard();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const rows = data.placements.filter((p) => filter === 'All' || p.status === filter);

  function pickHousehold(e) {
    const h = householdById(data, e.target.value);
    setForm({ ...form, householdId: e.target.value, salary: h ? h.salaryOffered : form.salary,
      commission: h ? suggestedCommission(data.settings, h.salaryOffered) : form.commission });
  }
  function submit(e) {
    e.preventDefault(); setError('');
    run(() => {
      try {
        update((s) => {
          if (editId) {
            updatePlacement(s, editId, { startDate: form.startDate, salary: Number(form.salary || 0),
              commission: Number(form.commission || 0), guaranteeDays: Number(form.guaranteeDays || 0) });
          } else {
            createPlacement(s, { ...form, salary: Number(form.salary || 0),
              commission: form.commission === '' ? undefined : Number(form.commission),
              guaranteeDays: Number(form.guaranteeDays || 0) });
          }
        });
        setForm(blank); setEditId(null); setShowForm(false);
      } catch (err) { setError(err.message); }
    });
  }
  const startEdit = (p) => { setForm({ workerId: p.workerId, householdId: p.householdId, startDate: p.startDate, salary: p.salary, commission: p.commission, guaranteeDays: p.guaranteeDays }); setEditId(p.id); setShowForm(true); };
  const remove = (p) => {
    if (!confirmDelete('this placement')) return;
    try { update((s) => deletePlacement(s, p.id)); } catch (err) { setError(err.message); }
  };
  const close = (p) => {
    const reason = window.prompt('Reason for closing this placement?', 'Worker left');
    if (reason === null) return;
    update((s) => closePlacement(s, p.id, { reason }));
  };
  const markCommission = (p) => update((s) => { s.placements.find((x) => x.id === p.id).commissionPaid = p.commission; });
  function doReplace(p) {
    setError('');
    run(() => {
      try {
        update((s) => replacePlacement(s, p.id, replaceWorker, { reason: replaceReason }));
        setReplaceFor(null); setReplaceWorker('');
      } catch (err) { setError(err.message); }
    });
  }
  const printAgreement = (p) => {
    const w = workerById(data, p.workerId); const h = householdById(data, p.householdId);
    const rows = [
      ['Worker', `${w?.name || ''} (${cap(w?.role || '')})`],
      ['Household', `${h?.name || ''} — ${h?.area || ''}`],
      ['Start date', p.startDate],
      ['Monthly salary', `${fmtRs(p.salary)} / month, paid by the household to the worker`],
      ['Guarantee', `${p.guaranteeDays} days free replacement (ends ${guaranteeEnd(p)})`],
    ];
    // Commission money is owner-only: operators print the same agreement
    // without any commission terms or figures.
    if (owner) {
      rows.push(['Agency commission',
        `${fmtRs(p.commission)} one-time (${fmtRs(Math.min(p.commissionPaid, p.commission))} received, ${fmtRs(Math.max(0, p.commission - p.commissionPaid))} due) — ${commissionStatus(p)}`]);
    }
    rows.push(['Placement status', p.status + (p.isReplacement ? ' (replacement placement)' : '')]);
    print({
      title: 'Placement Agreement',
      subtitle: `${w?.name || ''} placed at ${h?.name || ''} · ${h?.area || ''}`,
      head: ['Term', 'Detail'],
      rows,
      foot: 'The agency guarantees a free replacement inside the guarantee period if the worker leaves. '
        + 'Salary is paid monthly by the household. By signing, all parties accept the terms above.',
      signatures: ['Worker', 'Household', 'Agency'],
    });
  };
  function startRep(p) {
    const reason = window.prompt('Why is a replacement needed?', 'Worker left');
    if (reason === null) return;
    try { update((s) => startReplacement(s, p.id, { reason })); }
    catch (err) { setError(err.message); }
  }

  return (
    <>
      <PageHead title="Placements" sub={`${activePlacements(data).length} active · ${data.placements.length} total`}>
        <button className={btn} onClick={() => { setForm(blank); setEditId(null); setShowForm(!showForm); }}>{showForm ? 'Close form' : 'New placement'}</button>
      </PageHead>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {showForm && (
        <form onSubmit={submit} className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
          <Field label="Worker">
            <select className={input} required disabled={!!editId} value={form.workerId} onChange={set('workerId')}>
              <option value="">Choose worker…</option>
              {data.workers.filter((w) => w.status === 'Available' || w.id === form.workerId)
                .map((w) => <option key={w.id} value={w.id}>{w.name} ({w.role}, {fmtRs(w.expectedSalary)})</option>)}
            </select>
          </Field>
          <Field label="Household">
            <select className={input} required disabled={!!editId} value={form.householdId} onChange={pickHousehold}>
              <option value="">Choose household…</option>
              {data.households.filter((h) => h.status !== 'Placed' || h.id === form.householdId)
                .map((h) => <option key={h.id} value={h.id}>{h.name} ({h.area}, needs {h.requiredRole})</option>)}
            </select>
          </Field>
          <Field label="Start date"><input className={input} type="date" required value={form.startDate} onChange={set('startDate')} /></Field>
          <Field label="Monthly salary (Rs)"><input className={input} type="number" min="0" required value={form.salary} onChange={set('salary')} /></Field>
          <Field label="Agency commission (Rs, one-time)"><input className={input} type="number" min="0" value={form.commission} onChange={set('commission')} /></Field>
          <Field label="Guarantee days (free replacement)"><input className={input} type="number" min="0" value={form.guaranteeDays} onChange={set('guaranteeDays')} /></Field>
          <div className="flex items-end"><button className={btn} disabled={busy}>{editId ? 'Save changes' : 'Create placement'}</button></div>
        </form>
      )}
      <div className="mb-4 flex gap-2">
        {['Active', 'Closed', 'All'].map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={filter === f ? btn : btnGhost}>{f}</button>
        ))}
      </div>
      {rows.length === 0
        ? <EmptyState title={filter === 'All' ? 'No placements yet' : `No ${filter.toLowerCase()} placements`}
            hint={filter === 'All' ? 'Create a placement from an available worker and an open household.' : `No placements match the ${filter} filter. Try another filter above.`} />
        : <div className="space-y-4">{rows.map((p) => {
            const w = workerById(data, p.workerId); const h = householdById(data, p.householdId);
            const gState = guaranteeState(p);
            const candidates = availableWorkers(data, w?.role);
            return (
              <div key={p.id} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{w?.name} <span className="font-normal text-stone-500">({w?.role})</span> at {h?.name}</p>
                    <p className="text-sm text-stone-500">{h?.area} · started {p.startDate}{p.endDate ? ` · ended ${p.endDate}` : ''}{p.isReplacement ? ' · replacement placement' : ''}</p>
                  </div>
                  <div className="flex gap-2"><Badge>{p.status}</Badge>{p.status === 'Active' && <Badge>{gState}</Badge>}</div>
                </div>
                <p className="mt-2 text-sm">
                  Salary {fmtRs(p.salary)} / month · Guarantee {p.guaranteeDays} days (ends {guaranteeEnd(p)}
                  {p.status === 'Active' ? `, ${guaranteeDaysLeft(p)} days left` : ''})
                  {owner && <> · Commission {fmtRs(p.commission)} ({fmtRs(p.commissionPaid)} received)</>}
                </p>
                {owner && p.commission > 0 && <p className="mt-1"><Badge>{commissionStatus(p)}</Badge></p>}
                {p.closeReason && <p className="mt-1 text-sm text-stone-500">Closed: {p.closeReason}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {p.status === 'Active' && insideGuarantee(p) && (
                    <button className={btn} onClick={() => { setReplaceFor(replaceFor === p.id ? null : p.id); setReplaceWorker(''); }}>
                      Replace worker (free, in guarantee)
                    </button>
                  )}
                  {p.status === 'Active' && insideGuarantee(p) &&
                    <button className={btnGhost} onClick={() => startRep(p)}>Worker left — start replacement</button>}
                  {p.status === 'Active' && <button className={btnGhost} onClick={() => close(p)}>Close placement</button>}
                  {owner && p.commission > p.commissionPaid &&
                    <button className={btnGhost} onClick={() => markCommission(p)}>Mark commission received</button>}
                  <button className={btnGhost} onClick={() => printAgreement(p)}>Print agreement</button>
                  <button className={btnGhost} onClick={() => startEdit(p)}>Edit</button>
                  <button className={btnDanger} onClick={() => remove(p)}>Delete</button>
                </div>
                {replaceFor === p.id && (
                  <div className="mt-4 rounded-xl bg-[#e6efe4] p-4">
                    <p className="font-semibold">One-tap replacement</p>
                    <p className="mt-1 text-sm text-stone-600">Closes this placement with a reason and matches a new available {w?.role}. No new commission inside the guarantee.</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <Field label="New worker">
                        <select className={input} value={replaceWorker} onChange={(e) => setReplaceWorker(e.target.value)}>
                          <option value="">Choose available {w?.role}…</option>
                          {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} ({fmtRs(c.expectedSalary)}, {c.experienceYears} yrs)</option>)}
                        </select>
                      </Field>
                      <Field label="Reason"><input className={input} value={replaceReason} onChange={(e) => setReplaceReason(e.target.value)} /></Field>
                      <div className="flex items-end"><button className={btn} disabled={busy || !replaceWorker} onClick={() => doReplace(p)}>Confirm replacement</button></div>
                    </div>
                    {candidates.length === 0 && <p className="mt-2 text-sm text-red-700">No available {w?.role} on the roster. Add one or use “Worker left — start replacement”.</p>}
                  </div>
                )}
              </div>
            );
          })}</div>}
    </>
  );
}

function Replacements({ data, update }) {
  const [pick, setPick] = useState({});
  const [error, setError] = useState('');
  const [busy, run] = useSubmitGuard();
  const inProgress = data.replacements.filter((r) => r.status === 'In progress');
  const done = data.replacements.filter((r) => r.status === 'Completed');
  const flagged = flaggedHouseholds(data);

  function complete(rec) {
    setError('');
    run(() => {
      try { update((s) => completeReplacement(s, rec.id, pick[rec.id])); }
      catch (err) { setError(err.message); }
    });
  }
  const remove = (rec) => { if (confirmDelete('this replacement record')) update((s) => { s.replacements = s.replacements.filter((x) => x.id !== rec.id); }); };

  return (
    <>
      <PageHead title="Replacements" sub="Free replacements inside the guarantee period" />
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {flagged.length > 0 && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <strong>Flagged households (3+ replacements):</strong>{' '}
          {flagged.map((h) => `${h.name} (${replacementCountFor(data, h.id)})`).join(', ')}.
          Review why workers keep leaving before placing again.
        </div>
      )}
      <h2 className="mb-3 text-lg font-bold">In progress ({inProgress.length})</h2>
      {inProgress.length === 0
        ? <EmptyState title="No replacements in progress" hint="Start one from a placement that is still inside its guarantee period." />
        : <div className="space-y-4">{inProgress.map((rec) => {
            const h = householdById(data, rec.householdId);
            const candidates = availableWorkers(data, h?.requiredRole);
            return (
              <div key={rec.id} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{h?.name} ({h?.area}) needs a replacement {h?.requiredRole}</p>
                    <p className="text-sm text-stone-500">{workerById(data, rec.oldWorkerId)?.name} left — {rec.reason} · requested {rec.requestedDate} · replacement #{replacementCountFor(data, rec.householdId)} for this household</p>
                  </div>
                  <Badge>In progress</Badge>
                </div>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <Field label="Match new worker">
                    <select className={`${input} w-72`} value={pick[rec.id] || ''} onChange={(e) => setPick({ ...pick, [rec.id]: e.target.value })}>
                      <option value="">Choose available {h?.requiredRole}…</option>
                      {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} ({fmtRs(c.expectedSalary)}, {c.experienceYears} yrs)</option>)}
                    </select>
                  </Field>
                  <button className={btn} disabled={busy || !pick[rec.id]} onClick={() => complete(rec)}>Complete replacement</button>
                  <button className={btnDanger} onClick={() => remove(rec)}>Delete</button>
                </div>
                {candidates.length === 0 && <p className="mt-2 text-sm text-red-700">No available {h?.requiredRole} on the roster yet.</p>}
              </div>
            );
          })}</div>}
      <h2 className="mb-3 mt-8 text-lg font-bold">Completed ({done.length})</h2>
      {done.length === 0
        ? <EmptyState title="No completed replacements" hint="Completed replacements will appear here with their history." />
        : <div className="space-y-3">{done.map((rec) => (
            <div key={rec.id} className={card}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm"><strong>{householdById(data, rec.householdId)?.name}</strong> — {workerById(data, rec.oldWorkerId)?.name} replaced by {workerById(data, rec.newWorkerId)?.name}</p>
                <Badge>Completed</Badge>
              </div>
              <p className="mt-1 text-sm text-stone-500">{rec.reason} · requested {rec.requestedDate} · completed {rec.completedDate}</p>
              <button className={`${btnDanger} mt-2`} onClick={() => remove(rec)}>Delete</button>
            </div>
          ))}</div>}
    </>
  );
}

function Interviews({ data, update }) {
  const blank = { workerId: '', householdId: '', type: 'Interview', date: todayKey(), time: '11:00', durationMins: 60, status: 'Scheduled', outcome: 'Pending', notes: '' };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [busy, run] = useSubmitGuard();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const rows = [...data.interviews].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));

  function submit(e) {
    e.preventDefault(); setError('');
    const candidate = { ...form, durationMins: Number(form.durationMins || 60) };
    if (!(candidate.durationMins >= 15 && candidate.durationMins <= 480)) { setError('Duration must be between 15 and 480 minutes.'); return; }
    const conflict = interviewConflict(data, candidate, editId);
    if (conflict) {
      setError(`Conflict: ${workerById(data, form.workerId)?.name} already has a ${conflict.type.toLowerCase()} on ${conflict.date} at ${conflict.time} (${conflict.durationMins} mins). Pick another time.`);
      return;
    }
    run(() => update((s) => {
      if (editId) Object.assign(s.interviews.find((i) => i.id === editId), candidate);
      else s.interviews.push({ id: uid('int'), ...candidate });
    }));
    setForm(blank); setEditId(null); setShowForm(false);
  }
  const startEdit = (i) => { setForm({ ...i }); setEditId(i.id); setShowForm(true); };
  const remove = (i) => { if (confirmDelete('this interview')) update((s) => { s.interviews = s.interviews.filter((x) => x.id !== i.id); }); };
  const setOutcome = (i, outcome) => update((s) => {
    const rec = s.interviews.find((x) => x.id === i.id);
    rec.outcome = outcome; rec.status = 'Completed';
    if (outcome === 'Selected') {
      const h = s.households.find((x) => x.id === i.householdId);
      if (h && h.status === 'Open') h.status = 'Matched';
    }
  });
  const cancel = (i) => update((s) => { s.interviews.find((x) => x.id === i.id).status = 'Cancelled'; });

  return (
    <>
      <PageHead title="Interviews & Trials" sub="Schedule worker interviews and paid trials with conflict checks">
        <button className={btn} onClick={() => { setForm(blank); setEditId(null); setShowForm(!showForm); }}>{showForm ? 'Close form' : 'Schedule interview'}</button>
      </PageHead>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {showForm && (
        <form onSubmit={submit} className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
          <Field label="Worker">
            <select className={input} required value={form.workerId} onChange={set('workerId')}>
              <option value="">Choose worker…</option>
              {data.workers.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.role}, {w.status})</option>)}
            </select>
          </Field>
          <Field label="Household">
            <select className={input} required value={form.householdId} onChange={set('householdId')}>
              <option value="">Choose household…</option>
              {data.households.map((h) => <option key={h.id} value={h.id}>{h.name} ({h.area})</option>)}
            </select>
          </Field>
          <Field label="Type"><select className={input} value={form.type} onChange={set('type')}><option>Interview</option><option>Trial</option></select></Field>
          <Field label="Date"><input className={input} type="date" required value={form.date} onChange={set('date')} /></Field>
          <Field label="Time"><input className={input} type="time" required value={form.time} onChange={set('time')} /></Field>
          <Field label="Duration (minutes)"><input className={input} type="number" min="15" step="15" value={form.durationMins} onChange={set('durationMins')} /></Field>
          <Field label="Notes"><input className={input} value={form.notes} onChange={set('notes')} /></Field>
          <div className="flex items-end"><button className={btn} disabled={busy}>{editId ? 'Save changes' : 'Schedule'}</button></div>
        </form>
      )}
      {rows.length === 0
        ? <EmptyState title="No interviews scheduled" hint="Schedule an interview or trial between an available worker and a household." />
        : <div className="space-y-3">{rows.map((i) => (
            <div key={i.id} className={card}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold">{i.type}: {workerById(data, i.workerId)?.name} at {householdById(data, i.householdId)?.name}</p>
                  <p className="text-sm text-stone-500">{i.date} at {i.time} · {i.durationMins} mins{i.notes ? ` · ${i.notes}` : ''}</p>
                </div>
                <div className="flex gap-2"><Badge>{i.status}</Badge><span className={badge(TONES.stone)}>Outcome: {i.outcome}</span></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {i.status === 'Scheduled' && <>
                  <button className={btnGhost} onClick={() => setOutcome(i, 'Selected')}>Selected</button>
                  <button className={btnGhost} onClick={() => setOutcome(i, 'Rejected')}>Rejected</button>
                  <button className={btnGhost} onClick={() => setOutcome(i, 'No-show')}>No-show</button>
                  <button className={btnGhost} onClick={() => cancel(i)}>Cancel</button>
                </>}
                <button className={btnGhost} onClick={() => startEdit(i)}>Edit</button>
                <button className={btnDanger} onClick={() => remove(i)}>Delete</button>
              </div>
            </div>
          ))}</div>}
    </>
  );
}

function Attendance({ data, update }) {
  const [month, setMonth] = useState(monthKey());
  const [date, setDate] = useState(todayKey());
  const placed = activePlacements(data);
  const mark = (p, status) => update((s) => {
    const existing = s.attendance.find((a) => a.workerId === p.workerId && a.date === date);
    if (existing) existing.status = status;
    else s.attendance.push({ id: uid('att'), workerId: p.workerId, placementId: p.id, date, status });
  });
  const clearDay = (p) => update((s) => { s.attendance = s.attendance.filter((a) => !(a.workerId === p.workerId && a.date === date)); });
  const statusOn = (workerId) => data.attendance.find((a) => a.workerId === workerId && a.date === date)?.status;

  return (
    <>
      <PageHead title="Attendance & Check-ins" sub="Daily presence for placed workers — mark it yourself or let the worker self-mark at check-in" />
      <div className="mb-4 flex flex-wrap gap-3">
        <Field label="Mark attendance for date"><input className={input} type="date" max={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {date > todayKey() && <p className="self-end pb-2 text-sm text-red-700">Future dates cannot be marked.</p>}
        <Field label="Monthly summary"><input className={input} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
      </div>
      {placed.length === 0
        ? <EmptyState title="No placed workers" hint="Attendance appears once workers are placed in households." />
        : <div className="space-y-3">{placed.map((p) => {
            const w = workerById(data, p.workerId); const h = householdById(data, p.householdId);
            const sum = attendanceSummary(data, p.workerId, month);
            const today = statusOn(p.workerId);
            return (
              <div key={p.id} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{w?.name} <span className="font-normal text-stone-500">({w?.role}) at {h?.name}</span></p>
                    <p className="text-sm text-stone-500">{month}: {sum.present} present · {sum.absent} absent · {sum.leave} leave · {sum.pct}% present ({sum.marked} days marked)</p>
                  </div>
                  {today ? <Badge>{today}</Badge> : <span className={badge(TONES.stone)}>Not marked {date}</span>}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {['Present', 'Absent', 'Leave'].map((st) => (
                    <button key={st} disabled={date > todayKey()} className={today === st ? btn : btnGhost} onClick={() => mark(p, st)}>{st}</button>
                  ))}
                  {today && <button className={btnDanger} onClick={() => clearDay(p)}>Clear</button>}
                </div>
              </div>
            );
          })}</div>}
    </>
  );
}

function Guarantees({ data }) {
  const rows = activePlacements(data)
    .map((p) => ({ p, left: guaranteeDaysLeft(p), state: guaranteeState(p) }))
    .sort((a, b) => a.left - b.left);
  const expiring = rows.filter((r) => r.state === 'Expiring this week');
  return (
    <>
      <PageHead title="Guarantees" sub="Free-replacement windows for active placements, soonest expiry first" />
      <div className="mb-5 grid grid-cols-3 gap-4">
        <div className={card}><p className="text-sm text-stone-500">Expiring this week</p><p className="mt-1 text-3xl font-bold">{expiring.length}</p></div>
        <div className={card}><p className="text-sm text-stone-500">Still in guarantee</p><p className="mt-1 text-3xl font-bold">{rows.filter((r) => r.left >= 0).length}</p></div>
        <div className={card}><p className="text-sm text-stone-500">Guarantee expired</p><p className="mt-1 text-3xl font-bold">{rows.filter((r) => r.left < 0).length}</p></div>
      </div>
      {rows.length === 0
        ? <EmptyState title="No active placements" hint="Guarantee windows appear once a placement is created." />
        : <div className="space-y-3">{rows.map(({ p, left, state }) => (
            <div key={p.id} className={`${card} ${state === 'Expiring this week' ? 'border-red-300 bg-red-50/40' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold">{workerById(data, p.workerId)?.name} at {householdById(data, p.householdId)?.name}</p>
                  <p className="text-sm text-stone-500">Started {p.startDate} · {p.guaranteeDays}-day guarantee ends {guaranteeEnd(p)}</p>
                </div>
                <Badge>{state}</Badge>
              </div>
              <p className="mt-2 text-sm">{left >= 0 ? `${left} day(s) of free replacement left.` : `Guarantee ended ${Math.abs(left)} day(s) ago — a new placement is a paid placement.`}</p>
            </div>
          ))}</div>}
    </>
  );
}

function Complaints({ data, update }) {
  const blank = { type: 'Complaint', householdId: '', workerId: '', category: '', text: '', rating: 5, status: 'Open' };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [filter, setFilter] = useState('All');
  const [busy, run] = useSubmitGuard();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const rows = data.complaints.filter((c) => filter === 'All' || c.type === filter);

  function submit(e) {
    e.preventDefault();
    run(() => update((s) => {
      const rec = { ...form, rating: form.type === 'Feedback' ? Math.min(5, Math.max(1, Number(form.rating) || 5)) : 0 };
      if (editId) Object.assign(s.complaints.find((c) => c.id === editId), rec);
      else s.complaints.unshift({ id: uid('cmp'), ...rec, createdDate: todayKey() });
    }));
    setForm(blank); setEditId(null); setShowForm(false);
  }
  const startEdit = (c) => { setForm({ ...c }); setEditId(c.id); setShowForm(true); };
  const remove = (c) => { if (confirmDelete('this entry')) update((s) => { s.complaints = s.complaints.filter((x) => x.id !== c.id); }); };
  const setStatus = (c, status) => update((s) => { s.complaints.find((x) => x.id === c.id).status = status; });

  return (
    <>
      <PageHead title="Complaints & Feedback" sub="Household complaints and worker feedback in one log">
        <button className={btn} onClick={() => { setForm(blank); setEditId(null); setShowForm(!showForm); }}>{showForm ? 'Close form' : 'Log entry'}</button>
      </PageHead>
      {showForm && (
        <form onSubmit={submit} className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
          <Field label="Type"><select className={input} value={form.type} onChange={set('type')}><option>Complaint</option><option>Feedback</option></select></Field>
          <Field label="Household">
            <select className={input} required value={form.householdId} onChange={set('householdId')}>
              <option value="">Choose household…</option>
              {data.households.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </Field>
          <Field label="Worker">
            <select className={input} value={form.workerId} onChange={set('workerId')}>
              <option value="">No specific worker</option>
              {data.workers.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.role})</option>)}
            </select>
          </Field>
          <Field label="Category"><input className={input} required placeholder="Punctuality, Cooking…" value={form.category} onChange={set('category')} /></Field>
          {form.type === 'Feedback' && (
            <Field label="Rating (1-5)"><input className={input} type="number" min="1" max="5" value={form.rating} onChange={set('rating')} /></Field>
          )}
          <Field label="Status"><select className={input} value={form.status} onChange={set('status')}><option>Open</option><option>In progress</option><option>Resolved</option></select></Field>
          <div className="sm:col-span-2 lg:col-span-3"><Field label="Details"><textarea className={input} required rows="2" value={form.text} onChange={set('text')} /></Field></div>
          <div className="flex items-end"><button className={btn} disabled={busy}>{editId ? 'Save changes' : 'Log entry'}</button></div>
        </form>
      )}
      <div className="mb-4 flex gap-2">
        {['All', 'Complaint', 'Feedback'].map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={filter === f ? btn : btnGhost}>{f}</button>
        ))}
      </div>
      {rows.length === 0
        ? <EmptyState title={filter === 'All' ? 'Nothing logged yet' : `No ${filter.toLowerCase()} entries`}
            hint={filter === 'All' ? 'Complaints and feedback from households will appear here. Use Log entry to add the first one.' : `No ${filter.toLowerCase()} entries match this filter yet. Log one or switch back to All.`} />
        : <div className="space-y-3">{rows.map((c) => (
            <div key={c.id} className={card}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold">{c.type}: {c.category}{c.type === 'Feedback' && c.rating ? ` · ${c.rating}/5` : ''}</p>
                  <p className="text-sm text-stone-500">{householdById(data, c.householdId)?.name}{c.workerId ? ` · about ${workerById(data, c.workerId)?.name}` : ''} · {c.createdDate}</p>
                </div>
                <Badge>{c.status}</Badge>
              </div>
              <p className="mt-2 text-sm">{c.text}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {c.status === 'Open' && <button className={btnGhost} onClick={() => setStatus(c, 'In progress')}>Start working</button>}
                {c.status !== 'Resolved' && <button className={btnGhost} onClick={() => setStatus(c, 'Resolved')}>Resolve</button>}
                {c.status === 'Resolved' && <button className={btnGhost} onClick={() => setStatus(c, 'Open')}>Reopen</button>}
                <button className={btnGhost} onClick={() => startEdit(c)}>Edit</button>
                <button className={btnDanger} onClick={() => remove(c)}>Delete</button>
              </div>
            </div>
          ))}</div>}
    </>
  );
}

function Salary({ data, update, print }) {
  const [month, setMonth] = useState(monthKey());
  const [payFor, setPayFor] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [busy, run] = useSubmitGuard();
  const rows = data.salaryRecords.filter((r) => r.month === month);
  const totals = salaryTotals(data, month);
  const placementOf = (r) => data.placements.find((p) => p.id === r.placementId);

  const generate = () => run(() => update((s) => {
    activePlacements(s).forEach((p) => {
      if (!s.salaryRecords.some((r) => r.placementId === p.id && r.month === month)) {
        s.salaryRecords.push({ id: uid('sal'), placementId: p.id, month, amount: p.salary,
          paidAmount: 0, dueDate: `${month}-05`, paidOn: '', method: '', note: '' });
      }
    });
  }));
  function recordPayment(r) {
    const amt = Number(payAmount || 0);
    if (!(amt > 0)) return;
    run(() => update((s) => {
      const rec = s.salaryRecords.find((x) => x.id === r.id);
      rec.paidAmount = Math.min(rec.amount, Number(rec.paidAmount || 0) + amt);
      rec.paidOn = todayKey(); rec.method = payMethod;
    }));
    setPayFor(null); setPayAmount('');
  }
  const markFull = (r) => update((s) => {
    const rec = s.salaryRecords.find((x) => x.id === r.id);
    rec.paidAmount = rec.amount; rec.paidOn = todayKey(); rec.method = rec.method || 'Cash';
  });
  const remove = (r) => { if (confirmDelete('this salary record')) update((s) => { s.salaryRecords = s.salaryRecords.filter((x) => x.id !== r.id); }); };
  const printSlip = (r) => {
    const p = placementOf(r);
    print({ title: 'Salary Slip', subtitle: `Month ${r.month} · Due ${r.dueDate}`,
      head: ['Worker', 'Household', 'Salary', 'Paid', 'Balance', 'Status'],
      rows: [[workerById(data, p?.workerId)?.name || '', householdById(data, p?.householdId)?.name || '',
        fmtRs(r.amount), fmtRs(Math.min(r.paidAmount, r.amount)), fmtRs(Math.max(0, r.amount - r.paidAmount)), salaryStatus(r)]],
      totalRow: ['Total', '', fmtRs(r.amount), fmtRs(Math.min(r.paidAmount, r.amount)),
        fmtRs(Math.max(0, r.amount - r.paidAmount)), salaryStatus(r)],
      foot: `Paid ${fmtRs(Math.min(r.paidAmount, r.amount))} + balance ${fmtRs(Math.max(0, r.amount - r.paidAmount))} = salary ${fmtRs(r.amount)}. `
        + (r.paidOn ? `Last payment ${r.paidOn} via ${r.method || 'Cash'}.` : 'No payment recorded yet.'),
      signatures: ['Worker', 'Household'] });
  };

  return (
    <>
      <PageHead title="Salary Tracking" sub="Monthly salary due and paid per placement, part payments supported">
        <button className={btn} disabled={busy} onClick={generate}>Generate {month} salaries</button>
      </PageHead>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Month"><input className={input} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
        <p className="text-sm text-stone-600">Billed <strong>{fmtRs(totals.billed)}</strong> · Paid <strong>{fmtRs(totals.paid)}</strong> · Balance <strong>{fmtRs(totals.balance)}</strong> ({totals.rows} placements)</p>
      </div>
      {rows.length === 0
        ? <EmptyState title={`No salary records for ${month}`} hint="Generate this month's salaries from active placements." />
        : <div className="space-y-3">{rows.map((r) => {
            const p = placementOf(r); const st = salaryStatus(r);
            return (
              <div key={r.id} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">{workerById(data, p?.workerId)?.name} at {householdById(data, p?.householdId)?.name}</p>
                    <p className="text-sm text-stone-500">Salary {fmtRs(r.amount)} · paid {fmtRs(r.paidAmount)} · balance {fmtRs(r.amount - r.paidAmount)} · due {r.dueDate}{r.paidOn ? ` · last paid ${r.paidOn} (${r.method})` : ''}</p>
                  </div>
                  <Badge>{st}</Badge>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {st !== 'Paid' && <button className={btnGhost} onClick={() => { setPayFor(payFor === r.id ? null : r.id); setPayAmount(String(r.amount - r.paidAmount)); }}>Record payment</button>}
                  {st !== 'Paid' && <button className={btnGhost} onClick={() => markFull(r)}>Mark fully paid</button>}
                  <button className={btnGhost} onClick={() => printSlip(r)}>Print slip</button>
                  <button className={btnDanger} onClick={() => remove(r)}>Delete</button>
                </div>
                {payFor === r.id && (
                  <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-[#e6efe4] p-3">
                    <Field label="Payment amount (Rs)"><input className={input} type="number" min="1" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></Field>
                    <Field label="Method"><select className={input} value={payMethod} onChange={(e) => setPayMethod(e.target.value)}><option>Cash</option><option>Bank transfer</option><option>JazzCash</option><option>EasyPaisa</option></select></Field>
                    <button className={btn} disabled={busy} onClick={() => recordPayment(r)}>Save payment</button>
                  </div>
                )}
              </div>
            );
          })}</div>}
    </>
  );
}

function Commissions({ data, update, print }) {
  const [month, setMonth] = useState('');
  const totals = commissionTotals(data, month || undefined);
  const rows = data.placements.filter((p) => (!month || p.startDate.slice(0, 7) === month) && p.commission > 0);
  const markReceived = (p) => update((s) => { s.placements.find((x) => x.id === p.id).commissionPaid = p.commission; });
  const recordPart = (p) => {
    const raw = window.prompt(`Part payment received from ${householdById(data, p.householdId)?.name} (Rs)? Balance is ${fmtRs(p.commission - p.commissionPaid)}.`);
    const amt = Number(raw);
    if (!raw || !(amt > 0)) return;
    update((s) => { const rec = s.placements.find((x) => x.id === p.id); rec.commissionPaid = Math.min(rec.commission, rec.commissionPaid + amt); });
  };
  const printReport = () => print({
    title: 'Commission Report', subtitle: month ? `Placements started ${month}` : 'All placements',
    head: ['Start', 'Worker', 'Household', 'Commission', 'Received', 'Due', 'Status'],
    rows: rows.map((p) => [p.startDate, workerById(data, p.workerId)?.name || '', householdById(data, p.householdId)?.name || '',
      fmtRs(p.commission), fmtRs(Math.min(p.commissionPaid, p.commission)), fmtRs(Math.max(0, p.commission - p.commissionPaid)), commissionStatus(p)]),
    totalRow: ['', '', 'Total', fmtRs(totals.total), fmtRs(totals.received), fmtRs(totals.due), ''],
    foot: `Received ${fmtRs(totals.received)} + due ${fmtRs(totals.due)} = total ${fmtRs(totals.total)} (${rows.length} placements).`,
  });

  return (
    <>
      <PageHead title="Commissions & Money" sub="Owner only — agency commission due vs received">
        <button className={btnGhost} onClick={() => download('commission-report.csv', commissionReportCSV(data, month || undefined))}>Export CSV</button>
        <button className={btn} onClick={printReport}>Print report</button>
      </PageHead>
      <div className="mb-5 grid grid-cols-3 gap-4">
        <div className={card}><p className="text-sm text-stone-500">Total commission</p><p className="mt-1 text-2xl font-bold">{fmtRs(totals.total)}</p></div>
        <div className={card}><p className="text-sm text-stone-500">Received</p><p className="mt-1 text-2xl font-bold text-[#3f5a43]">{fmtRs(totals.received)}</p></div>
        <div className={card}><p className="text-sm text-stone-500">Due</p><p className="mt-1 text-2xl font-bold text-red-700">{fmtRs(totals.due)}</p></div>
      </div>
      <div className="mb-4 flex items-end gap-3">
        <Field label="Filter by placement month"><input className={input} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
        {month && <button className={btnGhost} onClick={() => setMonth('')}>All months</button>}
      </div>
      {rows.length === 0
        ? <EmptyState title="No commissions in this period" hint={month ? `No placement with commission started in ${month}. Choose All months to see every commission.` : 'Commissions appear here when placements are created.'} />
        : <div className="space-y-3">{rows.map((p) => (
            <div key={p.id} className={card}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold">{householdById(data, p.householdId)?.name} — {workerById(data, p.workerId)?.name}</p>
                  <p className="text-sm text-stone-500">Started {p.startDate} · commission {fmtRs(p.commission)} · received {fmtRs(p.commissionPaid)} · due {fmtRs(p.commission - p.commissionPaid)}</p>
                </div>
                <Badge>{commissionStatus(p)}</Badge>
              </div>
              {p.commission > p.commissionPaid && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className={btn} onClick={() => markReceived(p)}>Mark received</button>
                  <button className={btnGhost} onClick={() => recordPart(p)}>Record part payment</button>
                </div>
              )}
            </div>
          ))}</div>}
    </>
  );
}

function Reports({ data, session, print }) {
  const owner = isOwner(session.role);
  const [month, setMonth] = useState(monthKey());
  const totals = commissionTotals(data, month);
  const printRegister = () => print({
    title: 'Placement Register', subtitle: `${data.placements.length} placements · ${activePlacements(data).length} active`,
    head: ['Worker', 'Role', 'Household', 'Area', 'Start', 'Salary', ...(owner ? ['Commission', 'Status'] : []), 'Guarantee ends', 'Placement'],
    rows: data.placements.map((p) => [workerById(data, p.workerId)?.name || '', workerById(data, p.workerId)?.role || '',
      householdById(data, p.householdId)?.name || '', householdById(data, p.householdId)?.area || '', p.startDate, fmtRs(p.salary),
      ...(owner ? [fmtRs(p.commission), commissionStatus(p)] : []), guaranteeEnd(p), p.status]),
  });
  const printCommissions = () => print({
    title: 'Monthly Commission Report', subtitle: `Placements started ${month}`,
    head: ['Start', 'Worker', 'Household', 'Commission', 'Received', 'Due', 'Status'],
    rows: data.placements.filter((p) => p.startDate.slice(0, 7) === month).map((p) => [p.startDate,
      workerById(data, p.workerId)?.name || '', householdById(data, p.householdId)?.name || '',
      fmtRs(p.commission), fmtRs(Math.min(p.commissionPaid, p.commission)),
      fmtRs(Math.max(0, p.commission - p.commissionPaid)), commissionStatus(p)]),
    totalRow: ['', '', 'Total', fmtRs(totals.total), fmtRs(totals.received), fmtRs(totals.due), ''],
    foot: `Received ${fmtRs(totals.received)} + due ${fmtRs(totals.due)} = total ${fmtRs(totals.total)}.`,
  });

  return (
    <>
      <PageHead title="Reports" sub="Printable registers and CSV exports" />
      {data.placements.length === 0 && (
        <div className="mb-5"><EmptyState title="No placements to report yet"
          hint="Reports fill in once placements exist. Add workers and households, create a placement, then print the register or export CSV from here." /></div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div className={card}>
          <h2 className="font-bold">Placement register</h2>
          <p className="mt-1 text-sm text-stone-500">{data.placements.length} placements ({activePlacements(data).length} active, {data.placements.length - activePlacements(data).length} closed).</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btn} onClick={printRegister}>Print register</button>
            <button className={btnGhost} onClick={() => download('placement-register.csv', placementRegisterCSV(data, { includeMoney: owner }))}>Export CSV</button>
          </div>
        </div>
        <div className={card}>
          <h2 className="font-bold">Worker roster</h2>
          <p className="mt-1 text-sm text-stone-500">{data.workers.length} workers · {availableWorkers(data).length} available.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btnGhost} onClick={() => download('workers.csv', workersCSV(data))}>Export CSV</button>
          </div>
        </div>
        {owner && (
          <div className={card}>
            <h2 className="font-bold">Monthly commission report</h2>
            <p className="mt-1 text-sm text-stone-500">{month}: total {fmtRs(totals.total)} · received {fmtRs(totals.received)} · due {fmtRs(totals.due)}.</p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Month"><input className={input} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
              <button className={btn} onClick={printCommissions}>Print report</button>
              <button className={btnGhost} onClick={() => download('commission-report.csv', commissionReportCSV(data, month))}>Export CSV</button>
            </div>
          </div>
        )}
        {!owner && (
          <div className={card}>
            <h2 className="font-bold">Commission report</h2>
            <p className="mt-1 text-sm text-stone-500">Money reports are visible to the agency owner only.</p>
          </div>
        )}
      </div>
    </>
  );
}

function Staff({ session }) {
  const [accounts, setAccounts] = useState(() => listAccounts());
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'operator' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault(); if (busy) return;
    setError(''); setBusy(true);
    try {
      setAccounts(await createStaffAccount(form));
      setForm({ name: '', email: '', password: '', role: 'operator' });
    } catch (err) { setError(err.message.replace('Firebase: ', '')); }
    setBusy(false);
  }
  const remove = (a) => { if (confirmDelete(`account ${a.email}`)) setAccounts(removeAccount(a.email)); };

  return (
    <>
      <PageHead title="Staff & Roles" sub="Owner creates operator accounts. Operators run day-to-day work but cannot see money or settings." />
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <form onSubmit={submit} className={`${card} mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
        <Field label="Name"><input className={input} required value={form.name} onChange={set('name')} /></Field>
        <Field label="Email"><input className={input} type="email" required value={form.email} onChange={set('email')} /></Field>
        <Field label="Password"><input className={input} type="password" required minLength={6} value={form.password} onChange={set('password')} /></Field>
        <Field label="Role"><select className={input} value={form.role} onChange={set('role')}><option value="operator">Operator</option><option value="owner">Owner</option></select></Field>
        <div className="flex items-end"><button className={btn} disabled={busy}>Create staff account</button></div>
      </form>
      {accounts.length === 0
        ? <EmptyState title="No staff accounts yet" hint="Create the first operator account with the form above." />
        : <div className="space-y-3">
        {accounts.map((a) => (
          <div key={a.email} className={card}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><p className="font-bold">{a.name}</p><p className="text-sm text-stone-500">{a.email} · {a.provider}{a.verified ? ' · verified' : ''}</p></div>
              <span className={badge(a.role === 'owner' ? TONES.green : TONES.blue)}>{a.role}</span>
            </div>
            {a.email !== session.email && <button className={`${btnDanger} mt-3`} onClick={() => remove(a)}>Remove account</button>}
          </div>
        ))}
      </div>}
    </>
  );
}

function Settings({ data, update }) {
  const [form, setForm] = useState({ ...data.settings });
  const [saved, setSaved] = useState(false);
  const [busy, run] = useSubmitGuard();
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setSaved(false); };
  function submit(e) {
    e.preventDefault();
    run(() => update((s) => {
      s.settings = { ...form, agencyName: form.agencyName.trim() || s.settings.agencyName,
        defaultGuaranteeDays: Math.min(365, Math.max(0, Number(form.defaultGuaranteeDays) || 0)),
        commissionFixed: Math.max(0, Number(form.commissionFixed) || 0) };
    }));
    setSaved(true);
  }
  return (
    <>
      <PageHead title="Settings" sub="Agency profile, guarantee and commission defaults" />
      <form onSubmit={submit} className={`${card} grid gap-4 sm:grid-cols-2`}>
        <Field label="Agency name"><input className={input} required value={form.agencyName} onChange={set('agencyName')} /></Field>
        <Field label="City"><input className={input} value={form.city} onChange={set('city')} /></Field>
        <Field label="Default guarantee days"><input className={input} type="number" min="0" value={form.defaultGuaranteeDays} onChange={set('defaultGuaranteeDays')} /></Field>
        <Field label="Default commission rule">
          <select className={input} value={form.commissionRule} onChange={set('commissionRule')}>
            <option value="one-month">One month salary</option>
            <option value="half-month">Half month salary</option>
            <option value="fixed">Fixed fee</option>
          </select>
        </Field>
        {form.commissionRule === 'fixed' && (
          <Field label="Fixed commission (Rs)"><input className={input} type="number" min="0" value={form.commissionFixed} onChange={set('commissionFixed')} /></Field>
        )}
        <div className="sm:col-span-2">
          <Field label="Groq API key (optional, stored only in this browser)">
            <input className={input} type="password" autoComplete="off" placeholder="Paste your own Groq key to enable live AI answers"
              value={form.groqKey} onChange={set('groqKey')} />
          </Field>
          <p className="mt-1 text-xs text-stone-400">Without a key, the Agency Assistant answers offline from live data. The key is never hard-coded or shared; CNICs and phone numbers are never sent to Groq.</p>
        </div>
        <div className="flex items-center gap-3">
          <button className={btn} disabled={busy}>Save settings</button>
          {saved && <span className="text-sm text-[#3f5a43]">Saved.</span>}
        </div>
      </form>
      <div className={`${card} mt-5`}>
        <h2 className="font-bold">Accounts & sign-in</h2>
        <p className="mt-1 text-sm text-stone-600">
          {firebaseReady
            ? 'Firebase is connected: Google sign-in and email verification are active.'
            : 'Firebase is not connected yet, so Google sign-in and email verification are inactive. Email accounts work now. See the README for the Firebase connect steps.'}
        </p>
      </div>
    </>
  );
}
