# Domestic Staff Agency Desk — Completion Report (Day 4/4, 20 Dec 2026)

Prompt 18, 3–4 day SaaS cycle (17–20 Dec 2026), local React 19 + Vite +
Tailwind 4 + React Router build.

## Day 4 done
- Logo option-1 (house with person, deep green) applied:
  `public/logo.svg` + `public/favicon.svg`; login/signup, sidebar and
  print header now use `/logo.svg`. Sketchly skipped (06:00 phone-approval
  rule) — local deterministic logo used instead.
- Final QA gate sweep, all re-run on the Day-4 build:
  - `scripts/verify.mjs` 167/167 — demo reconciliation: 16 workers,
    11 households, 9 active placements; commissions Rs 507,000 =
    339,000 received + 168,000 due; salaries billed Rs 473,000 =
    319,000 paid + 154,000 balance.
  - `scripts/qa-browser.mjs` 31/31 — unauth redirect, owner signup,
    deep-route refresh stays, session persists, operator blocked from
    /commissions /settings /salary, mobile dashboard, console clean.
  - `scripts/qa-day2.mjs` 71/71 — deep CRUD by use, auth hardening,
    money integrity, delete guards, CSV injection neutralised.
  - `scripts/qa-day3.mjs` 44/44 — empty states, print DOM +
    reconciliation, operator agreement has no commission, mobile 390px.
  - Production build OK (main 359.68 kB, gzip 106.86); secrets scan clean.
  - Browser QA ran on a build with empty `VITE_FIREBASE_*` overrides
    (local auth); production build keeps Firebase config from `.env`.
- Cloudflare: Day-4 build redeployed via API (8 files, SPA fallback).
  workers.dev toggle still DISABLED (URL 404) — dash.cloudflare.com
  Google sign-in (701) failed again 20 Dec with the same verification
  error, one attempt, nothing changed. Toggle remains dashboard-only;
  retry when dashboard sign-in works. Never ask Shahzaman to flip it.
- `vercel.json` added (Vite + SPA rewrite) for the interim Vercel link.

## QA gate (12 Dec standard)
1. Real `/` routing, refresh stays — verified (qa-browser deep-route).
2. Separate `/login`, persistent session — verified.
3. Owner own-email signup, operator role limits, no demo login — verified.
4. Google sign-in (Firebase) — code wired + project connected Day 2;
   live test pending a public domain (workers.dev toggle / Vercel domain
   in Firebase authorized domains).
5. Email verification (Firebase) — wired; live test pending as above.
6. CRUD by use, numbers reconcile, console clean, no secrets — verified.
   Groq assistant: offline answers verified; live call untested
   (owner pastes own key in Settings; CNIC/phone excluded from context).

## Honest gaps
- Data is localStorage-only: no shared database or backup; role gates are
  client-side. Firestore needed before real multi-staff use or sale.
- No live workers.dev link until the Cloudflare dashboard toggle works.
- Google sign-in / email verification live test pending public domain.
- Groq live answers untested (no owner key pasted yet).

## Links
- GitHub: https://github.com/Shahzaman-123/domestic-staff-agency
- Cloudflare (404 until toggle): https://domestic-staff-agency.shahzamaniqbal-studio.workers.dev
