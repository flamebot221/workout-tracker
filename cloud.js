// Only public Supabase project URL and publishable key belong here. See CLOUD.md.
const supabaseConfig = {
  url: 'https://xicuzcaxxbrxjbsupvtn.supabase.co',
  publishableKey: 'sb_publishable_gzJaPNHD53YqxLG5EQt3PQ_9Ft5gWj_'
};

function parseWorkout(payload) {
  const record = JSON.parse(payload);
  if (record.dayId === 'strava') {
    const session = stravaSession(record.strava);
    if (record.id !== session.id) throw Error('Invalid Strava ID');
    return session;
  }
  if ('strava' in record) throw Error('Invalid workout source');
  // Historical names and set values are rendered in HTML by the tracker.
  const safe = value => typeof value === 'string' && !/[<>"'\x00-\x1f]/.test(value);
  const number = n => n == null || n === '' || (typeof n === 'number' && Number.isFinite(n)) ||
    (typeof n === 'string' && /^\d+(\.\d+)?$/.test(n));
  if (!/^\d{4}-\d\d-\d\d$/.test(record.date) || !/^(sun|mon|tue|wed|thu|fri|sat)$/.test(record.dayId) ||
      record.id !== record.date + '_' + record.dayId || !safe(record.completedAt) ||
      !safe(record.dayName) || !safe(record.title) ||
      ![record.totalSets, record.completedSets, record.volume].every(number) ||
      !Array.isArray(record.exercises) || !record.exercises.every(ex =>
        safe(ex.name) && (!ex.id || /^ex_\w+$/.test(ex.id)) && Array.isArray(ex.sets) &&
        ex.sets.every(set => ['setNum','weight','reps','duration','durationLeft','durationRight','distance']
          .every(key => number(set[key]))))) throw Error('Invalid workout');
  return record;
}

function restoreWorkoutLogs(records) {
  const logs = loadStorage(STORAGE_KEYS.LOGS, []);
  let changed = false;
  for (const record of records) {
    if (record.strava) continue;
    const index = logs.findIndex(l => l.date === record.date && l.dayId === record.dayId);
    const old = logs[index];
    if (old && (old.inProgress || (old.completedAt || old.timestamp || '') >= record.completedAt)) continue;
    const day = WORKOUT_DAYS.find(d => d.id === record.dayId);
    const exercises = record.exercises.map(e => ({
      ...e, id: e.id || day?.exercises.find(ex => ex.name === e.name)?.id
    }));
    const entry = { ...record, exercises, inProgress: false, timestamp: record.completedAt };
    if (old) logs[index] = entry;
    else logs.push(entry);
    changed = true;
  }
  if (changed) {
    logs.sort((a,b) => b.date.localeCompare(a.date));
    localStorage.setItem(storageKey(STORAGE_KEYS.LOGS), JSON.stringify(logs));
  }
  return changed;
}

async function syncWorkouts(local, remote, upload) {
  const versions = new Map(remote.map(({id, payload}) => [id, parseWorkout(payload)]));
  const missing = [];
  for (const session of local) {
    const payload = JSON.stringify(session);
    parseWorkout(payload);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
    const id = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    if (!versions.has(id)) {
      missing.push({id, payload});
      versions.set(id, session);
    }
  }
  for (let i = 0; i < missing.length; i += 100) await upload(missing.slice(i, i + 100));
  const records = latestSessions([...versions.values()]);
  for (const record of records) {
    const current = local.find(s => s.id === record.id);
    if ((!current || record.completedAt > current.completedAt) && !await dbPutSession(record)) {
      throw Error('Local storage full');
    }
  }
  const changed = restoreWorkoutLogs(records) || records.some(r => r.strava && !local.some(s => s.id === r.id));
  return { records, changed };
}

function accountLabel(user) {
  return user.email || (user.phone ? 'Mobile ending in ' + user.phone.slice(-4) : 'your account');
}

function googleLoginOptions(redirectTo) {
  return {provider:'google', options:{redirectTo, queryParams:{prompt:'select_account'}}};
}

// Keep the original stores in place for their owner. All other users get
// independent IndexedDB and localStorage namespaces, even on the same phone.
async function accountStoragePrefix(user) {
  const ownerKey = 'pumpd_cloud_owner_v1';
  const prefix = 'myfit:' + user.id + ':';
  const owner = localStorage.getItem(ownerKey);
  if (owner) return owner === user.id ? '' : prefix;
  if (localStorage.getItem(prefix + 'separate')) return prefix;
  let legacy = [...Object.values(STORAGE_KEYS), SESSION_FALLBACK_KEY]
    .some(key => ![STORAGE_KEYS.LAST_TAB, STORAGE_KEYS.REST_TARGET].includes(key) && localStorage.getItem(key) != null);
  if (!legacy && window.indexedDB?.databases) {
    try { legacy = (await indexedDB.databases()).some(d => d.name === DB_NAME); } catch {}
  }
  if (legacy && confirm('This browser has older tracker data. Only choose OK if it belongs to you. Link it to ' +
      accountLabel(user) + ' and sync finished workouts? Cancel opens a separate profile and leaves the older data untouched.')) {
    if (!localStorage.getItem(ownerKey)) localStorage.setItem(ownerKey, user.id);
    if (localStorage.getItem(ownerKey) === user.id) return '';
  }
  localStorage.setItem(prefix + 'separate', '1');
  return prefix;
}

window.workoutCloud = (() => {
  const el = id => document.getElementById(id);
  let db, currentSync, busy = false, queued = false, activeId = null, authRevision = 0;
  let firstRoutinePrompt = null;
  function status(label, message) {
    el('cloud-state').textContent = label;
    el('account-state').textContent = label === 'Backed up' ? 'Synced · ' + new Date().toLocaleTimeString() : label;
    el('profile-status').textContent = el('account-state').textContent;
    el('cloud-message').textContent = message;
  }
  function counts(records) {
    el('local-count').textContent = records.length;
    el('set-count').textContent = records.reduce((n, s) =>
      n + s.exercises.reduce((sum, e) => sum + e.sets.filter(set => set.completed).length, 0), 0);
  }
  function sync() {
    if (!activeId) return Promise.resolve(false);
    if (busy) { queued = true; return currentSync; }
    currentSync = syncAccount();
    return currentSync;
  }
  async function syncAccount() {
    busy = true;
    el('cloud-sync').disabled = el('account-sync').disabled = true;
    try {
      const local = await migrateLogsToDB();
      counts(local);
      const {data: {session}, error} = await db.auth.getSession();
      if (error) throw error;
      const user = session?.user;
      if (!user || user.id !== activeId) return;
      if (!navigator.onLine) {
        status('Offline', 'Workouts stay on this device. Sync will retry when you reconnect.');
        return;
      }
      status('Syncing…', 'Checking saved workouts and restoring missing sessions.');
      const remote = [];
      let cursor = '';
      while (true) {
        const { data, error } = await db.from('workout_versions').select('id,payload')
          .eq('user_id', user.id).gt('id', cursor).order('id').limit(200);
        if (error) throw error;
        if (!data.length) break;
        remote.push(...data);
        cursor = data[data.length - 1].id;
      }
      const result = await syncWorkouts(local, remote, async rows => {
        const { error } = await db.from('workout_versions').upsert(
          rows.map(row => ({ ...row, user_id: user.id })),
          { onConflict: 'user_id,id', ignoreDuplicates: true }
        );
        if (error) throw error;
      });
      counts(result.records);
      if (firstRoutinePrompt) {
        const prompt = firstRoutinePrompt;
        firstRoutinePrompt = null;
        if (!result.records.length && !document.body.classList.contains('locked')) prompt();
      }
      el('cloud-count').textContent = result.records.length;
      status('Backed up', accountLabel(user) + ' · Finished workouts synced ' + new Date().toLocaleString());
      if (result.changed && AppState.activeNav === 'dashboard') renderDashboardView();
      if (result.changed && AppState.activeNav === 'progress') renderProgressView();
      return true;
    } catch (error) {
      if (error.code === 'PGRST205') {
        status('Setup needed', 'The workout table is missing. Run supabase.sql in the Supabase SQL Editor, then tap Sync now.');
      } else if (error.code === '42501') {
        status('Access denied', 'Check the workout table permissions in Supabase, then tap Sync now.');
      } else status('Retry needed', 'Sync incomplete. Check your connection, database access and device storage. Your local history is still available.');
      console.warn('Workout sync failed', error.code || error.name);
    } finally {
      busy = false;
      el('cloud-sync').disabled = el('account-sync').disabled = false;
      if (queued) { queued = false; sync(); }
    }
  }

  const note = message => { el('login-note').textContent = message; };
  const home = () => new URL('./', location.href).href;
  function showProfile(user) {
    const metadata = user.user_metadata || {};
    const name = String(metadata.full_name || metadata.name || accountLabel(user).split('@')[0]);
    el('account-name').textContent = name;
    el('account-email').textContent = user.email || '';
    el('account-initials').textContent = name.trim().split(/\s+/).slice(0,2).map(s => s[0]).join('').toUpperCase();
    const picture = el('account-photo');
    const initials = el('account-initials');
    picture.removeAttribute('src');
    picture.hidden = true;
    initials.hidden = false;
    const url = metadata.avatar_url || metadata.picture;
    if (/^https:\/\/[\w-]+\.googleusercontent\.com\//i.test(url)) {
      picture.onload = () => { picture.hidden = false; initials.hidden = true; };
      picture.src = url;
    }
    renderIdentity();
  }

  async function handleSession(user, revision) {
    if (revision !== authRevision) return;
    if (activeId && activeId !== user?.id) {
      document.body.classList.add('locked');
      location.replace(home());
      return;
    }
    if (!user) {
      el('cloud-login').hidden = false;
      const switching = sessionStorage.getItem('myfit_switch');
      sessionStorage.removeItem('myfit_switch');
      note(switching ? 'Choose another Google account or sign in below.' : 'Use Google or sign in with your tracker email.');
      try {
        const response = await fetch(supabaseConfig.url + '/auth/v1/settings', {
          headers: {apikey: supabaseConfig.publishableKey}, cache: 'no-store'
        });
        if (!response.ok) throw Error();
        const settings = await response.json();
        if (revision !== authRevision) return;
        el('google-login').disabled = !settings.external?.google;
        if (!settings.external?.google) note('Google sign-in is awaiting setup. Email sign-in is available below.');
      } catch {
        note('Unable to check Google sign-in. Check your connection or use email.');
        el('login-retry').hidden = false;
      }
      return;
    }
    if (activeId) { showProfile(user); return; }
    const prefix = await accountStoragePrefix(user);
    if (revision !== authRevision) return;
    storagePrefix = prefix;
    activeId = user.id;
    showProfile(user);
    el('cloud-login').hidden = true;
    el('cloud-sync').hidden = false;
    el('cloud-password').value = '';
    const savePreference = async (key,value) => {
      const { data, error } = await db.auth.updateUser({ data: { [key]: value } });
      if (error || data.user?.id !== activeId) throw Error('Could not save. Check your account and connection, then retry.');
    };
    const firstSetup = shouldOfferRoutine(user, loadStorage(STORAGE_KEYS.LAST_TAB, null));
    const openGoals = setupGoals(user, value => savePreference(goalsKey,value));
    const openRoutine = setupRoutine(user, plan => savePreference(routineKey,plan), firstSetup);
    if (firstSetup) firstRoutinePrompt = openRoutine;
    startTracker();
    document.body.classList.remove('locked');
    setupAdmin().catch(clearAdmin);
    setupStrava(db, user.id, sync);
    setupUpdateNotifications(db).catch(() => {});
    el('update-sync').disabled = false;
    el('update-status').textContent = 'Back up your workouts and load the latest version.';
    el('update-sync').onclick = async () => {
      if (AppState.activeNav === 'tracker') autoSaveWorkoutSession();
      el('update-sync').disabled = true;
      el('update-status').textContent = 'Backing up workouts…';
      try {
        if (busy) await currentSync;
        if (await sync()) {
          location.reload();
          return;
        }
        el('update-status').textContent = 'Sync could not finish. Check your connection and try again.';
      } finally {
        el('update-sync').disabled = false;
      }
    };
    if (sessionStorage.getItem('myfit_offer_goals') === user.id) {
      sessionStorage.removeItem('myfit_offer_goals');
      if (!user.user_metadata?.[goalsKey]) openGoals(true);
    }
    sync();
  }

  async function signOut(switching) {
    if (AppState.activeNav === 'tracker') autoSaveWorkoutSession();
    if (switching) sessionStorage.setItem('myfit_switch', '1');
    const {error} = await db.auth.signOut({scope:'local'});
    if (error) {
      sessionStorage.removeItem('myfit_switch');
      status('Sign-out failed', 'Check your connection and retry.');
      showToast('Sign-out failed. Please retry.', 'warning');
    }
  }

  let adminRequest = 0;
  function clearAdminReport() {
    adminRequest++;
    el('admin-users').replaceChildren();
    el('admin-status').textContent = '';
  }

  function clearAdmin() {
    clearAdminReport();
    el('admin-dialog').close();
    el('account-admin').hidden = el('profile-admin').hidden = true;
  }

  async function setupAdmin() {
    const request = ++adminRequest;
    const {data, error} = await db.rpc('myfit_is_admin');
    if (request !== adminRequest || error || data !== true) return;
    const dialog = el('admin-dialog');
    el('account-admin').hidden = el('profile-admin').hidden = false;
    dialog.onclose = clearAdminReport;
    el('account-admin').onclick = () => {
      el('account').open = false;
      dialog.showModal();
      loadAdminReport();
    };
    el('admin-refresh').onclick = loadAdminReport;
  }

  async function loadAdminReport() {
    clearAdminReport();
    const request = adminRequest;
    el('admin-status').textContent = 'Loading accounts…';
    el('admin-refresh').disabled = true;
    try {
      const {data, error} = await db.rpc('myfit_user_report');
      if (request !== adminRequest) return;
      if (error?.code === '42501') {
        clearAdmin();
        showToast('Admin access required.', 'warning');
        return;
      }
      if (error) throw error;
      const cutoff = Date.now() - 30 * 86400000;
      const recent = data.filter(user => Date.parse(user.last_sign_in) >= cutoff).length;
      el('admin-status').textContent = data.length + ' accounts · ' + recent + ' signed in over the past 30 days';
      const date = value => value ? new Date(value).toLocaleDateString() : 'Never';
      for (const user of data) {
        const item = document.createElement('li');
        item.className = 'p-3 rounded-xl border border-white/10 text-xs text-gray-300 space-y-1';
        const email = document.createElement('strong');
        email.className = 'block text-sm text-white break-all';
        email.textContent = user.email || 'No email';
        const account = document.createElement('p');
        account.textContent = 'Joined ' + date(user.joined_at) + ' · Last sign-in ' + date(user.last_sign_in);
        const activity = document.createElement('p');
        activity.textContent = 'Synced workouts ' + user.sessions + ' · Latest workout ' + (user.last_workout || 'None');
        item.append(email, account, activity);
        el('admin-users').append(item);
      }
    } catch {
      if (request === adminRequest) el('admin-status').textContent = 'Unable to load accounts. Try Refresh when online.';
    } finally {
      if (request === adminRequest) el('admin-refresh').disabled = false;
    }
  }

  function menuActions() {
    const menu = el('account');
    document.addEventListener('click', event => {
      if (!menu.contains(event.target)) menu.open = false;
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.open) {
        menu.open = false;
        menu.querySelector('summary').focus();
      }
    });
    el('account-sync').onclick = el('cloud-sync').onclick = sync;
    el('account-progress').onclick = () => {
      menu.open = false;
      switchNavTab('progress');
      el('backup-title').scrollIntoView({block:'center'});
    };
    el('account-export').onclick = () => { menu.open = false; exportSessionJSON(); };
    el('account-switch').onclick = () => signOut(true);
    el('cloud-out').onclick = () => signOut(false);
  }

  async function connect() {
    el('login-retry').onclick = () => location.replace(home());
    try {
      const {createClient} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/+esm');
      db = createClient(supabaseConfig.url, supabaseConfig.publishableKey, {auth:{flowType:'pkce'}});
      menuActions();
      el('google-login').onclick = async () => {
        el('google-login').disabled = true;
        note('Opening Google…');
        try {
          const {error} = await db.auth.signInWithOAuth(googleLoginOptions(home()));
          if (error) throw error;
        } catch {
          el('google-login').disabled = false;
          note('Google sign-in failed. Try again or use email.');
        }
      };
      el('cloud-login').onsubmit = async event => {
        event.preventDefault();
        const input = {email: el('cloud-email').value.trim(), password: el('cloud-password').value};
        const create = event.submitter === el('cloud-create');
        if (create && input.password.length < 8) return note('Choose a password of at least 8 characters.');
        try {
          const {data,error} = create ? await db.auth.signUp({...input, options:{emailRedirectTo:home()}})
            : await db.auth.signInWithPassword(input);
          if (error) note(error.message);
          else if (!data.session) note('Confirm your email, then sign in here.');
        } catch { note('Unable to reach Supabase. Please retry.'); }
        finally { el('cloud-password').value = ''; }
      };
      db.auth.onAuthStateChange((event, session) => {
        const revision = ++authRevision;
        const user = session?.user;
        if (activeId && activeId !== user?.id) {
          clearAdmin();
          el('routine-dialog').close();
          el('goals-dialog').close();
          document.body.classList.add('locked');
        }
        setTimeout(() => handleSession(user, revision).catch(loginError), 0);
      });
    } catch { loginError(); }
  }
  function loginError() {
    note('Unable to open your account. Check your connection and browser storage, then retry.');
    el('login-retry').hidden = false;
  }
  document.addEventListener('DOMContentLoaded', connect);
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  window.addEventListener('online', sync);
  return { sync };
})();

document.addEventListener('DOMContentLoaded', () => {
  const picker = document.getElementById('backup-file');
  document.getElementById('import-backup').onclick = () => picker.click();
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = '';
    try {
      const incoming = JSON.parse(await file.text()).map(row => parseWorkout(JSON.stringify(row)));
      const existing = await migrateLogsToDB();
      const missing = latestSessions(incoming).filter(r => !existing.some(s => s.id === r.id));
      if (!missing.length) return showToast('No new sessions in this backup.', 'info');
      if (!confirm('Import ' + missing.length + ' missing sessions? Existing workouts stay unchanged. Linked accounts will sync these sessions.')) return;
      for (const row of missing) {
        if (!await dbPutSession(row)) throw Error('Local storage full');
      }
      restoreWorkoutLogs(missing);
      renderProgressView();
      window.workoutCloud.sync();
      showToast('Imported ' + missing.length + ' sessions.', 'success');
    } catch {
      showToast('Import incomplete. Check the workout JSON file and device storage.', 'warning');
    }
  };
});
