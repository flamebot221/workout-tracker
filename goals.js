// Only optional targets belong in account metadata. Measurements remain local.
const goalsKey = 'myfit_goals_v1';
let goals = {};

function cleanGoals(input) {
  const result = {};
  if (!input || typeof input !== 'object') return result;
  for (const key of ['target','weeks','sleep','calories','protein','offset']) {
    const value = Number(input[key]);
    if (!(value > 0 && Number.isFinite(value))) continue;
    if (['weeks','calories','offset'].includes(key) && !Number.isSafeInteger(value)) continue;
    if ((key === 'weeks' && value > 5200) || (key === 'sleep' && value > 24)) continue;
    result[key] = value;
  }
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.time))) result.time = String(input.time);
  const date = String(input.start);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && localDateKey(new Date(date+'T12:00:00')) === date) result.start = date;
  if (input.balance === 'maintain' || (['deficit','surplus'].includes(input.balance) && result.offset)) result.balance = input.balance;
  if (!['deficit','surplus'].includes(result.balance)) delete result.offset;
  return result;
}

function scheduleLabel(g, today = localDateKey()) {
  if (!g.weeks) return g.start ? 'From ' + g.start : '';
  const span = g.weeks + (g.weeks === 1 ? ' week' : ' weeks');
  if (!g.start) return span;
  const days = (Date.parse(today) - Date.parse(g.start)) / 86400000;
  if (days < 0) return span + ' · Starts ' + g.start;
  if (days >= g.weeks * 7) return span + ' · Period complete';
  return 'Week ' + (Math.floor(days / 7) + 1) + ' of ' + g.weeks;
}

function balanceLabel(g) {
  if (g.balance === 'maintain') return 'Maintenance';
  return g.offset ? g.offset + ' kcal ' + g.balance : '';
}

function dayTime(day) {
  return day.exercises.length && goals.time ? goals.time : day.time;
}

function intakeLabel(total, target, unit) {
  if (!target) return 'No target set';
  const diff = Number((target - total).toFixed(unit === 'g' ? 1 : 0));
  return !diff ? 'Target reached' : Math.abs(diff) + ' ' + unit + (diff > 0 ? ' to ' : ' above ') + target + ' ' + unit;
}

function personalProgress(logs, g) {
  const entries = logs.filter(w => Number.isFinite(+w.weight) && +w.weight > 0 &&
    (!g.start || w.date >= g.start)).sort((a,b) => a.date.localeCompare(b.date));
  if (!entries.length) return {entries};
  const start = Number(entries[0].weight);
  const current = Number(entries.at(-1).weight);
  const change = +(current - start).toFixed(1);
  const result = {entries, start, current, change};
  if (!g.target) return result;
  const distance = g.target - start;
  if (!distance) {
    result.label = change === 0 ? 'At maintenance weight' : Math.abs(change) + ' kg ' + (change > 0 ? 'above' : 'below') + ' maintenance';
    return result;
  }
  const remaining = Math.max(0, (g.target - current) * Math.sign(distance));
  result.percent = remaining === 0 ? 100 : Math.max(0,Math.min(99,Math.round(change / distance * 100)));
  result.label = remaining ? result.percent + '% · ' + remaining.toFixed(1) + ' kg to go' : 'Goal reached';
  return result;
}

function renderPersonalGoals() {
  const el = id => document.getElementById(id);
  const logs = loadStorage(STORAGE_KEYS.WEIGH_INS, []);
  const stats = personalProgress(logs, goals);
  const current = logs[0]?.weight;
  const schedule = scheduleLabel(goals);
  const cards = [
    ['Current weight',current && current + ' kg'],
    ['Goal weight',goals.target && goals.target + ' kg'],
    ['Time period',schedule],
    ['Daily intake',goals.calories && goals.calories + ' kcal'],
    ['Calorie balance',balanceLabel(goals)],
    ['Daily protein',goals.protein && goals.protein + ' g'],
    ['Sleep',goals.sleep && goals.sleep + ' h']
  ].filter(([,value]) => value);
  const grid = el('goal-stats');
  grid.hidden = !cards.length;
  grid.replaceChildren();
  for (const [label,value] of cards) {
    const card = document.createElement('div');
    card.className = 'dashboard-card p-3 text-xs text-gray-400';
    card.textContent = label;
    const stat = document.createElement('strong');
    stat.className = 'block text-base font-bold text-white mt-1';
    stat.textContent = value;
    card.append(stat);
    grid.append(card);
  }
  const summary = [];
  if (current) summary.push('Latest ' + current + ' kg');
  const today = Date.parse(localDateKey());
  const recent = logs.filter(w => {
    const age = today - Date.parse(w.date);
    return age >= 0 && age < 7 * 86400000 && Number.isFinite(+w.weight);
  });
  if (recent.length) summary.push('7-day average ' + (recent.reduce((sum,w) => sum + Number(w.weight),0) / recent.length).toFixed(1) + ' kg');
  if (goals.target) summary.push('Goal ' + goals.target + ' kg');
  if (stats.entries.length > 1) summary.push((stats.change > 0 ? '+' : '') + stats.change + ' kg since ' + stats.entries[0].date);
  if (schedule) summary.push(schedule);
  el('metric-summary').textContent = summary.join(' · ') || 'Log a weigh-in or set an optional goal.';
  el('progress-percent-label').textContent = stats.label || '';
  el('weight-bar').hidden = stats.percent == null;
  el('progress-bar-fill').style.width = (stats.percent || 0) + '%';
  el('weight-trend').hidden = !logs.length && !goals.target;
  const chart = el('weight-chart');
  chart.textContent = stats.label || 'Log two weigh-ins during your goal period to see a trend.';
  const points = stats.entries.slice(-30);
  if (points.length < 2) return;
  const values = points.map(p => +p.weight);
  const low = Math.min(...values), range = Math.max(...values) - low;
  const first = Date.parse(points[0].date), last = Date.parse(points.at(-1).date);
  const line = points.map(p => [5 + 390 * (Date.parse(p.date)-first)/(last-first || 1),
    range ? 95 - 90 * (+p.weight-low)/range : 50].join(',')).join(' ');
  chart.innerHTML = `<svg viewBox="0 0 400 100" class="w-full" role="img" aria-label="Logged body weight over time">
    <polyline points="${line}" stroke="#E5A93C" stroke-width="3" fill="none" stroke-linejoin="round"/></svg>`;
  const caption = document.createElement('p');
  caption.textContent = points[0].date + ' · ' + values[0] + ' kg → ' + points.at(-1).date + ' · ' + values.at(-1) + ' kg';
  chart.append(caption);
}

function recordWeight(weight) {
  if (!Number.isFinite(weight) || weight <= 0) return;
  const list = loadStorage(STORAGE_KEYS.WEIGH_INS, []);
  const date = localDateKey();
  saveStorage(STORAGE_KEYS.WEIGH_INS, [{date,weight}, ...list.filter(w => w.date !== date)]);
}

function setupGoals(user, save) {
  goals = cleanGoals(user.user_metadata?.[goalsKey]);
  const dialog = document.getElementById('goals-dialog');
  const form = document.getElementById('goals-form');
  const fields = form.elements;
  const cancel = document.getElementById('goals-cancel');
  const feedback = document.getElementById('goals-feedback');
  function updateBalance() {
    const enabled = ['deficit','surplus'].includes(fields.balance.value);
    fields.offset.disabled = !enabled;
    fields.offset.required = enabled;
    if (!enabled) fields.offset.value = '';
  }
  function open(first = false) {
    document.getElementById('account').open = false;
    form.reset();
    for (const [name,value] of Object.entries(goals)) fields.namedItem(name).value = value;
    const recent = loadStorage(STORAGE_KEYS.WEIGH_INS, [])[0];
    fields.current.placeholder = recent ? 'Last ' + recent.weight + ' kg' : 'Log today';
    cancel.textContent = first ? 'Skip for now' : 'Cancel';
    updateBalance();
    feedback.textContent = '';
    dialog.showModal();
  }
  fields.balance.onchange = updateBalance;
  document.querySelectorAll('[data-goals]').forEach(button => button.onclick = () => open());
  cancel.onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    const next = cleanGoals(Object.fromEntries(new FormData(form)));
    if (next.weeks && !next.start) next.start = localDateKey();
    const weight = fields.current.valueAsNumber;
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = cancel.disabled = true;
    feedback.textContent = 'Saving…';
    const original = JSON.stringify(goals);
    try {
      if (JSON.stringify(next) !== original) await save(next);
      goals = next;
      if (weight > 0) recordWeight(weight);
      dialog.close();
      renderPersonalGoals();
      renderTodayChecklist();
      if (AppState.activeNav === 'dashboard') renderDashboardView();
      if (AppState.activeNav === 'workouts') renderWorkoutsView();
      if (AppState.activeNav === 'progress') renderProgressView();
      if (AppState.activeNav === 'diet') renderDietView();
      if (AppState.activeNav === 'tracker') {
        const day = WORKOUT_DAYS.find(d => d.id === AppState.currentDayId);
        document.getElementById('tracker-subtitle').textContent = dayTime(day) + ' • ' + day.subtitle;
      }
      showToast('Personal goals saved.', 'success');
    } catch { feedback.textContent = 'Could not save. Check your connection and try again.'; }
    finally { submit.disabled = cancel.disabled = false; }
  };
  dialog.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
  return open;
}
