/** Session regression tests with isolated Web and Capacitor HTTP fixtures. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'artifacts', 'api-session', 'api-session-tests.json');
const MOBILE_API = 'https://mobile-api.example.invalid';
const requireWeb = createRequire(path.join(ROOT, 'web', 'package.json'));
const ts = requireWeb('typescript');
const modules = new Map(await Promise.all(['api', 'apiTransport', 'platform'].map(async name => {
  const fileName = `web/src/${name}.ts`;
  const source = await fs.readFile(path.join(ROOT, fileName), 'utf8');
  const compiled = ts.transpileModule(source, {
    fileName, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, strict: true },
  });
  const diagnostics = (compiled.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(diagnostics.length, 0, `${fileName} transpilation failed`);
  // Vite normally supplies import.meta.env. In the VM, use the case's injected environment.
  const code = compiled.outputText.replaceAll('import.meta.env', 'viteEnv');
  return [`./${name}`, new vm.Script(`(function (exports, require) {\n${code}\n})`, { filename: fileName })];
})));

const report = {
  sources: ['web/src/api.ts', 'web/src/apiTransport.ts', 'web/src/platform.ts'],
  startedAt: new Date().toISOString(),
  runtime: process.version, method: 'TypeScript transpileModule + isolated Node VM with Web fetch and Capacitor HTTP/cookie fixtures',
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
function nativeResponse(status, data, setRefreshCookie) {
  return { status, data, headers: {}, setRefreshCookie };
}
function createRuntime(handler, online, platform, { storageUnavailable = false, hasRandomUUID = true } = {}) {
  const native = platform === 'native';
  const values = new Map();
  const calls = [];
  const events = [];
  const timers = new Set();
  let uuid = 0;
  let refreshCookie = null;
  class FakeEvent { constructor(type) { this.type = type; } }
  class FakeCustomEvent extends FakeEvent { constructor(type, options) { super(type); this.detail = options?.detail; } }
  const storage = {
    getItem: key => values.has(String(key)) ? values.get(String(key)) : null,
    setItem: (key, value) => values.set(String(key), String(value)),
    removeItem: key => values.delete(String(key)),
    clear: () => values.clear(),
  };
  const context = {
    get localStorage() {
      if (storageUnavailable) throw new DOMException('Fixture storage is unavailable', 'SecurityError');
      return storage;
    },
    navigator: { onLine: online }, URL, AbortController,
    viteEnv: { MODE: native ? 'mobile' : 'production', VITE_MOBILE_API_URL: MOBILE_API },
    crypto: hasRandomUUID ? { randomUUID: () => 'test-session-' + (++uuid) } : {},
    Event: FakeEvent, CustomEvent: FakeCustomEvent,
    location: { pathname: '/home', href: '/home' },
    setTimeout(fn, delay, ...args) { const timer = setTimeout(() => { timers.delete(timer); fn(...args); }, delay); timers.add(timer); return timer; },
    clearTimeout(timer) { clearTimeout(timer); timers.delete(timer); },
    fetch(url, options = {}) {
      assert.ok(!native, 'Native requests must use CapacitorHttp');
      const call = {
        transport: 'fetch', url: String(url), path: String(url), method: options.method || 'GET',
        headers: { ...(options.headers || {}) }, body: options.body, credentials: options.credentials,
      };
      calls.push(call);
      return Promise.resolve().then(() => handler(call, calls.length));
    },
  };
  // Browsers expose the same storage and crypto via window and globalThis.
  context.dispatchEvent = function(event) { events.push({ type: event.type, detail: event.detail }); return true; };
  context.window = context;
  const capacitor = {
    Capacitor: { isNativePlatform: () => native },
    CapacitorHttp: {
      async request(options) {
        assert.ok(native, 'Web requests must use fetch');
        const url = new URL(options.url);
        const call = {
          transport: 'CapacitorHttp', url: url.href, path: url.pathname,
          method: options.method, headers: { ...options.headers }, body: options.data,
          disableRedirects: options.disableRedirects, responseType: options.responseType,
          connectTimeout: options.connectTimeout, readTimeout: options.readTimeout,
          refreshCookie: url.pathname.startsWith('/api/auth/') ? refreshCookie : null,
        };
        calls.push(call);
        const { setRefreshCookie, ...reply } = await handler(call, calls.length);
        // Simulate the native jar updating from the response before the JS promise resolves.
        if (setRefreshCookie !== undefined) refreshCookie = setRefreshCookie;
        return { ...reply, url: url.href };
      },
    },
  };
  vm.createContext(context, { name: 'bft-api-session-test' });
  const exportsByModule = new Map([['@capacitor/core', capacitor]]);
  function load(specifier) {
    if (exportsByModule.has(specifier)) return exportsByModule.get(specifier);
    const script = modules.get(specifier);
    assert.ok(script, `Unexpected test dependency ${specifier}`);
    const exports = {};
    exportsByModule.set(specifier, exports);
    script.runInContext(context)(exports, load);
    return exports;
  }
  const { api, setToken, getToken } = load('./api');
  const refreshCalls = () => calls.filter(call => call.path === '/api/auth/refresh').length;
  return {
    api, setToken, getToken, calls, events, refreshCalls,
    abortController: () => new vm.Script('new AbortController()').runInContext(context),
    cleanEvidence() {
      return {
        requests: calls.map(({ transport, url, method, credentials }) => ({ transport, url, method, credentials })),
        requestCount: calls.length, refreshCount: refreshCalls(),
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
async function test(id, name, fn, platform = 'web') {
  const start = Date.now();
  let runtime;
  let deadline;
  try {
    const make = (handler, online = true, options) => { runtime = createRuntime(handler, online, platform, options); return runtime; };
    const detail = await Promise.race([
      fn(make),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('Session behavior did not settle within 5 seconds')), 5_000); }),
    ]);
    report.cases.push({ id, name, platform, status: 'PASS', ms: Date.now() - start, detail, evidence: runtime?.cleanEvidence() });
  } catch (error) {
    report.cases.push({ id, name, platform, status: 'FAIL', ms: Date.now() - start, error: String(error?.message || error), evidence: runtime?.cleanEvidence() });
  } finally { clearTimeout(deadline); runtime?.dispose(); }
  await persist();
  const item = report.cases.at(-1);
  console.log(`${item.status} ${item.id} ${item.name}${item.error ? ': ' + item.error : ''}`);
}
function testNative(id, name, fn) {
  return test(id, name, fn, 'native');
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

await testNative('NATIVE-01', 'Capacitor 通过配置的 HTTPS 地址发送 API 请求', async make => {
  const runtime = make(() => nativeResponse(201, { id: 12, balance: 8 }));
  runtime.setToken('fixture-A');
  assert.equal((await runtime.api.post('/practice/writing?from=mobile', { text: 'Practice.' })).id, 12);
  assert.equal(runtime.calls.length, 1);
  const call = runtime.calls[0];
  assert.equal(call.transport, 'CapacitorHttp');
  assert.equal(call.url, `${MOBILE_API}/api/practice/writing?from=mobile`);
  assert.equal(call.method, 'POST');
  assert.equal(call.headers.Authorization, 'Bearer fixture-A');
  assert.equal(call.headers['Content-Type'], 'application/json');
  assert.equal(call.body?.text, 'Practice.');
  assert.equal(call.disableRedirects, true);
  assert.equal(call.responseType, 'json');
  assert.ok(call.connectTimeout > 0 && call.readTimeout > 0);
  assert.equal(runtime.events.find(event => event.type === 'bft:points-changed')?.detail.balance, 8);
  return { configuredHttpsOrigin: true, authorizedPost: true, jsonReply: true };
});

await testNative('NATIVE-02', '续期请求遇到网络错误时保留登录', async make => {
  const runtime = make(call => {
    if (call.path === '/api/auth/refresh') throw new Error('fixture native connection failure');
    return nativeResponse(401, {});
  }, false);
  runtime.setToken('fixture-A');
  const error = await rejectsCode(outcome(runtime.api.get('/profile/summary')), 'NETWORK_ERROR');
  assert.match(error.message, /离线/);
  assert.equal(runtime.getToken(), 'fixture-A');
  assert.equal(runtime.calls.length, 2);
  assert.equal(runtime.refreshCalls(), 1);
  noExpiryEvents(runtime);
  return { tokenPreserved: true, offlineMessage: true };
});

await testNative('NATIVE-03', '续期返回服务错误时保留登录和错误状态', async make => {
  const runtime = make(call => call.path === '/api/auth/refresh'
    ? nativeResponse(503, { error: 'fixture server unavailable' })
    : nativeResponse(401, {}));
  runtime.setToken('fixture-A');
  const result = await outcome(runtime.api.get('/profile/summary'));
  assert.equal(result.ok, false);
  assert.equal(result.error.status, 503);
  assert.equal(runtime.getToken(), 'fixture-A');
  assert.equal(runtime.calls.length, 2);
  assert.equal(runtime.refreshCalls(), 1);
  noExpiryEvents(runtime);
  return { tokenPreserved: true, returnedStatus: 503 };
});

await testNative('NATIVE-04', '原生会话使用登录 Cookie 续期并以新令牌重试', async make => {
  const runtime = make(call => {
    if (call.path === '/api/auth/login') {
      assert.equal(call.headers.Authorization, undefined);
      assert.equal(call.refreshCookie, null);
      return nativeResponse(200, { accessToken: 'fixture-A' }, 'fixture-cookie-A');
    }
    if (call.path === '/api/auth/refresh') {
      assert.equal(call.refreshCookie, 'fixture-cookie-A');
      return nativeResponse(200, { accessToken: 'fixture-A-rotated' }, 'fixture-cookie-A-rotated');
    }
    if (call.headers.Authorization === 'Bearer fixture-A') return nativeResponse(401, {});
    assert.equal(call.headers.Authorization, 'Bearer fixture-A-rotated');
    return nativeResponse(200, { actor: 'A' });
  });
  const login = await runtime.api.auth.login({ email: 'a@example.invalid', password: 'fixture-password' });
  runtime.setToken(login.accessToken);
  assert.equal((await runtime.api.auth.me()).actor, 'A');
  assert.equal(runtime.getToken(), 'fixture-A-rotated');
  assert.deepEqual(runtime.calls.map(call => call.path), ['/api/auth/login', '/api/auth/me', '/api/auth/refresh', '/api/auth/me']);
  noExpiryEvents(runtime);
  return { retrySucceeded: true, refreshCookiePresent: true };
});

await testNative('NATIVE-05', '并发请求共享拒绝续期的响应，只派发一次过期事件', async make => {
  const refreshStarted = deferred();
  const refreshReply = deferred();
  const runtime = make(call => {
    if (call.path === '/api/auth/refresh') {
      refreshStarted.resolve();
      return refreshReply.promise;
    }
    return nativeResponse(401, {});
  });
  runtime.setToken('fixture-A');
  const first = outcome(runtime.api.get('/one'));
  const second = outcome(runtime.api.get('/two'));
  await refreshStarted.promise;
  refreshReply.resolve(nativeResponse(401, {}));
  const results = await Promise.all([first, second]);
  assert.ok(results.every(result => !result.ok));
  assert.deepEqual(results.map(result => result.error.code).sort(), ['AUTH_EXPIRED', 'SESSION_CHANGED']);
  assert.equal(runtime.getToken(), null);
  assert.equal(runtime.calls.length, 3);
  assert.equal(runtime.refreshCalls(), 1);
  const expiryEvents = runtime.events.filter(event => event.type === 'bft:auth-expired').length;
  assert.equal(expiryEvents, 1);
  return { confirmedExpiryCleared: true, expiryEvents };
});

await testNative('NATIVE-06', '旧账号续期和退出按序完成，再建立新账号会话', async make => {
  const refreshStarted = deferred();
  const refreshReply = deferred();
  const logoutStarted = deferred();
  const logoutReply = deferred();
  const runtime = make(call => {
    if (call.path === '/api/auth/login') {
      assert.equal(call.refreshCookie, null);
      const actor = call.body.email === 'a@example.invalid' ? 'A' : 'B';
      return nativeResponse(200, { accessToken: `fixture-${actor}` }, `fixture-cookie-${actor}`);
    }
    if (call.path === '/api/auth/logout') {
      logoutStarted.resolve();
      assert.equal(call.refreshCookie, 'fixture-cookie-A-rotated');
      return logoutReply.promise;
    }
    if (call.path === '/api/auth/refresh') {
      if (call.refreshCookie === 'fixture-cookie-A') {
        refreshStarted.resolve();
        return refreshReply.promise;
      }
      assert.equal(call.refreshCookie, 'fixture-cookie-B');
      return nativeResponse(200, { accessToken: 'fixture-B-rotated' }, 'fixture-cookie-B-rotated');
    }
    if (call.headers.Authorization === 'Bearer fixture-B-rotated') return nativeResponse(200, { actor: 'B' });
    return nativeResponse(401, {});
  });

  const accountA = await runtime.api.auth.login({ email: 'a@example.invalid', password: 'fixture-password' });
  runtime.setToken(accountA.accessToken);
  const oldRequest = outcome(runtime.api.auth.me());
  await refreshStarted.promise;
  // AuthProvider clears the local identity as it starts the remote logout.
  runtime.setToken(null);
  const logout = outcome(runtime.api.auth.logout());
  const nextLogin = outcome(runtime.api.auth.login({ email: 'b@example.invalid', password: 'fixture-password' }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(runtime.calls.map(call => call.path), ['/api/auth/login', '/api/auth/me', '/api/auth/refresh']);

  refreshReply.resolve(nativeResponse(200, { accessToken: 'fixture-A-rotated' }, 'fixture-cookie-A-rotated'));
  await logoutStarted.promise;
  await rejectsCode(oldRequest, 'SESSION_CHANGED');
  assert.equal(runtime.getToken(), null);
  assert.equal(runtime.calls.length, 4);
  assert.equal(runtime.calls[3].path, '/api/auth/logout');
  logoutReply.resolve(nativeResponse(200, { ok: true }, null));

  const [loggedOut, loggedIn] = await Promise.all([logout, nextLogin]);
  assert.equal(loggedOut.ok, true, loggedOut.error?.message);
  assert.equal(loggedIn.ok, true, loggedIn.error?.message);
  assert.equal(runtime.calls[4].path, '/api/auth/login');
  runtime.setToken(loggedIn.value.accessToken);
  assert.equal((await runtime.api.auth.me()).actor, 'B');
  assert.equal(runtime.getToken(), 'fixture-B-rotated');
  assert.equal(runtime.refreshCalls(), 2);
  noExpiryEvents(runtime);
  return { oldResponseRejected: true, cookieMutationOrder: ['refresh', 'logout', 'login'], nextAccountRefreshed: true };
});

await testNative('NATIVE-07', '登录返回401时保留错误状态且不触发续期', async make => {
  const runtime = make(() => nativeResponse(401, { error: 'fixture invalid credentials' }));
  const result = await outcome(runtime.api.auth.login({ email: 'a@example.invalid', password: 'fixture-password' }));
  assert.equal(result.ok, false);
  assert.equal(result.error.status, 401);
  assert.equal(result.error.message, 'fixture invalid credentials');
  assert.equal(runtime.calls.length, 1);
  assert.equal(runtime.refreshCalls(), 0);
  noExpiryEvents(runtime);
  return { returnedStatus: 401, refreshCalls: 0 };
});

await testNative('NATIVE-08', '本地存储和 randomUUID 不可用时仍能登录、鉴权和退出', async make => {
  const runtime = make(call => {
    if (call.path === '/api/auth/login') return nativeResponse(200, { accessToken: 'fixture-A' }, 'fixture-cookie-A');
    if (call.path === '/api/auth/logout') {
      assert.equal(call.refreshCookie, 'fixture-cookie-A');
      return nativeResponse(200, { ok: true }, null);
    }
    assert.equal(call.headers.Authorization, 'Bearer fixture-A');
    return nativeResponse(200, { user: { id: 1, email: 'a@example.invalid' } });
  }, true, { storageUnavailable: true, hasRandomUUID: false });

  assert.equal(runtime.getToken(), null);
  const login = await runtime.api.auth.login({ email: 'a@example.invalid', password: 'fixture-password' });
  runtime.setToken(login.accessToken);
  assert.equal(runtime.getToken(), 'fixture-A');
  assert.equal((await runtime.api.auth.me()).user.id, 1);
  runtime.setToken(null);
  assert.equal((await runtime.api.auth.logout()).ok, true);
  assert.equal(runtime.getToken(), null);
  assert.deepEqual(runtime.calls.map(call => call.path), ['/api/auth/login', '/api/auth/me', '/api/auth/logout']);
  return { memoryTokenUsed: true, memoryTokenCleared: true };
});

await testNative('NATIVE-09', '本地存储不可用时旧会话响应仍会被拦截', async make => {
  const oldStarted = deferred();
  const oldReply = deferred();
  const runtime = make(() => {
    oldStarted.resolve();
    return oldReply.promise;
  }, true, { storageUnavailable: true, hasRandomUUID: false });

  runtime.setToken('fixture-A');
  const oldRequest = outcome(runtime.api.auth.me());
  await oldStarted.promise;
  runtime.setToken(null);
  // The same bearer can appear after a second login, so token comparison alone is insufficient.
  runtime.setToken('fixture-A');
  oldReply.resolve(nativeResponse(200, { user: { id: 1, email: 'a@example.invalid' } }));
  await rejectsCode(oldRequest, 'SESSION_CHANGED');
  assert.equal(runtime.getToken(), 'fixture-A');
  assert.equal(runtime.calls.length, 1);
  noExpiryEvents(runtime);
  return { oldSessionRejected: true, repeatedBearerPreserved: true };
});

await testNative('NATIVE-10', '原生登录和续期使用较短的超时，AI 请求保留长超时', async make => {
  const runtime = make(call => {
    if (call.path === '/api/auth/me' && call.headers.Authorization === 'Bearer fixture-A') return nativeResponse(401, {});
    if (call.path === '/api/auth/refresh') return nativeResponse(200, { accessToken: 'fixture-A-rotated' });
    return nativeResponse(200, { accessToken: 'fixture-A' });
  });
  const login = await runtime.api.auth.login({ email: 'a@example.invalid', password: 'fixture-password' });
  runtime.setToken(login.accessToken);
  await runtime.api.auth.me();
  await runtime.api.auth.sendCode('a@example.invalid');
  await runtime.api.auth.register({ email: 'a@example.invalid', password: 'fixture-password', code: '123456' });
  await runtime.api.post('/practice/writing/grade', { text: 'Practice.' });
  runtime.setToken(null);
  await runtime.api.auth.logout();

  const ai = runtime.calls.find(call => call.path === '/api/practice/writing/grade');
  assert.equal(ai.connectTimeout, 10_000);
  assert.equal(ai.readTimeout, 90_000);
  const authCalls = runtime.calls.filter(call => call.path.startsWith('/api/auth/'));
  assert.deepEqual(authCalls.map(call => call.path), [
    '/api/auth/login', '/api/auth/me', '/api/auth/refresh', '/api/auth/me',
    '/api/auth/send-code', '/api/auth/register', '/api/auth/logout',
  ]);
  for (const call of authCalls) {
    assert.equal(call.connectTimeout, 6_000, `${call.path} connect timeout`);
    assert.equal(call.readTimeout, call.path === '/api/auth/send-code' ? 20_000 : 10_000, `${call.path} read timeout`);
  }
  return {
    authConnectTimeout: authCalls[0].connectTimeout,
    authReadTimeout: authCalls[0].readTimeout,
    sendCodeReadTimeout: authCalls.find(call => call.path === '/api/auth/send-code').readTimeout,
    aiReadTimeout: ai.readTimeout,
  };
});

await testNative('NATIVE-11', '登录请求遇到网络错误后可重试', async make => {
  const runtime = make((call, number) => {
    if (number === 1) throw new Error('fixture native connection failure');
    if (call.path === '/api/auth/login') return nativeResponse(200, { accessToken: 'fixture-A' });
    assert.equal(call.headers.Authorization, 'Bearer fixture-A');
    return nativeResponse(200, { user: { id: 1, email: 'a@example.invalid' } });
  });
  const payload = { email: 'a@example.invalid', password: 'fixture-password' };
  const error = await rejectsCode(outcome(runtime.api.auth.login(payload)), 'NETWORK_ERROR');
  assert.match(error.message, /重试/);
  assert.equal(runtime.getToken(), null);
  const login = await runtime.api.auth.login(payload);
  runtime.setToken(login.accessToken);
  assert.equal((await runtime.api.auth.me()).user.id, 1);
  assert.equal(runtime.refreshCalls(), 0);
  noExpiryEvents(runtime);
  return { retrySucceeded: true };
});

await testNative('NATIVE-12', '取消会话验证后迟到的401不触发续期', async make => {
  const meStarted = deferred();
  const meReply = deferred();
  const runtime = make(call => {
    assert.equal(call.path, '/api/auth/me');
    assert.equal(call.headers.Authorization, 'Bearer fixture-A');
    meStarted.resolve();
    return meReply.promise;
  });
  runtime.setToken('fixture-A');
  const controller = runtime.abortController();
  const continuing = outcome(runtime.api.auth.me(controller.signal));
  await meStarted.promise;
  controller.abort();
  meReply.resolve(nativeResponse(401, {}));

  await rejectsCode(continuing, 'SESSION_CANCELLED');
  assert.deepEqual(runtime.calls.map(call => call.path), ['/api/auth/me']);
  assert.equal(runtime.refreshCalls(), 0);
  assert.equal(runtime.getToken(), 'fixture-A');
  noExpiryEvents(runtime);
  return { lateUnauthorizedIgnored: true, tokenPreserved: true };
});

await testNative('NATIVE-13', '会话验证超时后正在进行的续期被拒绝时保留原凭据', async make => {
  const refreshStarted = deferred();
  const refreshReply = deferred();
  const runtime = make(call => {
    if (call.path === '/api/auth/refresh') {
      refreshStarted.resolve();
      return refreshReply.promise;
    }
    assert.equal(call.path, '/api/auth/me');
    return nativeResponse(401, {});
  });
  runtime.setToken('fixture-A');
  const controller = runtime.abortController();
  const continuing = outcome(runtime.api.auth.me(controller.signal));
  await refreshStarted.promise;
  // The Continue timeout cancels validation while the native HTTP response is still pending.
  controller.abort();
  refreshReply.resolve(nativeResponse(401, {}));

  await rejectsCode(continuing, 'SESSION_CANCELLED');
  assert.deepEqual(runtime.calls.map(call => call.path), ['/api/auth/me', '/api/auth/refresh']);
  assert.equal(runtime.refreshCalls(), 1);
  assert.equal(runtime.getToken(), 'fixture-A');
  noExpiryEvents(runtime);
  return { lateRefreshDenialIgnored: true, tokenPreserved: true };
});

report.completedAt = new Date().toISOString();
await persist();
console.log(JSON.stringify({ ...report.summary, output: OUT, realNetworkCalls: 0 }));
process.exitCode = report.summary.fail ? 1 : 0;
