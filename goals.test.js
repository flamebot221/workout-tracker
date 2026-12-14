const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const storage = new Map();
const t = vm.createContext({
  window:{addEventListener(){}}, document:{addEventListener(){}},
  localStorage:{getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v)}
});
for (const file of ['app.js','goals.js']) vm.runInContext(fs.readFileSync(__dirname + '/' + file,'utf8'),t);

test('empty profiles have no personal defaults or invented weight', () => {
  assert.equal(Object.keys(t.cleanGoals({})).length,0);
  assert.equal(t.personalProgress([],{}).current,undefined);
  assert.equal(t.intakeLabel(75,null,'g'),'No target set');
  assert.equal(t.scheduleLabel({}),'');
  assert.equal(t.checklistItems().length,2);
});

test('weight stays local to the account, even with the same workout', () => {
  const targets = t.cleanGoals({current:'70', target:'78', balance:'surplus', offset:'250', protein:'123'});
  assert.equal(targets.current,undefined);
  assert.equal(t.balanceLabel(targets),'250 kcal surplus');
  assert.equal(t.intakeLabel(100,targets.protein,'g'),'23 g to 123 g');
  assert.equal(t.cleanGoals({balance:'maintain', offset:'250'}).offset,undefined);
  assert.equal(t.cleanGoals({balance:'deficit',offset:'300'}).calories,undefined);
  vm.runInContext("storagePrefix='myfit:first:'",t);
  t.recordWeight(70);
  t.recordWeight(71);
  assert.equal(t.loadStorage('pumpd_weigh_ins_v2',[]).length,1);
  vm.runInContext("storagePrefix='myfit:second:'",t);
  assert.equal(t.loadStorage('pumpd_weigh_ins_v2',[]).length,0);
});
test('progress supports loss, gain, overshoot and maintenance', () => {
  const logs = [{date:'2026-11-03',weight:75},{date:'2026-11-02',weight:70},{date:'2026-11-01',weight:80}];
  assert.equal(t.personalProgress(logs,{target:70}).percent,50);
  assert.equal(t.personalProgress(logs,{target:80,start:'2026-11-02'}).percent,50);
  assert.equal(t.personalProgress(logs,{target:78}).percent,100);
  assert.equal(t.personalProgress(logs,{target:80}).label,'5 kg below maintenance');
  assert.equal(t.personalProgress(logs,{target:90}).percent,0);
  assert.equal(t.personalProgress(logs,{start:'2026-12-01'}).entries.length,0);
});
test('goal period uses personal start date and weeks', () => {
  const g = t.cleanGoals({weeks:'4',start:'2026-11-01',time:'07:30',sleep:'8'});
  assert.equal(t.scheduleLabel(g,'2026-11-08'),'Week 2 of 4');
  assert.match(t.scheduleLabel(g,'2026-11-29'),/complete/);
  assert.equal(t.cleanGoals({time:'31:67',start:'2026-02-31'}).start,undefined);
});
