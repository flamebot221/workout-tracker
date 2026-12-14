const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function device() {
  const data = new Map();
  const ctx = vm.createContext({
    document: {addEventListener() {}}, window: {addEventListener() {}},
    crypto: require('node:crypto').webcrypto, TextEncoder,
    localStorage: { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v) }
  });
  for (const file of ['app.js','cloud.js']) vm.runInContext(fs.readFileSync(__dirname + '/' + file, 'utf8'), ctx);
  return ctx;
}
const log = date => ({
  dayId:'thu', dayName:'Thursday', date, completedAt: date + 'T12:00:00Z',
  totalSets:3, completedSets:3, exercises:[{id:'ex_barbell_bench',name:'Smith Machine Flat Bench Press',
    sets:[1,2,3].map(setNum => ({setNum, weight:60, reps:10, completed:true}))}]
});
test('merge legacy logs and fallback DB, retry, restore to fresh device and update advice', async () => {
  const a = device(), b = device(), remote = [];
  const key = 'pumpd_workout_logs_v2';
  const older = log('2026-10-01');
  const newer = log('2026-10-08');
  a.fbPutSession(a.buildSessionRecord(older,{title:'Push'}));
  a.saveStorage(key,[older, newer, {...log('2026-10-15'), inProgress:true}]);
  const local = await a.migrateLogsToDB();
  assert.equal(local.length,2);
  await assert.rejects(a.syncWorkouts(local,[],async () => {throw Error('offline')}));
  assert.equal((await a.dbGetAllSessions()).length,2);
  const upload = async rows => remote.push(...rows);
  await a.syncWorkouts(local,[],upload);
  await a.syncWorkouts(local,remote,upload);
  assert.equal(remote.length,2);
  await b.syncWorkouts([],remote,upload);
  assert.equal((await b.dbGetAllSessions()).length,2);
  assert.equal(b.loadStorage(key,[])[0].exercises[0].sets[1].weight,60);
  assert.match(vm.runInContext("loadNextSessionTarget(WORKOUT_DAYS.find(d => d.id === 'thu').exercises[0]).plan", b), /^65 kg/);
  newer.completedAt = '2026-10-08T15:00:00Z';
  newer.exercises[0].sets[2].reps = 8;
  a.saveStorage(key,[older,newer]);
  await a.syncWorkouts(await a.migrateLogsToDB(),remote,upload);
  assert.equal(remote.length,3);
  await b.syncWorkouts(await b.migrateLogsToDB(),remote,upload);
  assert.equal(b.loadStorage(key,[])[0].exercises[0].sets[2].reps,8);
  assert.equal((await b.dbGetAllSessions()).length,2);
});
test('unsafe imports are rejected and drafts survive restore', () => {
  const a = device(), entry = log('2026-10-08');
  const record = a.buildSessionRecord(entry,{title:'Push'});
  assert.throws(() => a.parseWorkout(JSON.stringify({...record,title:'<script>'})));
  a.saveStorage('pumpd_workout_logs_v2',[{...entry, inProgress:true}]);
  assert.equal(a.restoreWorkoutLogs([record]),false);
});
