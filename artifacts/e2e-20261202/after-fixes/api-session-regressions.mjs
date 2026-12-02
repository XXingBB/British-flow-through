// Executes the CURRENT api.ts in a VM with deterministic fetch/storage mocks.
// No browser, application mutation, database or network connection is involved.
import fs from 'node:fs/promises';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const ROOT='D:/Git_Ku/British-flow-through';
const OUT=`${ROOT}/artifacts/e2e-20261202/after-fixes`;
const require=createRequire(`${ROOT}/web/package.json`);
const ts=require('typescript');
const source=await fs.readFile(`${ROOT}/web/src/api.ts`,'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
const response=(status,body)=>({status,ok:status>=200&&status<300,json:async()=>body});
const tick=()=>new Promise(r=>setImmediate(r));
function setup(fetch){
 const data=new Map(),events=[];
 const module={exports:{}};
 const context={module,exports:module.exports,fetch,crypto:{randomUUID:()=>crypto.randomUUID()},localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)},navigator:{onLine:true},window:{dispatchEvent:e=>events.push({type:e.type,detail:e.detail})},Event:class{constructor(type){this.type=type}},CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts?.detail}},setTimeout,clearTimeout,console};
 vm.runInNewContext(code,context,{filename:'web/src/api.ts (transpiled mock runtime)'});
 return {...module.exports,data,events};
}
async function test(id,name,fn){const started=Date.now();let result;try{result={id,name,status:'PASS',detail:await fn()}}catch(e){result={id,name,status:'FAIL',error:String(e.stack||e)}}result.ms=Date.now()-started;await fs.appendFile(`${OUT}/supplemental-results.jsonl`,JSON.stringify(result)+'\n','utf8');console.log(JSON.stringify(result));}

await test('FIX-API01','同会话并发401只刷新一次并重试',async()=>{
 const refresh=deferred();let calls=0;const requests=[];
 const env=setup(async(url,opts)=>{requests.push({url,auth:opts.headers?.Authorization});if(url==='/api/auth/refresh'){calls++;return refresh.promise;}return response(opts.headers?.Authorization==='Bearer T1'?200:401,{ok:true});});
 env.setToken('T0');const first=env.api.get('/a'),second=env.api.get('/b');await tick();assert.equal(calls,1);refresh.resolve(response(200,{accessToken:'T1'}));await Promise.all([first,second]);assert.equal(env.getToken(),'T1');assert.equal(calls,1);return {refreshes:calls,requests:requests.length};
});
await test('FIX-API02','迟到旧401沿用已轮换token，无误登出',async()=>{
 const slow=deferred();let calls=0;
 const env=setup(async(url,opts)=>{if(url==='/api/auth/refresh'){calls++;return response(200,{accessToken:'T1'});}if(opts.headers?.Authorization==='Bearer T1')return response(200,{ok:true});if(url==='/api/slow')return slow.promise;return response(401,{});});
 env.setToken('T0');const pending=env.api.get('/slow');await env.api.get('/fast');slow.resolve(response(401,{}));await pending;assert.equal(calls,1);assert.equal(env.events.filter(e=>e.type==='bft:auth-expired').length,0);return {refreshes:calls};
});
await test('FIX-API03','同会话轮换期间迟到200仍可正常完成',async()=>{
 const body=deferred();
 const env=setup(async(url,opts)=>{if(url==='/api/slow')return {status:200,ok:true,json:()=>body.promise};if(url==='/api/auth/refresh')return response(200,{accessToken:'T1'});return response(opts.headers?.Authorization==='Bearer T1'?200:401,{ok:true});});
 env.setToken('T0');const pending=env.api.get('/slow');await tick();await env.api.get('/fast');body.resolve({value:42});assert.equal((await pending).value,42);return {token:env.getToken()};
});
await test('FIX-API04','切换登录身份后旧请求被拒绝且不覆盖新token',async()=>{
 const old=deferred();const env=setup(()=>old.promise);env.setToken('A');const pending=env.api.get('/old').catch(e=>e);env.setToken('B');old.resolve(response(200,{user:{id:1}}));const error=await pending;assert.equal(error.code,'SESSION_CHANGED');assert.equal(env.getToken(),'B');return {code:error.code};
});
await test('FIX-API05','切换身份后旧refresh不能覆盖新token',async()=>{
 const refresh=deferred();const env=setup(async(url)=>url==='/api/auth/refresh'?refresh.promise:response(401,{}));env.setToken('A');const pending=env.api.get('/old').catch(e=>e);await tick();env.setToken('B');refresh.resolve(response(200,{accessToken:'A-new'}));const error=await pending;assert.equal(error.code,'SESSION_CHANGED');assert.equal(env.getToken(),'B');return {code:error.code};
});
await test('FIX-API06','refresh500保留凭据且不触发登出',async()=>{
 const env=setup(async(url)=>response(url==='/api/auth/refresh'?500:401,{}));env.setToken('A');const error=await env.api.get('/me').catch(e=>e);assert.equal(error.status,500);assert.equal(env.getToken(),'A');assert.equal(env.events.length,0);return {status:error.status};
});
await test('FIX-API07','transport错误保留凭据并报告network错误',async()=>{
 const env=setup(async()=>{throw new Error('mock offline')});env.setToken('A');const error=await env.api.get('/me').catch(e=>e);assert.equal(error.code,'NETWORK_ERROR');assert.equal(env.getToken(),'A');assert.equal(env.events.length,0);return {code:error.code};
});
await test('FIX-API08','确认refresh401清理凭据并通知过期',async()=>{
 const env=setup(async()=>response(401,{}));env.setToken('A');const error=await env.api.get('/me').catch(e=>e);assert.equal(error.code,'AUTH_EXPIRED');assert.equal(env.getToken(),null);assert.equal(env.events.filter(e=>e.type==='bft:auth-expired').length,1);return {code:error.code};
});
