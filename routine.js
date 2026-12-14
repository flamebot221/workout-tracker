// The profile stores a compact weekly plan. Never render raw profile metadata.
const routineDays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const equipmentTypes = ['Barbell / Smith', 'Dumbbells', 'Machine / cable', 'Bodyweight', 'Other weight'];
const routineKey = 'myfit_routine_v1';
const defaultWeek = WORKOUT_DAYS.slice();

function routineName(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max ||
      !/^[\p{L}\p{N}\p{M} .()+/°–-]+$/u.test(value)) {
    throw Error('Use letters, numbers, spaces or simple punctuation in names.');
  }
  return value.trim();
}

function routineExercise(day, row) {
  if (!Array.isArray(row) || row.length !== 6) throw Error('Invalid exercise.');
  const [raw, sets, min, max, rest, equipment] = row;
  const name = routineName(raw, 60);
  if (![sets,min,max,rest,equipment].every(Number.isInteger) ||
      sets < 1 || sets > 20 || min < 1 || max < min || max > 200 ||
      rest < 0 || rest > 900 || !equipmentTypes[equipment]) {
    throw Error('Check sets (1–20), reps (1–200, minimum first) and rest (0–900 seconds).');
  }
  // Keep history attached when a user changes the exercise order or rep range.
  const key = Array.from(name.toLowerCase(), c => c.codePointAt(0).toString(36)).join('_');
  return makeExercise('ex_custom_' + day + '_' + equipment + '_' + key,
    name, sets, min, max, rest, equipmentTypes[equipment], '', '', {weighted:equipment !== 3});
}

function routineWeek(plan) {
  if (plan === 'default') return defaultWeek;
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw Error('Invalid routine.');
  if (new TextEncoder().encode(JSON.stringify(plan)).length > 3000) throw Error('This routine is too large. Shorten exercise names or remove some rows.');
  const week = defaultWeek.map(day => {
    const entry = plan[day.id];
    if (!entry) return {...day, title:'Rest day', badge:'Rest', time:'Recovery', subtitle:'No workout scheduled',
      muscles:[], exercises:[], warmup:'No warm-up scheduled.', cardio:'Rest or choose light activity.'};
    if (!Array.isArray(entry) || !Array.isArray(entry[1]) || !entry[1].length) {
      throw Error('Add an exercise to ' + day.name + ' or leave it as a rest day.');
    }
    const title = routineName(entry[0], 32);
    const exercises = entry[1].map(row => routineExercise(day.id, row));
    if (new Set(exercises.map(e => e.id)).size !== exercises.length) throw Error('Duplicate exercise on ' + day.name + '.');
    return {...day, title, badge:'Train', time:'Custom routine', muscles:[], exercises,
      subtitle:exercises.map(e => e.name).join(' · '), warmup:'Warm up for your first exercise.',
      cardio:'Follow your chosen sets, reps and rest times.'};
  });
  if (!week.some(d => d.exercises.length)) throw Error('Add at least one exercise to your week.');
  return week;
}

function applyRoutine(plan) {
  const week = routineWeek(plan);
  WORKOUT_DAYS.splice(0, WORKOUT_DAYS.length, ...week);
  if (plan !== 'default') {
    document.getElementById('program-heading').textContent = 'My weekly routine';
    document.getElementById('program-description').textContent = 'Change your plan from the account menu.';
    document.getElementById('hero-plan').textContent = 'My weekly routine';
    TODAY_CHECKLIST_ITEMS[0].title = 'Today’s workout';
    TODAY_CHECKLIST_ITEMS[1].title = 'Workout warm-up';
    TODAY_CHECKLIST_ITEMS[1].detail = 'Warm up for the session you planned.';
  }
}

function shouldOfferRoutine(user, previousUse) {
  return !user.user_metadata?.[routineKey] && !previousUse &&
    !loadStorage(STORAGE_KEYS.LOGS, []).length && !loadStorage(STORAGE_KEYS.ACTIVE_DRAFT, null);
}

function setupRoutine(user, save) {
  const el = id => document.getElementById(id);
  const dialog = el('routine-dialog'), form = el('routine-form'), days = el('routine-days');
  const plan = user.user_metadata?.[routineKey] || 'default';
  try { applyRoutine(plan); }
  catch { showToast('Saved routine could not load. Using the standard plan.', 'warning'); }
  const custom = plan !== 'default' && WORKOUT_DAYS[0] !== defaultWeek[0];
  const message = el('routine-error');
  const library = new Map(defaultWeek.flatMap(d => d.exercises.map(ex => [ex.name,ex])));
  el('exercise-library').replaceChildren(...Array.from(library.keys(), name => new Option(name,name)));
  let saving = false;
  function addExercise(group, values = ['',3,8,12,90,2]) {
    const row = el('exercise-template').content.firstElementChild.cloneNode(true);
    const fields = row.querySelectorAll('input, select');
    equipmentTypes.forEach((label,i) => fields[5].add(new Option(label,String(i))));
    fields.forEach((field,i) => field.value = values[i]);
    fields[0].onchange = () => {
      const ex = library.get(fields[0].value);
      if (!ex) return;
      const type = /smith|barbell|ez[- ](?:curl )?bar/i.test(ex.equipment) ? 0 : /dumbbell/i.test(ex.equipment) ? 1 : 2;
      [ex.sets, ex.minReps, ex.maxReps, ex.rest, type].forEach((v,i) => fields[i+1].value = v);
    };
    row.querySelector('button').onclick = () => {
      row.remove();
      group.querySelector('summary span').textContent = group.querySelectorAll('fieldset').length || 'Rest';
    };
    group.querySelector('.routine-rows').append(row);
    group.querySelector('summary span').textContent = group.querySelectorAll('fieldset').length;
    return fields[0];
  }
  function buildEditor() {
    days.replaceChildren();
    routineDays.forEach(id => {
      const day = defaultWeek.find(d => d.id === id);
      const entry = custom && plan[id];
      const group = document.createElement('details');
      group.dataset.day = id;
      group.open = id === 'mon';
      group.innerHTML = `<summary>${day.name}<span>Rest</span></summary>
        <label>Workout name<input maxlength="32" placeholder="${day.name} workout"></label>
        <div class="routine-rows"></div><button type="button" class="btn-dark">+ Add exercise</button>`;
      group.querySelector('input').value = entry ? entry[0] : '';
      group.querySelector('button').onclick = () => addExercise(group).focus();
      if (entry) entry[1].forEach(values => addExercise(group,values));
      days.append(group);
    });
  }
  function readEditor() {
    const result = {};
    for (const group of days.children) {
      const rows = Array.from(group.querySelectorAll('fieldset'), row =>
        Array.from(row.querySelectorAll('input, select'), (field,i) => i ? Number(field.value) : field.value.trim()));
      const title = group.querySelector('input').value.trim();
      const id = group.dataset.day;
      if (title || rows.length) result[id] = [title || defaultWeek.find(d => d.id === id).name + ' workout',rows];
    }
    return result;
  }
  function edit(enabled) {
    el('routine-options').hidden = enabled;
    form.hidden = !enabled;
    el('routine-heading').textContent = enabled ? 'Build your week' : 'Choose your routine';
    message.textContent = '';
    dialog.scrollTop = 0;
  }
  async function commit(value) {
    if (saving) return;
    try {
      routineWeek(value);
      const today = new Date().toISOString().slice(0,10);
      if (loadStorage(STORAGE_KEYS.LOGS, []).some(l => l.date === today && l.inProgress &&
        l.exercises?.some(e => e.sets?.some(hasLoggedSetValue)))) {
        throw Error('Finish today’s active session before changing your routine.');
      }
      saving = true;
      message.textContent = 'Saving routine…';
      dialog.querySelectorAll('button').forEach(b => b.disabled = true);
      await save(value);
      location.reload();
    } catch (error) {
      message.textContent = error.message || 'Could not save. Check your connection and retry.';
      saving = false;
      dialog.querySelectorAll('button').forEach(b => b.disabled = false);
    }
  }
  el('routine-default').onclick = () => {
    if (!custom || confirm('Replace your custom schedule with the current routine? Your logged workouts will stay in history.')) commit('default');
  };
  el('routine-custom').textContent = custom ? 'Edit my routine' : 'Build my own';
  el('routine-custom').onclick = () => edit(true);
  el('routine-back').onclick = () => edit(false);
  el('routine-close').onclick = () => dialog.close();
  dialog.oncancel = event => { if (saving) event.preventDefault(); };
  form.addEventListener('invalid', event => { event.target.closest('details').open = true; }, true);
  form.onsubmit = event => { event.preventDefault(); commit(readEditor()); };
  function open() {
    el('account').open = false;
    buildEditor();
    edit(false);
    dialog.showModal();
  }
  el('account-routine').onclick = open;
  return open;
}
