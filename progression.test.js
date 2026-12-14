const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const storage = new Map();
const context = vm.createContext({
  document: { addEventListener() {} }, window: { addEventListener() {} },
  localStorage: { getItem: key => storage.get(key), setItem: (k,v) => storage.set(k,v) }
});
vm.runInContext(fs.readFileSync(__dirname + '/app.js', 'utf8'), context);
const bench = vm.runInContext("WORKOUT_DAYS.flatMap(d => d.exercises).find(e => e.id === 'ex_barbell_bench')", context);
const sets = (...reps) => reps.map(r => ({ completed: true, weight: 60, reps: r }));
const plan = (work, prior) => context.coachTarget(bench, work, prior)?.plan;
const full = sets(10,10,10);
assert.equal(plan(full), '65 kg × 8 / 8 / 8 reps');
assert.equal(plan(sets(12,10,8)), '60 kg × 10 / 10 / 9 reps');
assert.equal(plan(sets(10,10)), undefined);
const miss = sets(9,8,7);
assert.equal(plan(miss), '60 kg × 9 / 8 / 8 reps');
assert.equal(plan(miss, miss), '60 kg × 9 · 60 kg × 8 · 55 kg × 8');
const mixed = sets(10,10,10);
mixed[2].weight = 50;
assert.equal(plan(mixed), '65 kg × 8 · 65 kg × 8 · 55 kg × 8');
const log = (date, work) => ({ date, exercises: [{id: bench.id, sets: work}] });
const logs = [log('2026-01-01',full), log('2026-01-08',miss), {...log('2026-01-15',full), inProgress:true}];
assert.equal(context.loadNextSessionTarget(bench, logs).plan, plan(miss));
full[2].reps = 9;
assert.equal(plan(full), '60 kg × 10 / 10 / 10 reps');
full[2].completed = false;
assert.equal(plan(full), undefined);
vm.runInContext('saveStorage(STORAGE_KEYS.LOAD_STEPS, {ex_barbell_bench: 2.5})', context);
assert.equal(plan(sets(10,10,10)), '62.5 kg × 8 / 8 / 8 reps');
vm.runInContext('AppState.isDeload = true', context);
assert.equal(plan(miss), undefined);
