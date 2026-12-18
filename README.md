# Domestic Staff Agency Desk

Placement, replacement, guarantee and commission management for a domestic
staff agency (maids, drivers, cooks, nannies, guards). Built locally with
React + Vite + Tailwind CSS 4 + React Router. English-only UI, soft white +
warm sage design, mobile responsive.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve the production build
npm run verify     # logic checks (reconciliation, guarantees, replacements, roles)
npm run qa         # headless-browser QA (needs preview on :4174 + Chrome CDP on :9224)
npm run qa:day2    # deep CRUD-by-use QA (needs preview on :4175 + Chrome CDP on :9225)
```

First visit: create the **owner account with your own email** at `/signup`
(the first account becomes owner; there is no seeded/demo login). Public
sign-up then closes — staff accounts are created by the owner in
Staff & Roles, so nobody with the link can self-create an operator account
and see worker CNICs/phone numbers. Sessions are validated against the
account store on every load, so a tampered stored role grants nothing. After
signing in, use **Load demo data** on the Dashboard to see a working Lahore
agency (16 workers, 11 households, 9 active placements, 2 guarantees
expiring this week, 1 replacement in progress).

## Modules (14)

Dashboard · Workers (roster CRUD, search/filter, CNIC + police verification
flags) · Households (requirements, Open/Matched/Placed) · Placements
(salary, commission, guarantee, one-tap free replacement inside guarantee) ·
Replacements (in-progress queue, per-household count, 3+ flag) ·
Interviews & Trials (conflict-checked scheduling, outcomes) · Attendance
(daily check-ins, monthly %) · Guarantees (expiring-this-week list) ·
Complaints & Feedback log · Salary Tracking (owner only; monthly due/paid,
part payments, printable slips) · Commissions & Money (owner only; due vs
received) · Reports (placement register + commission report, print + CSV) ·
Staff & Roles (owner creates operator accounts) · Settings (agency name,
default guarantee days, commission rule, Groq key).

Roles: **owner** sees everything. **Operator** runs day-to-day work but
cannot open Commissions, Salary Tracking, Staff or Settings, and money
figures are hidden from their dashboard, reports and chatbot answers.

Agency Assistant chatbot answers from live data offline (available workers,
open households, guarantees expiring, replacements, interviews, complaints;
commissions for owner only). Paste your own Groq API key in Settings for
live AI answers — the key is stored only in your browser, never hard-coded,
and CNICs/phone numbers are never sent to Groq.

Data is stored in the browser (`localStorage`) in this build — one browser,
one agency. There is no shared database or backup yet.

Integrity rules: a worker/household/placement with placement or money
history cannot be deleted (linked interviews/attendance/complaints cascade
instead of dangling); commission can never be edited below the amount
already received; editing a placement salary syncs the current month's
salary record; duplicate CNICs, future attendance and manual Placed-status
flips are refused.

## Firebase connect steps (Google sign-in + email verification)

Auth works today with local email accounts (salted SHA-256 passwords,
persistent session). To activate **Sign in with Google** and **email
verification**:

1. Create a project at https://console.firebase.google.com (free Spark plan).
2. Authentication → Sign-in method → enable **Email/Password** and **Google**.
3. Authentication → Settings → Authorized domains → add your deployed domain
   (e.g. `domestic-staff-agency.<account>.workers.dev`) and `localhost`.
4. Project settings → Your apps → add a Web app → copy the config values.
5. Set them as environment variables (see `.env.example`):
   `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
   `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`.
   For Cloudflare Workers, set them as build variables before `npm run build`.
6. Rebuild and redeploy. Firebase is lazy-loaded, so the main bundle stays
   small until a sign-in action runs.

Until those variables are set, the login page says plainly that Google
sign-in and email verification activate once Firebase is connected.

## Deploy notes (not done yet)

- Cloudflare Workers: serve `dist/` with SPA fallback
  (`not_found_handling: single-page-application`) so deep routes like
  `/placements` survive refresh.
- No secrets in code: verify script scans for key literals.
