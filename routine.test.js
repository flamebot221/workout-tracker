const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function tracker() {
  const storage = new Map();
  const ctx = vm.createContext({
    document:{addEventListener(){}, getElementById(){ return {}; }}, window:{addEventListener(){}},
    localStorage:{getItem:key=>storage.get(key), setItem:(key,val)=>storage.set(key,val)}, TextEncoder
  });
  for (const file of ['app.js','routine.js','cloud.js']) vm.runInContext(fs.readFileSync(__dirname+'/'+file,'utf8'),ctx);
  return ctx;
}
const bench = ['Bench press',3,8,10,120,0];
const plan = {mon:['Push',[bench, ['Push-ups',2,10,15,60,3]]],sun:['Legs',[['Squats',4,5,8,90,0]]]};
test('only a fresh profile without a saved choice or history needs onboarding', () => {
  const t = tracker();
  assert.equal(t.shouldOfferRoutine({},null),true);
  assert.equal(t.shouldOfferRoutine({},'dashboard'),false);
  for (const choice of ['default',plan]) {
    assert.equal(t.shouldOfferRoutine({user_metadata:{myfit_routine_v1:choice}},null),false);
  }
  t.saveStorage('pumpd_workout_logs_v2',[{date:'2026-10-01'}]);
  assert.equal(t.shouldOfferRoutine({},null),false);
});
test('saved weeks restore rest days, weights, bodyweight and stable exercise IDs', () => {
  const t = tracker();
  const original = t.routineWeek('default');
  t.applyRoutine(JSON.parse(JSON.stringify(plan)));
  const week = vm.runInContext('WORKOUT_DAYS',t);
  assert.equal(week[0].title,'Legs');
  assert.equal(week[2].exercises.length,0);
  const [ex,pushups] = week[1].exercises;
  assert.equal(pushups.weighted,false);
  assert.equal(ex.id,t.routineExercise('mon',['Bench press',4,6,8,60,0]).id);
  const sets = Array.from({length:3},()=>({weight:60,reps:10,completed:true}));
  assert.equal(t.coachTarget(ex,sets).plan,'65 kg × 8 / 8 / 8 reps');
  const record = t.buildSessionRecord({date:'2026-12-14',dayId:'mon',dayName:'Monday',exercises:[{id:ex.id,name:ex.name,sets}]},week[1]);
  assert.equal(t.parseWorkout(JSON.stringify(record)).exercises[0].id,ex.id);
  t.applyRoutine('default');
  assert.equal(week[1].title,original[1].title);
  assert.equal(week[0].exercises.length,0);
});
test('reject empty, duplicate, unsafe or invalid exercises', () => {
  const t = tracker();
  assert.throws(()=>t.routineWeek({}));
  for (const rows of [[bench,bench],[['<img>',1,2,3,4,1]],[['Row',1,12,6,0,1]],[]]) {
    assert.throws(()=>t.routineWeek({tue:['Pull',rows]}));
  }
});
