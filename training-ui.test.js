const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const ctx = vm.createContext({
  document:{addEventListener(){}}, window:{addEventListener(){}}, Event,
  localStorage:{getItem:()=>null}
});
for (const file of ['app.js','training-ui.js']) {
  vm.runInContext(fs.readFileSync(__dirname+'/'+file,'utf8'), ctx);
}

test('weight buttons follow the equipment step and trigger autosave input events', () => {
  const events = [];
  const input = {value:'',dispatchEvent:event=>events.push(event.type)};
  const bench = {equipment:'Smith Machine'};
  ctx.adjustLoad(input,bench,1,60);
  assert.equal(input.value,65);
  ctx.adjustLoad(input,bench,-1,60);
  assert.equal(input.value,60);
  ctx.adjustLoad(input,{equipment:'Dumbbells'},1,60);
  assert.equal(input.value,62.5);
  assert.deepEqual(events,['input','input','input']);
});

test('previous sets skip today and unfinished sessions', () => {
  const entry = (date, weight, inProgress=false) => ({
    date,inProgress,exercises:[{id:'bench',sets:[{setNum:1,completed:true,weight,reps:8}]}]
  });
  const logs = [entry('2026-11-01',55),entry('2026-11-08',60),entry('2026-11-15',65,true),entry('2026-11-22',70)];
  const [set] = ctx.previousSets(logs,'bench','2026-11-22');
  assert.equal(ctx.previousLabel(set),'60 × 8');
  assert.equal(ctx.previousLabel(undefined),'—');
});
test('completion time handles short and long sessions', () => {
  const start = '2026-12-14T04:30:00Z';
  assert.equal(ctx.sessionDuration(start,'2026-12-14T04:30:30Z'),'<1 min');
  assert.equal(ctx.sessionDuration(start,'2026-12-14T05:42:00Z'),'1h 12 min');
});

vm.runInContext(fs.readFileSync(__dirname+'/overview.js','utf8'),ctx);
test('overview counts planned work and between-set rest without making up health data', () => {
  const day = {exercises:[
    {name:'Bench',primaryMuscle:'chest',sets:3,rest:120},
    {name:'Fly',primaryMuscle:'chest',sets:2,rest:60},
    {name:'Row',sets:2,rest:90}
  ]};
  const plan = ctx.sessionPlan(day);
  assert.equal(plan.sets,7);
  assert.equal(plan.minutes,7);
  assert.equal(plan.rows[0][1],5);
  assert.equal(plan.rows[1][0],'Row');
  vm.runInContext('AppState.isDeload = true',ctx);
  assert.equal(ctx.sessionPlan(day).sets,4);
  assert.equal(ctx.sessionPlan(day).minutes,2);
  assert.equal(ctx.sessionPlan({exercises:[]}).sets,0);
  vm.runInContext('AppState.isDeload = false',ctx);
});
