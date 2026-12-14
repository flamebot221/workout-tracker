// The overview visualizes the scheduled routine, including deload adjustments.
function plannedSets(ex) {
  return AppState.isDeload ? Math.max(1,ex.sets-1) : ex.sets;
}

function sessionPlan(day) {
  let sets = 0, rest = 0;
  const groups = new Map();
  for (const ex of day.exercises) {
    const count = plannedSets(ex);
    const group = ex.primaryMuscle || ex.name;
    sets += count;
    rest += Math.max(0,count-1) * (ex.rest || 0);
    groups.set(group,(groups.get(group) || 0) + count);
  }
  const rows = [...groups].sort((a,b) => b[1]-a[1]);
  if (rows.length > 3) rows.push(['Other',rows.splice(2).reduce((sum,row) => sum+row[1],0)]);
  return {sets,minutes:Math.round(rest/60),rows};
}

function renderPlanCard(day, active, finished) {
  const el = id => document.getElementById(id);
  const index = WORKOUT_DAYS.indexOf(day);
  const next = WORKOUT_DAYS.slice(index+1).concat(WORKOUT_DAYS.slice(0,index)).find(d => d.exercises.length);
  const workout = WORKOUT_DAYS.find(d => d.id === active?.dayId) || (day.exercises.length ? day : next || day);
  const plan = sessionPlan(workout);
  const launch = el('dash-start-workout-btn');
  el('hero-plan').textContent = active ? 'In progress' : day.exercises.length ? 'Today’s workout' : 'Up next · ' + workout.name;
  el('hero-session').textContent = workout.title;
  el('hero-detail').textContent = active ? active.completedSets + ' of ' + active.totalSets + ' sets complete'
    : !day.exercises.length ? 'Rest today · Preview your next session' : finished ? 'Session complete' :
      [workout.name,goals.time,AppState.isDeload ? 'Deload' : 'Planned session'].filter(Boolean).join(' · ');
  el('orbit-sets').textContent = plan.sets;
  el('orbit-moves').textContent = workout.exercises.length;
  el('orbit-rest').textContent = plan.minutes;
  const breakdown = el('plan-breakdown');
  breakdown.replaceChildren();
  for (const [label,n] of plan.rows) {
    const row = document.createElement('div');
    row.innerHTML = '<strong></strong><span></span><i></i>';
    row.firstChild.textContent = n + (n === 1 ? ' set' : ' sets');
    row.querySelector('span').textContent = label.replaceAll('-',' ');
    row.style.setProperty('--share',(100*n/plan.sets)+'%');
    breakdown.append(row);
  }
  launch.textContent = active ? 'Resume workout →' : !day.exercises.length ? 'Preview routine →'
    : finished ? 'Review workout →' : 'Start workout →';
  launch.onclick = active ? () => resumeActiveWorkoutSession(active.dayId) : day.exercises.length ? startTodayWorkoutSession
    : () => openRoutineDay(workout.id);
  el('dash-workout-status-badge').textContent = finished ? 'Completed' : active?.dayId === day.id ? 'In progress'
    : day.exercises.length ? 'Scheduled' : 'Recovery';
}

function openRoutineDay(id) {
  AppState.programDayId = id;
  switchNavTab('workouts');
}

function setupExerciseSearch() {
  const box = document.querySelector('.fit-search');
  const input = document.getElementById('find-exercise');
  const toggle = document.getElementById('find-toggle');
  const list = document.getElementById('find-results');
  function close() {
    list.hidden = true;
    box.classList.remove('expanded');
    toggle.setAttribute('aria-expanded','false');
  }
  function find() {
    const q = input.value.trim().toLowerCase();
    list.replaceChildren();
    list.hidden = false;
    box.classList.add('expanded');
    toggle.setAttribute('aria-expanded','true');
    for (const day of WORKOUT_DAYS) {
      day.exercises.forEach((ex,index) => {
        if (!(ex.name+' '+day.name+' '+ex.equipment).toLowerCase().includes(q)) return;
        const item = document.createElement('button');
        item.textContent = day.name.slice(0,3)+' · '+ex.name;
        item.onclick = () => {
          close();
          input.value = '';
          openRoutineDay(day.id);
          const row = document.getElementById('prog-exercises-list').children[index];
          row.scrollIntoView({block:'center'});
          row.tabIndex = -1;
          row.focus({preventScroll:true});
        };
        list.append(item);
      });
    }
    if (!list.childElementCount) list.textContent = 'No matching exercises in your routine.';
  }
  toggle.onclick = () => {
    if (!list.hidden) return close();
    find();
    input.focus();
  };
  input.oninput = input.onfocus = find;
  box.onkeydown = event => {
    if (event.key === 'Escape') { close(); toggle.focus(); }
    if (event.key === 'Enter' && event.target === input) list.querySelector('button')?.click();
  };
  document.addEventListener('click', event => { if (!box.contains(event.target)) close(); });
  box.onfocusout = event => { if (event.relatedTarget && !box.contains(event.relatedTarget)) close(); };
}

document.addEventListener('DOMContentLoaded', () => {
  setupExerciseSearch();
  document.getElementById('today-link').onclick = () => openRoutineDay(getTodayDayId());
  const wave = document.getElementById('timer-wave');
  for (const height of [5,4,3,3,4,5,6,4,3,4,5,7,5,4]) {
    const column = document.createElement('span');
    for (let i=0;i<height;i++) column.append(document.createElement('i'));
    wave.append(column);
  }
});
