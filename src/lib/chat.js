// Agency Assistant chatbot — answers from live agency data.
// With the owner's own Groq API key (Settings, stored only in this browser)
// it calls Groq; without a key it answers the common questions offline from
// the same data. No key is ever hard-coded. CNICs and phone numbers are
// never included in the context sent to Groq. Money figures are only
// included for the owner role — operators never see commissions.
import {
  dashboardStats, availableWorkers, openHouseholds, guaranteesExpiringThisWeek,
  workerById, householdById, guaranteeEnd, guaranteeDaysLeft, fmtRs, cap,
  WORKER_ROLES, commissionTotals, salaryTotals, monthKey,
} from './store.js';

const wName = (s, id) => workerById(s, id)?.name || 'Worker';
const hName = (s, id) => householdById(s, id)?.name || 'Household';

export function agencyContext(s, role = 'operator', now = new Date()) {
  const d = dashboardStats(s, now);
  const avail = availableWorkers(s).map((w) =>
    `${w.name} (${w.role}, ${fmtRs(w.expectedSalary)}, ${w.experienceYears} yrs exp, CNIC ${w.cnicVerified ? 'verified' : 'not verified'}, police ${w.policeVerified ? 'verified' : 'not verified'})`);
  const open = openHouseholds(s).map((h) =>
    `${h.name} (${h.area}) needs a ${h.requiredRole}, offers ${fmtRs(h.salaryOffered)}, ${h.timings}, status ${h.status}`);
  const expiring = guaranteesExpiringThisWeek(s).map((p) =>
    `${wName(s, p.workerId)} at ${hName(s, p.householdId)} — guarantee ends ${guaranteeEnd(p)} (${guaranteeDaysLeft(p)} days left)`);
  const lines = [
    `Agency: ${s.settings.agencyName}, ${s.settings.city}. Default guarantee ${s.settings.defaultGuaranteeDays} days.`,
    `Workers: ${d.workers} total, ${d.available} available, ${d.placedWorkers} placed, ${d.onLeave} on leave.`,
    `Households: ${d.households} total, ${d.openHouseholds} open requirements. Active placements: ${d.activePlacements}.`,
    avail.length ? `Available workers: ${avail.join('; ')}.` : 'No workers currently available.',
    open.length ? `Open households: ${open.join('; ')}.` : 'No open household requirements.',
    expiring.length ? `Guarantees expiring this week: ${expiring.join('; ')}.` : 'No guarantees expiring this week.',
    `Replacements in progress: ${d.replacementsInProgress}. Households flagged with 3+ replacements: ${d.flaggedHouseholds}.`,
    `Upcoming interviews/trials: ${d.interviewsUpcoming}. Open complaints: ${d.openComplaints}.`,
  ];
  if (role === 'owner') {
    const c = commissionTotals(s); const sal = salaryTotals(s, monthKey(now));
    lines.push(`Commissions (all time): total ${fmtRs(c.total)}, received ${fmtRs(c.received)}, due ${fmtRs(c.due)}.`);
    lines.push(`Salaries ${monthKey(now)}: billed ${fmtRs(sal.billed)}, paid ${fmtRs(sal.paid)}, balance ${fmtRs(sal.balance)}.`);
  }
  return lines.join('\n');
}

export function offlineAnswer(s, q, role = 'operator', now = new Date()) {
  const text = String(q || '').toLowerCase();
  const d = dashboardStats(s, now);

  if (/commission|money|income|earning/.test(text)) {
    if (role !== 'owner') return 'Commission and money figures are visible to the agency owner only. Ask the owner to check the Commissions page.';
    const c = commissionTotals(s);
    const dueRows = s.placements.filter((p) => p.commission > p.commissionPaid);
    return `Commissions: total ${fmtRs(c.total)}, received ${fmtRs(c.received)}, due ${fmtRs(c.due)}.\n` +
      (dueRows.length
        ? 'Still due:\n' + dueRows.map((p) => `• ${hName(s, p.householdId)} — ${fmtRs(p.commission - p.commissionPaid)} (worker ${wName(s, p.workerId)})`).join('\n')
        : 'Nothing is due. All commissions are received.');
  }
  if (/salary|salaries|paid this month/.test(text)) {
    if (role !== 'owner') return 'Salary figures are visible to the agency owner only.';
    const sal = salaryTotals(s, monthKey(now));
    return `Salaries for ${monthKey(now)}: billed ${fmtRs(sal.billed)}, paid ${fmtRs(sal.paid)}, balance ${fmtRs(sal.balance)} across ${sal.rows} placements.`;
  }
  if (/guarantee|expir/.test(text)) {
    const rows = guaranteesExpiringThisWeek(s);
    if (!rows.length) return 'No guarantees are expiring this week.';
    return `Guarantees expiring this week (${rows.length}):\n` + rows.map((p) =>
      `• ${wName(s, p.workerId)} at ${hName(s, p.householdId)} — ends ${guaranteeEnd(p)} (${guaranteeDaysLeft(p)} days left)`).join('\n');
  }
  if (/complaint|feedback/.test(text)) {
    const rows = s.complaints.filter((c) => c.type === 'Complaint' && c.status !== 'Resolved');
    if (!rows.length) return 'No open complaints right now.';
    return `Open complaints (${rows.length}):\n` + rows.map((c) =>
      `• ${hName(s, c.householdId)}: ${c.category} — ${c.text} (${c.status})`).join('\n');
  }
  if (/household|client|open|requirement|need/.test(text)) {
    const rows = openHouseholds(s);
    if (!rows.length) return 'No open household requirements right now. Every household is placed.';
    return `Open households (${rows.length}):\n` + rows.map((h) =>
      `• ${h.name} (${h.area}) — needs a ${h.requiredRole}, offers ${fmtRs(h.salaryOffered)}, ${h.timings} [${h.status}]`).join('\n');
  }
  if (/replacement|replace|left/.test(text)) {
    const rows = s.replacements.filter((r) => r.status === 'In progress');
    if (!rows.length) return 'No replacements are in progress right now.';
    return `Replacements in progress (${rows.length}):\n` + rows.map((r) =>
      `• ${hName(s, r.householdId)} — ${wName(s, r.oldWorkerId)} left (${r.reason}), requested ${r.requestedDate}`).join('\n');
  }
  if (/interview|trial/.test(text)) {
    const rows = s.interviews.filter((i) => i.status === 'Scheduled');
    if (!rows.length) return 'No interviews or trials are scheduled.';
    return `Scheduled interviews/trials (${rows.length}):\n` + rows.map((i) =>
      `• ${i.date} ${i.time} — ${wName(s, i.workerId)} at ${hName(s, i.householdId)} (${i.type})`).join('\n');
  }
  const roleHit = WORKER_ROLES.find((r) => text.includes(r));
  if (/available|worker|staff|roster|maid|driver|cook|nanny|guard/.test(text)) {
    const rows = availableWorkers(s, roleHit);
    if (!rows.length) return roleHit
      ? `No ${roleHit} is available right now. ${d.placedWorkers} workers are placed and ${d.onLeave} on leave.`
      : 'No workers are available right now.';
    return `Available ${roleHit ? cap(roleHit) + 's' : 'workers'} (${rows.length}):\n` + rows.map((w) =>
      `• ${w.name} — ${w.role}, ${fmtRs(w.expectedSalary)}, ${w.experienceYears} yrs, CNIC ${w.cnicVerified ? 'verified' : 'not verified'}, police ${w.policeVerified ? 'verified' : 'not verified'}`).join('\n');
  }
  return `I can answer from live agency data. Try: "Which workers are available?", "Available drivers?", "Guarantees expiring?", "Open households?", "Replacements in progress?", "Upcoming interviews?"${role === 'owner' ? ', "Commissions due?"' : ''}\n\nRight now: ${d.available} workers available, ${d.activePlacements} active placements, ${d.openHouseholds} open households, ${d.expiringThisWeek} guarantees expiring this week.`;
}

export async function askAssistant(s, q, role = 'operator', history = []) {
  const key = (s.settings.groqKey || '').trim();
  if (!key) return { text: offlineAnswer(s, q, role), source: 'offline' };
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: `You are the Agency Assistant for a domestic staff agency. Answer briefly and exactly from this live data; never invent numbers or names.\n\n${agencyContext(s, role)}` },
        ...history.slice(-6).map((m) => ({ role: m.role, content: m.text })),
        { role: 'user', content: q },
      ],
      temperature: 0.2,
      max_tokens: 400,
    }),
  });
  if (!res.ok) throw new Error(`Groq request failed (${res.status}). Check the API key in Settings.`);
  const json = await res.json();
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Groq returned an empty answer.');
  return { text, source: 'groq' };
}
