// Home and profile use the current account's existing controls and data.
function renderIdentity() {
  const byId = id => document.getElementById(id);
  byId('profile-name').textContent = byId('account-name').textContent;
  byId('profile-email').textContent = byId('account-email').textContent;
  document.querySelectorAll('.user-photo').forEach(node => {
    const initials = byId('account-initials').textContent;
    node.textContent = initials;
    const src = byId('account-photo').getAttribute('src');
    if (!src) return;
    const photo = new Image();
    photo.alt = '';
    photo.referrerPolicy = 'no-referrer';
    photo.onerror = () => { node.textContent = initials; };
    photo.src = src;
    node.replaceChildren(photo);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-action]').forEach(button => {
    button.onclick = () => document.getElementById(button.dataset.action).click();
  });
});

function renderHomeLaunch(day, active, finished) {
  const workout = WORKOUT_DAYS.find(d => d.id === active?.dayId) || day;
  const rest = !workout.exercises.length;
  const start = document.getElementById('dash-start-workout-btn');
  document.getElementById('hero-session').textContent = workout.title;
  document.getElementById('hero-detail').textContent = active
    ? active.completedSets + ' of ' + active.totalSets + ' sets complete'
    : rest ? 'No session scheduled today' : workout.exercises.length + ' exercises · ' + dayTime(workout);
  start.textContent = active ? 'Resume workout →' : rest ? 'Choose a workout →'
    : finished ? 'Review today’s workout →' : 'Start today’s workout →';
  start.onclick = active ? () => resumeActiveWorkoutSession(active.dayId)
    : rest ? () => switchNavTab('workouts') : startTodayWorkoutSession;
  document.getElementById('dash-workout-status-badge').textContent =
    finished ? 'Completed' : active?.dayId === day.id ? 'In progress' : rest ? 'Recovery' : 'Scheduled';
}

function renderWeeklySplit() {
  const grid = document.getElementById('weekly-split-grid');
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - (now.getDay()+6)%7);
  const logged = new Set(loadStorage(STORAGE_KEYS.LOGS, [])
    .filter(l => !l.inProgress && l.exercises?.some(e => e.sets?.some(s => s.completed)))
    .map(l => l.completedAt ? localDateKey(new Date(l.completedAt)) : l.date));
  let completed = 0;
  grid.replaceChildren();
  routineDays.forEach((id,i) => {
    const date = new Date(monday);
    date.setDate(monday.getDate()+i);
    const day = WORKOUT_DAYS.find(d => d.id === id);
    const done = logged.has(localDateKey(date));
    if (done) completed++;
    const button = document.createElement('button');
    const state = done ? 'Done' : day.exercises.length ? 'Train' : 'Rest';
    button.className = done ? 'logged' : '';
    button.title = day.title;
    if (date.getDay() === now.getDay()) button.setAttribute('aria-current','date');
    button.innerHTML = `<span>${day.name.slice(0,3)}</span><strong>${date.getDate()}</strong><small>${state}</small>`;
    button.onclick = () => { AppState.programDayId = id; switchNavTab('workouts'); };
    grid.append(button);
  });
  const cursor = new Date(now);
  if (!logged.has(localDateKey(cursor))) cursor.setDate(cursor.getDate()-1);
  let streak = 0;
  while (logged.has(localDateKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate()-1);
  }
  document.getElementById('weekly-split-summary').textContent =
    completed + (completed === 1 ? ' day trained' : ' days trained') + (streak ? ' · ' + streak + '-day streak' : '');
}

function previousSets(logs,id,today) {
  const entries = logs.filter(l => !l.inProgress && l.date !== today)
    .sort((a,b) => b.date.localeCompare(a.date));
  for (const log of entries) {
    const sets = log.exercises?.find(e => e.id === id)?.sets;
    if (sets?.some(s => s.completed)) return sets;
  }
  return [];
}

function previousLabel(set) {
  if (!set?.completed) return '—';
  if (+set.reps > 0) return +set.weight > 0 ? +set.weight + ' × ' + +set.reps : +set.reps + ' reps';
  if (+set.duration > 0) return +set.duration + ' s';
  return '—';
}

function adjustLoad(input, ex, direction, previous) {
  const base = input.value === '' ? Number(previous) || 0 : Number(input.value);
  input.value = Math.max(0, Number((base + direction * weightStep(ex)).toFixed(2)));
  input.dispatchEvent(new Event('input', {bubbles:true}));
}

function wireExercise(card, ex, previous) {
  card.querySelectorAll('.set-row').forEach(row => {
    const n = Number(row.dataset.setNum);
    const last = previous.find(s => +s.setNum === n) || previous.find((s,i) => !s.setNum && i === n-1);
    const weight = row.querySelector('.input-weight');
    const reps = row.querySelector('.input-reps');
    const check = row.querySelector('.btn-check-set');
    check.setAttribute('aria-label', 'Complete set ' + n);
    check.setAttribute('aria-pressed', check.classList.contains('bg-emerald-500'));
    row.querySelector('.set-previous').textContent = previousLabel(last);
    if (reps) {
      reps.setAttribute('aria-label','Reps for set ' + n);
      reps.inputMode = 'numeric';
      reps.placeholder = '—';
    }
    if (!weight) return;
    weight.inputMode = 'decimal';
    weight.setAttribute('aria-label', 'Weight in kg for set ' + n);
    weight.placeholder = +last?.weight > 0 ? last.weight : '—';
    const group = weight.parentElement;
    group.className = 'load-control';
    group.querySelector('span')?.remove();
    for (const sign of [-1,1]) {
      const button = document.createElement('button');
      button.textContent = sign < 0 ? '−' : '+';
      button.setAttribute('aria-label',(sign < 0 ? 'Decrease' : 'Increase') + ' weight for set ' + n);
      button.onclick = () => adjustLoad(weight, ex, sign, last?.weight);
      if (sign < 0) group.prepend(button);
      else group.append(button);
    }
  });
}

function markNextExercise(container, changed) {
  let found = false;
  for (const card of container.querySelectorAll('.lift-card')) {
    const checks = card.querySelectorAll('.btn-check-set');
    const count = card.querySelectorAll('.btn-check-set.bg-emerald-500').length;
    const done = count === checks.length;
    const next = !found && !done;
    const state = card.querySelector('.lift-state');
    state.textContent = done ? '✓ Done' : (next ? 'Next · ' : '') + count + '/' + checks.length;
    card.classList.toggle('is-next', next);
    card.classList.toggle('is-done', done);
    if (next) found = true;
    if (!changed || card === changed) card.open = !done;
    else if (next) card.open = true;
  }
}

function sessionDuration(start, finish) {
  const elapsed = Math.floor((Date.parse(finish)-Date.parse(start))/1000);
  if (!Number.isFinite(elapsed) || elapsed < 0) return '—';
  if (elapsed < 60) return '<1 min';
  return (elapsed >= 3600 ? Math.floor(elapsed/3600)+'h ' : '') + Math.floor(elapsed%3600/60)+' min';
}
