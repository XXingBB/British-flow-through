// Database-backed regressions for the disposable local E2E database only.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

const databaseUrl = 'postgres://bft:bft2026@127.0.0.1:5433/bft_e2e_20261202'
assert.equal(new URL(databaseUrl).hostname, '127.0.0.1')
assert.equal(new URL(databaseUrl).pathname, '/bft_e2e_20261202')
Object.assign(process.env, { DATABASE_URL: databaseUrl, SMTP_USER: '', SMTP_PASS: '', DEEPSEEK_API_KEY: '', WXPAY_APPID: '', WXPAY_MCHID: '', WXPAY_PRIVATE_KEY: '', ALIPAY_APPID: '', ALIPAY_PRIVATE_KEY: '', ALIPAY_PUBLIC_KEY: '' })
const { db } = await import('../src/db.js')
const RW = await import('../src/rewards.js')
const FEAT = await import('../src/features.js')
const { normalizePlan, generatePlan } = await import('../src/ai.js')
const { validateProfileFields, validatePagination, positiveDays, validateWordFields } = await import('../src/validation.js')
assert.equal(db.prepare('SELECT current_database() name').get().name, 'bft_e2e_20261202')

const runId = Date.now().toString(36) + crypto.randomBytes(3).toString('hex')
const email = `api-regression-${runId}@bft.test`
const uid = db.prepare("INSERT INTO users(email,password_hash,nickname,role,onboarded) VALUES(?,?,'API regression','user',1)").run(email, 'unused-test-hash').lastInsertRowid
const results = []
const extraUsers = []
const extraWords = []
async function test(name, fn) {
  try { await fn(); results.push({ name, status: 'passed' }) }
  catch (error) { results.push({ name, status: 'failed', error: error.message }) }
  console.log(results.at(-1).status.toUpperCase() + ' ' + name)
}
function reset(balance = 100) { db.prepare('INSERT INTO user_points(user_id,balance,total_earned) VALUES(?,?,0) ON CONFLICT(user_id) DO UPDATE SET balance=EXCLUDED.balance').run(uid, balance) }
function snapshot() { return { balance: RW.getPoints(uid).balance, logs: Number(db.prepare('SELECT COUNT(*) n FROM point_logs WHERE user_id=?').get(uid).n), uses: FEAT.getUsage(uid, 'coach') } }

try {
  await test('invalid profile dates and exam values reject; leap day is valid', () => {
    assert.ok(validateProfileFields({ examGoal: 'unknown', examDate: 'not-a-date' }))
    assert.ok(validateProfileFields({ examDate: '2027-02-29' }))
    assert.equal(validateProfileFields({ examGoal: 'ielts', examDate: '2028-02-29' }), null)
    for (const value of [-1, 0, 1.5, 'bad', true, [1], {}, null, '']) assert.equal(positiveDays(value), null)
  })
  await test('negative, decimal and nonnumeric pagination return400', () => {
    for (const query of [{limit:'-1'},{offset:'-1'},{days:'1.5'},{limit:'bad'},{limit:['1','2']}]) {
      let response; let next = false
      validatePagination({ query }, { status(code) { response=code;return this }, json() {} }, () => {next=true})
      assert.equal(response,400);assert.equal(next,false)
    }
  })
  await test('legacy weekday-string plan recovers seven task objects', () => {
    const plan=normalizePlan({days:['周一','周二','周三','周四','周五','周六','周日']},{examGoal:'cet4'})
    assert.equal(plan.days.length,7);assert.ok(plan.days.every(d=>d.tasks.length>=2))
  })
  await test('new rule generation contains seven executable days', async () => {
    const plan=await generatePlan({profile:{examGoal:'toefl'},stats:{}})
    assert.equal(plan.days.length,7);assert.ok(plan.days.every(d=>d.day&&d.tasks.length>=2));assert.equal(plan.source,'rule')
  })
  await test('nested savepoint rollback preserves outer transaction', () => {
    reset(100)
    db.transaction(()=>{
      db.prepare('UPDATE user_points SET balance=90 WHERE user_id=?').run(uid)
      assert.throws(()=>db.transaction(()=>{db.prepare('UPDATE user_points SET balance=1 WHERE user_id=?').run(uid);throw new Error('fixture failure')}))
      assert.equal(RW.getPoints(uid).balance,90)
    })
    assert.equal(RW.getPoints(uid).balance,90)
  })
  await test('failed feature persistence rolls back debit, log and usage', () => {
    reset(100);const before=snapshot()
    assert.throws(()=>db.transaction(()=>{assert.equal(FEAT.consumeFeature(uid,'coach').ok,true);throw new Error('simulate history write failure')}))
    assert.deepEqual(snapshot(),before)
  })
  await test('failed bonus fulfilment rolls back redemption debit and history', () => {
    reset(100);const before=snapshot()
    const invalid={...RW.MALL.find(i=>i.id==='agent_pack'),value:'invalid-integer'}
    assert.throws(()=>RW.redeemItem(uid,invalid))
    assert.deepEqual(snapshot(),before)
    assert.equal(Number(db.prepare('SELECT COUNT(*) n FROM redeem_logs WHERE user_id=?').get(uid).n),0)
  })
  await test('bonus redemption succeeds atomically and adds five legacy credits', () => {
    reset(100);const r=RW.redeemItem(uid,RW.MALL.find(i=>i.id==='agent_pack'))
    assert.equal(r.points.balance,50);assert.equal(r.quota.bonus,5)
  })
  await test('two independent DB workers cannot overdraw one feature balance', async () => {
    reset(2)
    const script=`const { parentPort,workerData } = await import('node:worker_threads'); const { consumeFeature } = await import(workerData.features); parentPort.postMessage(consumeFeature(workerData.uid,'coach'));`
    const run=()=>new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('data:text/javascript,'+encodeURIComponent(script)),{workerData:{uid,features:new URL('../src/features.js',import.meta.url).href}})
      worker.once('message',value=>{resolve(value);worker.terminate()});worker.once('error',reject)
    })
    const values=await Promise.all([run(),run()]);assert.equal(values.filter(v=>v.ok).length,1);assert.equal(RW.getPoints(uid).balance,0)
  })
  await test('word text fields and tags reject object coercion or invalid JSON', () => {
    for (const body of [{meaning:{}},{phonetic:[]},{exam:[]},{tags:'invalid-json'},{tags:'{}'},{tags:[{}]},{word:['array']}]) assert.ok(validateWordFields(body))
    assert.equal(validateWordFields({word:'example',meaning:'示例',tags:'["test"]'}),null)
    assert.equal(validateWordFields({word:'example',tags:['test']}),null)
  })
  await test('deleted actor cannot recreate points after an awaited AI result', () => {
    const email=`api-await-delete-${runId}@bft.test`
    const deleted=db.prepare("INSERT INTO users(email,password_hash,role) VALUES(?,'unused','user')").run(email).lastInsertRowid
    extraUsers.push(deleted)
    db.prepare('DELETE FROM users WHERE id=?').run(deleted)
    let saved=false
    assert.throws(()=>FEAT.commitFeature(deleted,'coach',()=>{saved=true;return {}}),error=>error.status===401)
    assert.equal(saved,false)
    assert.equal(Number(db.prepare('SELECT COUNT(*) n FROM user_points WHERE user_id=?').get(deleted).n),0)
  })
  await test('deleted target word rejects delayed save without debit or orphan history', () => {
    reset(100);const before=snapshot();const wordId=`api-await-word-${runId}`
    extraWords.push(wordId)
    db.prepare("INSERT INTO words(id,word,exam) VALUES(?,'awaitword','cet4')").run(wordId)
    db.prepare('DELETE FROM words WHERE id=?').run(wordId)
    let saved=false
    assert.throws(()=>FEAT.commitFeature(uid,'sentence',()=>{saved=true;return {}},{wordId}),error=>error.status===404)
    assert.equal(saved,false);assert.deepEqual(snapshot(),before)
  })
  await test('two administrators concurrently deleting each other leave one valid actor', async () => {
    const created=['a','b'].map(label=>db.prepare("INSERT INTO users(email,password_hash,role) VALUES(?,'unused','admin')").run(`api-admin-race-${label}-${runId}@bft.test`).lastInsertRowid)
    extraUsers.push(...created)
    const script=`const {parentPort,workerData}=await import('node:worker_threads');const {withAdminTarget}=await import(workerData.locks);const {db}=await import(workerData.db);try{withAdminTarget(workerData.actor,workerData.target,({target,adminCount})=>{if(target.role==='admin'&&adminCount<=1)throw Object.assign(new Error('last administrator'),{status:400});db.prepare('DELETE FROM users WHERE id=?').run(target.id)});parentPort.postMessage({ok:true})}catch(error){parentPort.postMessage({ok:false,status:error.status,message:error.message})}`
    const run=(actor,target)=>new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('data:text/javascript,'+encodeURIComponent(script)),{workerData:{actor,target,locks:new URL('../src/record-locks.js',import.meta.url).href,db:new URL('../src/db.js',import.meta.url).href}})
      worker.once('message',value=>{resolve(value);worker.terminate()});worker.once('error',reject)
    })
    const values=await Promise.all([run(created[0],created[1]),run(created[1],created[0])])
    assert.equal(values.filter(value=>value.ok).length,1)
    assert.equal(values.find(value=>!value.ok).status,401)
    const survivors=db.prepare('SELECT id FROM users WHERE id=? OR id=?').all(...created)
    assert.equal(survivors.length,1)
  })
} finally {
  // Only this test-created identity and its rows are removed.
  db.transaction(()=>{for(const table of ['point_logs','user_points','feature_usage','redeem_logs','user_bonus'])db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(uid);db.prepare('DELETE FROM users WHERE id=? AND email=?').run(uid,email);for(const id of extraUsers)db.prepare('DELETE FROM users WHERE id=?').run(id);for(const id of extraWords)db.prepare('DELETE FROM words WHERE id=?').run(id)})
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
  const output=path.join(root,'artifacts','e2e-fixes',runId)
  fs.mkdirSync(output,{recursive:true})
  const summary={runId,total:results.length,passed:results.filter(r=>r.status==='passed').length,failed:results.filter(r=>r.status==='failed').length,results}
  fs.writeFileSync(path.join(output,'backend-regressions.json'),JSON.stringify(summary,null,2))
  console.log(JSON.stringify({total:summary.total,passed:summary.passed,failed:summary.failed,output}))
  process.exitCode=summary.failed?1:0
}
