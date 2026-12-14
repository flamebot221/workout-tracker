// Only public Supabase project URL and publishable key belong here. See CLOUD.md.
const supabaseConfig = {
  url: 'https://xicuzcaxxbrxjbsupvtn.supabase.co',
  publishableKey: 'sb_publishable_gzJaPNHD53YqxLG5EQt3PQ_9Ft5gWj_'
};

function parseWorkout(payload) {
  const record = JSON.parse(payload);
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
    localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(logs));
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
  const changed = restoreWorkoutLogs(records);
  return { records, changed };
}

window.workoutCloud = (() => {
  const el = id => document.getElementById(id);
  const ownerKey = 'pumpd_cloud_owner_v1';
  let db, busy = false, queued = false, connecting = false;
  function status(label, message) {
    el('cloud-state').textContent = label;
    el('cloud-message').textContent = message;
  }
  function counts(records) {
    el('local-count').textContent = records.length;
    el('set-count').textContent = records.reduce((n, s) =>
      n + s.exercises.reduce((sum, e) => sum + e.sets.filter(set => set.completed).length, 0), 0);
  }
  async function sync() {
    if (busy) { queued = true; return; }
    busy = true;
    el('cloud-sync').disabled = el('cloud-out').disabled = true;
    try {
      const local = await migrateLogsToDB();
      counts(local);
      if (!supabaseConfig) {
        status('On device', 'Cloud backup needs Supabase setup. Download a copy before clearing browser data.');
        return;
      }
      if (!db) { await connect(); return; }
      const {data: {session}, error} = await db.auth.getSession();
      if (error) throw error;
      const user = session?.user;
      if (!user) return;
      if (localStorage.getItem(ownerKey) !== user.id) {
        status('Account mismatch', 'This browser is linked to another account. Use the original account or a separate browser profile.');
        return;
      }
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
      el('cloud-count').textContent = result.records.length;
      status('Backed up', user.email + ' · Finished workouts synced ' + new Date().toLocaleString());
      if (result.changed && AppState.activeNav === 'progress') renderProgressView();
    } catch (error) {
      if (error.code === 'PGRST205') {
        status('Setup needed', 'The workout table is missing. Run supabase.sql in the Supabase SQL Editor, then tap Sync now.');
      } else if (error.code === '42501') {
        status('Access denied', 'Check the workout table permissions in Supabase, then tap Sync now.');
      } else status('Retry needed', 'Sync incomplete. Check your connection, database access and device storage. Your local history is still available.');
      console.warn('Workout sync failed', error.code || error.name);
    } finally {
      busy = false;
      el('cloud-sync').disabled = el('cloud-out').disabled = false;
      if (queued) { queued = false; sync(); }
    }
  }

  async function connect() {
    if (connecting) return;
    connecting = true;
    try {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/+esm');
      db = createClient(supabaseConfig.url, supabaseConfig.publishableKey);
      el('cloud-out').onclick = async () => {
        const {error} = await db.auth.signOut({ scope: 'local' });
        if (error) status('Sign-out failed', 'Check your connection and retry.');
      };
      el('cloud-login').onsubmit = async event => {
        event.preventDefault();
        const input = { email: el('cloud-email').value.trim(), password: el('cloud-password').value };
        const create = event.submitter === el('cloud-create');
        const {data, error} = create ? await db.auth.signUp({ ...input, options: { emailRedirectTo: location.origin + location.pathname } }) : await db.auth.signInWithPassword(input);
        el('cloud-password').value = '';
        if (error) status('Sign-in failed', error.message);
        else if (!data.session) status('Check email', 'Confirm your email, then sign in here.');
      };
      db.auth.onAuthStateChange((event, session) => {
        if (event === 'TOKEN_REFRESHED') return;
        const user = session?.user;
        el('cloud-login').hidden = !!user;
        el('cloud-sync').hidden = el('cloud-out').hidden = !user;
        el('cloud-count').textContent = '—';
        if (!user) {
          status('On device', 'Sign in to merge past and future finished workouts. Local copies remain after sign-out. Use a private browser profile.');
          return;
        }
        if (!localStorage.getItem(ownerKey)) {
          if (!confirm('Link this browser to ' + user.email + ' and sync all finished workouts? Local copies remain after sign-out.')) {
            setTimeout(() => db.auth.signOut({scope: 'local'}), 0);
            return;
          }
          localStorage.setItem(ownerKey, user.id);
        }
        setTimeout(sync, 0);
      });
    } finally {
      connecting = false;
    }
  }
  document.addEventListener('DOMContentLoaded', () => {
    el('cloud-sync').onclick = sync;
    el('cloud-sync').hidden = !supabaseConfig;
    sync();
  });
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
