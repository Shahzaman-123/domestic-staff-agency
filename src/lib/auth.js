// Auth: Firebase Auth when VITE_FIREBASE_* config is present (production path:
// email/password + Google sign-in + email verification). Until a Firebase
// project is connected, a local account store is used so the owner can sign
// up with their own email today — passwords are salted SHA-256 hashes, never
// plaintext, and there is NO seeded/demo login. Session persists in
// localStorage across refresh and reopen.
// Firebase is lazy-loaded (dynamic import) so the main bundle stays small;
// it is only fetched when a sign-in/sign-up/Google action actually runs.

const cfg = {
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env?.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env?.VITE_FIREBASE_APP_ID,
};
export const firebaseReady = !!(cfg.apiKey && cfg.authDomain && cfg.projectId);
let fbPromise = null;
async function fb() {
  if (!firebaseReady) return null;
  if (!fbPromise) {
    fbPromise = (async () => {
      const [{ initializeApp }, authMod] = await Promise.all([
        import('firebase/app'), import('firebase/auth'),
      ]);
      const appMod = await import('firebase/app');
      return { auth: authMod.getAuth(initializeApp(cfg)), initializeApp, deleteApp: appMod.deleteApp, ...authMod };
    })().catch(() => null);
  }
  return fbPromise;
}

const ACCOUNTS = 'domestic-accounts-v1';
const SESSION = 'domestic-session-v1';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

// Session is validated against the account store on every load: a stored
// session whose email has no account (or whose role was tampered with in
// localStorage) never grants access — role always comes from the account.
export const getSession = () => {
  const sess = read(SESSION, null);
  if (!sess?.email) return null;
  const acct = read(ACCOUNTS, []).find((a) => a.email === sess.email);
  if (!acct) { localStorage.removeItem(SESSION); return null; }
  return { ...sess, name: acct.name, role: acct.role };
};
export const setSession = (s) => (s ? write(SESSION, s) : localStorage.removeItem(SESSION));
export const listAccounts = () => read(ACCOUNTS, []).map(({ hash, salt, ...a }) => a);

async function hashPw(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const newSalt = () => [...crypto.getRandomValues(new Uint8Array(16))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');
const checkCredentials = (name, email, password) => {
  if (name !== undefined && !String(name).trim()) throw new Error('Enter your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  if (!password || password.length < 6) throw new Error('Password must be at least 6 characters.');
};

export async function signUp({ name, email, password }) {
  email = email.trim().toLowerCase(); name = String(name || '').trim();
  checkCredentials(name, email, password);
  // Public sign-up is only for the first (owner) account. After that, staff
  // accounts are created by the owner in Staff & Roles — otherwise anyone
  // with the link could self-create an operator account and see worker
  // CNICs and phone numbers.
  if (read(ACCOUNTS, []).length > 0)
    throw new Error('This agency already has an owner account. Ask the owner to create your staff account in Staff & Roles, then sign in.');
  const F = await fb();
  if (F) {
    const cred = await F.createUserWithEmailAndPassword(F.auth, email, password);
    await F.sendEmailVerification(cred.user);
    const accounts = read(ACCOUNTS, []);
    const role = 'owner';
    if (!accounts.find((a) => a.email === email)) {
      accounts.push({ name, email, role, provider: 'firebase', verified: false });
      write(ACCOUNTS, accounts);
    }
    const session = { name, email, role, provider: 'firebase', verified: cred.user.emailVerified };
    setSession(session);
    return { session, notice: 'Verification email sent. Please verify your email, then sign in.' };
  }
  const accounts = read(ACCOUNTS, []);
  if (accounts.find((a) => a.email === email)) throw new Error('An account with this email already exists. Sign in instead.');
  const salt = newSalt();
  const role = 'owner';
  accounts.push({ name, email, role, provider: 'local', verified: false, salt, hash: await hashPw(password, salt) });
  write(ACCOUNTS, accounts);
  const session = { name, email, role, provider: 'local', verified: false };
  setSession(session);
  return { session, notice: role === 'owner' ? 'Owner account created.' : 'Account created.' };
}

export async function signIn({ email, password }) {
  email = email.trim().toLowerCase();
  const local = read(ACCOUNTS, []).find((a) => a.email === email && a.hash);
  if (local) {
    if ((await hashPw(password, local.salt)) !== local.hash) throw new Error('Wrong password.');
    const session = { name: local.name, email, role: local.role, provider: 'local', verified: !!local.verified };
    setSession(session);
    return session;
  }
  const F = await fb();
  if (F) {
    const cred = await F.signInWithEmailAndPassword(F.auth, email, password);
    const accounts = read(ACCOUNTS, []);
    let acct = accounts.find((a) => a.email === email);
    if (!acct) {
      acct = { name: cred.user.displayName || email, email, role: 'operator', provider: 'firebase', verified: cred.user.emailVerified };
      accounts.push(acct); write(ACCOUNTS, accounts);
    }
    const session = {
      name: acct?.name || cred.user.displayName || email, email,
      role: acct?.role || 'operator', provider: 'firebase', verified: cred.user.emailVerified,
    };
    setSession(session);
    return session;
  }
  throw new Error('No account found for this email. Create an account first.');
}

export async function signInGoogle() {
  const F = await fb();
  if (!F) {
    throw new Error('Google sign-in activates once Firebase is connected (see README: create the Firebase project, add this domain to Authorized domains, set VITE_FIREBASE_* keys). Email sign-up works now.');
  }
  const cred = await F.signInWithPopup(F.auth, new F.GoogleAuthProvider());
  const email = cred.user.email.toLowerCase();
  const accounts = read(ACCOUNTS, []);
  let acct = accounts.find((a) => a.email === email);
  if (!acct) {
    acct = { name: cred.user.displayName || email, email, role: accounts.length === 0 ? 'owner' : 'operator', provider: 'google', verified: true };
    accounts.push(acct); write(ACCOUNTS, accounts);
  }
  const session = { name: acct.name, email, role: acct.role, provider: 'google', verified: true };
  setSession(session);
  return session;
}

// Owner creates staff accounts (operator) with their own emails.
export async function createStaffAccount({ name, email, password, role }) {
  email = email.trim().toLowerCase(); name = String(name || '').trim();
  checkCredentials(name, email, password);
  if (!['owner', 'operator'].includes(role)) throw new Error('Choose a valid role.');
  const accounts = read(ACCOUNTS, []);
  if (accounts.find((a) => a.email === email)) throw new Error('That email already has an account.');
  const F = await fb();
  if (F) {
    // Secondary Firebase app so creating the staff login does not sign the owner out.
    const secondary = F.initializeApp(cfg, `staff-${Date.now()}`);
    try {
      const staffAuth = F.getAuth(secondary);
      const cred = await F.createUserWithEmailAndPassword(staffAuth, email, password);
      await F.sendEmailVerification(cred.user);
      await F.signOut(staffAuth);
      accounts.push({ name, email, role, provider: 'firebase', verified: false });
      write(ACCOUNTS, accounts);
      return listAccounts();
    } finally {
      try { await F.deleteApp(secondary); } catch { /* already gone */ }
    }
  }
  const salt = newSalt();
  accounts.push({ name, email, role, provider: 'local', verified: false, salt, hash: await hashPw(password, salt) });
  write(ACCOUNTS, accounts);
  return listAccounts();
}
export function removeAccount(email) {
  const accounts = read(ACCOUNTS, []);
  const target = accounts.find((a) => a.email === email);
  // Never remove the last owner — the agency would be locked out of money pages.
  if (target?.role === 'owner' && accounts.filter((a) => a.role === 'owner').length <= 1)
    return listAccounts();
  write(ACCOUNTS, accounts.filter((a) => a.email !== email));
  return listAccounts();
}

export async function logOut() {
  const F = await fb();
  if (F) { try { await F.signOut(F.auth); } catch { /* already out */ } }
  setSession(null);
}
export { hashPw };
