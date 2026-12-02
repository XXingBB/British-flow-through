/** Behavioral regression tests for the real web/src/api.ts. No browser/network. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'artifacts', 'e2e-20261202', 'after-fixes', 'api-session-tests.json');
const requireWeb = createRequire(path.join(ROOT, 'web', 'package.json'));
const ts = requireWeb('typescript');
const source = await fs.readFile(path.join(ROOT, 'web', 'src', 'api.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  fileName: 'api.ts', reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, strict: true },
});
const diagnostics = (compiled.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
assert.equal(diagnostics.length, 0, 'api.ts transpilation failed');

const report = {
  source: 'web/src/api.ts', startedAt: new Date().toISOString(),
  runtime: process.version, method: 'TypeScript transpileModule + isolated Node vm with fake browser globals and deterministic fetch responses',
  realNetworkCalls: 0, cases: [],
};

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function response(status, data, delayedJson) {
  return { status, ok: status >= 200 && status < 300, json: async () => delayedJson ? delayedJson() : data };
}
function createRuntime(handler, online = true) {
  const values = new Map();
  const calls = [];
  const events = [];
  const timers = new Set();
  let uuid = 0;
  class FakeEvent { constructor(type) { this.type = type; } }
  class FakeCustomEvent extends FakeEvent { constructor(type, options) { super(type); this.detail = options?.detail; } }
  const localStorage = {
    getItem: key => values.has(String(key)) ? values.get(String(key)) : null,
    setItem: (key, value) => values.set(String(key), String(value)),
    removeItem: key => values.delete(String(key)),
    clear: () => values.clear(),
  };
  const context = {
    exports: {}, localStorage, navigator: { onLine: online },
    crypto: { randomUUID: () => 'test-session-' + (++uuid) },
    Event: FakeEvent, CustomEvent: FakeCustomEvent,
    window: { dispatchEvent(event) { events.push({ type: event.type, detail: event.detail }); return true; } },
    location: { pathname: '/home', href: '/home' },
    setTimeout(fn, delay, ...args) { const timer = setTimeout(() => { timers.delete(timer); fn(...args); }, delay); timers.add(timer); return timer; },
    clearTimeout(timer) { clearTimeout(timer); timers.delete(timer); },
    fetch(url, options = {}) {
      const call = { url: String(url), method: options.method || 'GET', headers: { ...(options.headers || {}) }, body: options.body, credentials: options.credentials };
      calls.push(call);
      // This is the only fetch reachable from the transpiled product module.
      return Promise.resolve().then(() => handler(call, calls.length));
    },
  };
  vm.createContext(context, { name: 'bft-api-session-test' });
  new vm.Script(compiled.outputText, { filename: 'web/src/api.ts.transpiled.cjs' }).runInContext(context);
  return {
    api: context.exports.api, setToken: context.exports.setToken, getToken: context.exports.getToken,
    calls, events, context,
    refreshCalls: () => calls.filter(call => call.url === '/api/auth/refresh').length,
    cleanEvidence() {
      return {
        requests: calls.map(({ url, method, credentials }) => ({ url, method, credentials })),
        requestCount: calls.length, refreshCount: calls.filter(call => call.url === '/api/auth/refresh').length,
        events: events.map(event => ({ type: event.type, ...(event.detail && typeof event.detail.balance === 'number' ? { balance: event.detail.balance } : {}) })),
      };
    },
    dispose() { for (const timer of timers) clearTimeout(timer); timers.clear(); },
  };
}
function outcome(promise) {
  // Attach rejection handling immediately so intentionally delayed assertions do not
  // create unhandled rejections in the Node process.
  return promise.then(value => ({ ok: true, value }), error => ({ ok: false, error }));
}
async function rejectsCode(resultPromise, code) {
  const result = await resultPromise;
  assert.equal(result.ok, false, 'Expected request rejection');
  assert.equal(result.error.code, code);
  return result.error;
}
function noExpiryEvents(runtime) {
  assert.equal(runtime.events.filter(event => event.type === 'bft:auth-expired').length, 0, 'Unexpected session-expired event');
}
async function persist() {
  report.updatedAt = new Date().toISOString();
  report.summary = {
    total: report.cases.length,
    pass: report.cases.filter(item => item.status === 'PASS').length,
    fail: report.cases.filter(item => item.status === 'FAIL').length,
  };
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(report, null, 2), 'utf8');
}
async function test(id, name, fn) {
  const start = Date.now();
  let runtime;
  let deadline;
  try {
    const make = (handler, online) => { runtime = createRuntime(handler, online); return runtime; };
    const detail = await Promise.race([
      fn(make),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('Session behavior did not settle within 5 seconds')), 5_000); }),
    ]);
    report.cases.push({ id, name, status: 'PASS', ms: Date.now() - start, detail, evidence: runtime?.cleanEvidence() });
  } catch (error) {
    report.cases.push({ id, name, status: 'FAIL', ms: Date.now() - start, error: String(error?.message || error), evidence: runtime?.cleanEvidence() });
  } finally { clearTimeout(deadline); runtime?.dispose(); }
  await persist();
  const item = report.cases.at(-1);
  console.log(`${item.status} ${item.id} ${item.name}${item.error ? ': ' + item.error : ''}`);
}

await test('SESSION-01', '离线fetch失败保留登录且不刷新令牌', async make => {
  const runtime = make(() => { throw new TypeError('simulated offline'); }, false);
  runtime.setToken('fixture-A');
  const error = await rejectsCode(outcome(runtime.api.get('/profile/summary')), 'NETWORK_ERROR');
  assert.match(error.message, /离线/);
  assert.equal(runtime.getToken(), 'fixture-A');
  assert.equal(runtime.calls.length, 1); assert.equal(runtime.refreshCalls(), 0);
  noExpiryEvents(runtime);
  return { tokenPreserved: true, offlineMessage: true };
});

await test('SESSION-02', 'refresh返回500保留登录且不误报过期', async make => {
  const runtime = make(call => call.url === '/api/auth/refresh' ? response(500, { error: 'temporary failure' }) : response(401, { error: 'expired access' }));
  runtime.setToken('fixture-A');
  const result = await outcome(runtime.api.get('/stats/overview'));
  assert.equal(result.ok, false); assert.equal(result.error.status, 500);
  assert.equal(runtime.getToken(), 'fixture-A');
  assert.equal(runtime.calls.length, 2); assert.equal(runtime.refreshCalls(), 1);
  noExpiryEvents(runtime);
  return { tokenPreserved: true, returnedStatus: 500 };
});

await test('SESSION-03', '401后轮换令牌并重试成功', async make => {
  const runtime = make(call => {
    if (call.url === '/api/auth/refresh') return response(200, { accessToken: 'fixture-A-rotated' });
    if (call.headers.Authorization === 'Bearer fixture-A') return response(401, {});
    assert.equal(call.headers.Authorization, 'Bearer fixture-A-rotated');
    return response(200, { actor: 'A', value: 7 });
  });
  runtime.setToken('fixture-A');
  const result = await runtime.api.get('/stats/overview');
  assert.equal(result.actor, 'A'); assert.equal(result.value, 7);
  assert.equal(runtime.getToken(), 'fixture-A-rotated');
  assert.equal(runtime.calls.length, 3); assert.equal(runtime.refreshCalls(), 1);
  noExpiryEvents(runtime);
  return { retrySucceeded: true, rotatedTokenUsedByRetry: true };
});

await test('SESSION-04', '两并发401共享同一在途refresh', async make => {
  const refreshStarted = deferred(), refreshReply = deferred(), secondInitial = deferred();
  let initial = 0;
  const runtime = make(call => {
    if (call.url === '/api/auth/refresh') { refreshStarted.resolve(); return refreshReply.promise; }
    if (call.headers.Authorization === 'Bearer fixture-A') { if (++initial === 2) secondInitial.resolve(); return response(401, {}); }
    assert.equal(call.headers.Authorization, 'Bearer fixture-A-rotated');
    return response(200, { path: call.url });
  });
  runtime.setToken('fixture-A');
  const first = outcome(runtime.api.get('/one')), second = outcome(runtime.api.get('/two'));
  await Promise.all([refreshStarted.promise, secondInitial.promise]);
  refreshReply.resolve(response(200, { accessToken: 'fixture-A-rotated' }));
  const results = await Promise.all([first, second]);
  assert.ok(results.every(item => item.ok), 'Parallel requests should both succeed');
  assert.equal(runtime.refreshCalls(), 1); assert.equal(runtime.calls.length, 5);
  assert.equal(runtime.getToken(), 'fixture-A-rotated'); noExpiryEvents(runtime);
  return { bothSucceeded: true, originalRequests: initial };
});

await test('SESSION-05', '迟到401使用同会话已轮换令牌而不再次refresh', async make => {
  const lateReply = deferred(), lateStarted = deferred();
  const runtime = make(call => {
    if (call.url === '/api/auth/refresh') return response(200, { accessToken: 'fixture-A-rotated' });
    if (call.headers.Authorization === 'Bearer fixture-A' && call.url === '/api/late') { lateStarted.resolve(); return lateReply.promise; }
    if (call.headers.Authorization === 'Bearer fixture-A') return response(401, {});
    assert.equal(call.headers.Authorization, 'Bearer fixture-A-rotated');
    return response(200, { path: call.url });
  });
  runtime.setToken('fixture-A');
  const late = outcome(runtime.api.get('/late'));
  await lateStarted.promise;
  const first = await runtime.api.get('/first'); assert.equal(first.path, '/api/first');
  lateReply.resolve(response(401, {}));
  const result = await late; assert.equal(result.ok, true, result.error?.message);
  assert.equal(runtime.refreshCalls(), 1); assert.equal(runtime.calls.length, 5);
  noExpiryEvents(runtime);
  return { lateRequestSucceeded: true, secondRefreshAvoided: true };
});

await test('SESSION-06', '同会话token轮换后旧200响应仍可接受', async make => {
  const oldReply = deferred(), oldStarted = deferred();
  const runtime = make(call => {
    if (call.url === '/api/auth/refresh') return response(200, { accessToken: 'fixture-A-rotated' });
    if (call.url === '/api/old-ok') { oldStarted.resolve(); return oldReply.promise; }
    if (call.headers.Authorization === 'Bearer fixture-A') return response(401, {});
    return response(200, { refreshed: true });
  });
  runtime.setToken('fixture-A');
  const old = outcome(runtime.api.get('/old-ok')); await oldStarted.promise;
  assert.equal((await runtime.api.get('/rotate')).refreshed, true);
  oldReply.resolve(response(200, { actor: 'A', oldResponse: true }));
  const result = await old;
  assert.equal(result.ok, true, result.error?.message); assert.equal(result.value.oldResponse, true);
  assert.equal(runtime.getToken(), 'fixture-A-rotated'); assert.equal(runtime.refreshCalls(), 1);
  assert.equal(runtime.calls.length, 4); noExpiryEvents(runtime);
  return { sameIdentityOld200Accepted: true };
});

for (const status of [200, 401]) {
  await test('SESSION-' + (status === 200 ? '07' : '08'), `切换账号后旧A的${status}响应拒绝且保留B`, async make => {
    const oldReply = deferred(), oldStarted = deferred();
    const runtime = make(() => { oldStarted.resolve(); return oldReply.promise; });
    runtime.setToken('fixture-A');
    const old = outcome(runtime.api.get('/old-account'));
    await oldStarted.promise; runtime.setToken('fixture-B');
    oldReply.resolve(response(status, { actor: 'A' }));
    await rejectsCode(old, 'SESSION_CHANGED');
    assert.equal(runtime.getToken(), 'fixture-B');
    assert.equal(runtime.calls.length, 1); assert.equal(runtime.refreshCalls(), 0); noExpiryEvents(runtime);
    return { oldResponseRejected: true, newAccountPreserved: true, oldResponseStatus: status };
  });
}

await test('SESSION-09', '旧refresh的JSON解析跨登录延迟不会覆盖新账号', async make => {
  const jsonStarted = deferred(), jsonReply = deferred();
  const runtime = make(call => {
    if (call.url === '/api/auth/refresh') return response(200, null, () => { jsonStarted.resolve(); return jsonReply.promise; });
    return response(401, {});
  });
  runtime.setToken('fixture-A');
  const old = outcome(runtime.api.get('/old-account'));
  await jsonStarted.promise; runtime.setToken('fixture-B');
  jsonReply.resolve({ accessToken: 'fixture-A-rotated' });
  await rejectsCode(old, 'SESSION_CHANGED');
  assert.equal(runtime.getToken(), 'fixture-B');
  assert.equal(runtime.calls.length, 2); assert.equal(runtime.refreshCalls(), 1); noExpiryEvents(runtime);
  return { delayedRefreshRejected: true, newAccountPreserved: true };
});

await test('SESSION-10', '旧成功响应JSON解析跨登录延迟也拒绝', async make => {
  const jsonStarted = deferred(), jsonReply = deferred();
  const runtime = make(() => response(200, null, () => { jsonStarted.resolve(); return jsonReply.promise; }));
  runtime.setToken('fixture-A');
  const old = outcome(runtime.api.get('/slow-json'));
  await jsonStarted.promise; runtime.setToken('fixture-B'); jsonReply.resolve({ actor: 'A' });
  await rejectsCode(old, 'SESSION_CHANGED');
  assert.equal(runtime.getToken(), 'fixture-B'); assert.equal(runtime.calls.length, 1); noExpiryEvents(runtime);
  return { delayedSuccessRejected: true, newAccountPreserved: true };
});

await test('SESSION-11', '成功写操作各派发一次积分事件，GET与失败写操作不派发', async make => {
  const runtime = make(call => call.url === '/api/fail' ? response(400, { error: 'invalid request' }) : response(200, { ok: true, balance: 42 }));
  runtime.setToken('fixture-A');
  await runtime.api.get('/read');
  await runtime.api.post('/write', { value: 1 });
  await runtime.api.put('/write', { value: 2 });
  await runtime.api.delete('/write');
  assert.equal((await outcome(runtime.api.post('/fail', {}))).ok, false);
  const events = runtime.events.filter(event => event.type === 'bft:points-changed');
  assert.equal(events.length, 3); assert.ok(events.every(event => event.detail.balance === 42));
  assert.equal(runtime.calls.length, 5); assert.equal(runtime.refreshCalls(), 0); noExpiryEvents(runtime);
  return { successfulMutations: 3, pointsEvents: events.length, excludedGetAndFailedMutation: true };
});

await test('SESSION-12', 'refresh确认为401才清除登录并派发一次过期事件', async make => {
  const runtime = make(() => response(401, {}));
  runtime.setToken('fixture-A');
  await rejectsCode(outcome(runtime.api.get('/expired')), 'AUTH_EXPIRED');
  assert.equal(runtime.getToken(), null); assert.equal(runtime.calls.length, 2); assert.equal(runtime.refreshCalls(), 1);
  assert.equal(runtime.events.filter(event => event.type === 'bft:auth-expired').length, 1);
  return { confirmedExpiryCleared: true, expiryEvents: 1 };
});

report.completedAt = new Date().toISOString();
await persist();
console.log(JSON.stringify({ ...report.summary, output: OUT, realNetworkCalls: 0 }));
process.exitCode = report.summary.fail ? 1 : 0;
