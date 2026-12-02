// Offline report post-processor; reads only source and the redacted API result artifact.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '../..');
const results = JSON.parse(fs.readFileSync(path.join(dir, 'api-results.json'), 'utf8'));
const routes = [];
for(const file of ['auth','core','admin','pay']) {
  const source = fs.readFileSync(path.join(root, 'server/src/routes', file+'.routes.js'),'utf8');
  for(const m of source.matchAll(/router\.(get|post|put|delete|patch)\('([^']+)'/g)) {
    routes.push({ method:m[1].toUpperCase(), route:'/api'+(file==='auth'?'/auth':file==='admin'?'/admin':'')+m[2], source:'server/src/routes/'+file+'.routes.js', line:source.slice(0,m.index).split('\n').length });
  }
}
routes.push({method:'GET',route:'/api/health',source:'server/src/app.js',line:47},{method:'GET',route:'/api/site',source:'server/src/app.js',line:52});
// Match concrete paths to the most specific known endpoint. The resulting counts are
// request coverage, not proof that Express dispatches to the intended handler.
function specificity(r){return r.route.split('/').filter(x=>x&&!x.startsWith(':')).length;}
const ordered=routes.slice().sort((a,b)=>specificity(b)-specificity(a));
for(const r of routes){r.requestCount=0;r.successCount=0;r.negativeCount=0;r.statuses={};r.cases=[];}
for(const q of results.requests){const route=ordered.find(r=>r.method===q.method&&new RegExp('^'+r.route.replace(/:[^/]+/g,'[^/]+')+'$').test(q.pathname.split('?')[0]));if(!route)continue;route.requestCount++;route.successCount+=q.status>=200&&q.status<400?1:0;route.negativeCount+=q.status>=400?1:0;route.statuses[q.status]=(route.statuses[q.status]||0)+1;if(q.caseId&&!route.cases.includes(q.caseId))route.cases.push(q.caseId);}
const audit={runId:results.runId,totalRoutes:routes.length,requestedRoutes:routes.filter(r=>r.requestCount>0).length,positiveResponseRoutes:routes.filter(r=>r.successCount>0).length,httpRequests:results.requests.length,uniqueConcretePaths:new Set(results.requests.map(q=>q.method+' '+q.pathname.split('?')[0])).size,resultsSummary:results.summary,routes};
fs.writeFileSync(path.join(dir,'api-route-coverage.json'),JSON.stringify(audit,null,2));
fs.writeFileSync(path.join(dir,'api-route-coverage.md'),['# API 路由请求覆盖', '',`运行 ${audit.runId}。源码声明路由 ${audit.totalRoutes}；发起请求 ${audit.requestedRoutes}；收到2xx/3xx的路由 ${audit.positiveResponseRoutes}。HTTP 请求 ${audit.httpRequests}。`, '', '此处“覆盖”只表示向该路由模式发起过HTTP请求，不代表功能通过。实际业务结果以本轮逐例断言为准；真实支付通知在无配置本地环境只验证拒绝路径。', '', '|方法|路由|请求数|2xx/3xx|4xx/5xx|状态分布|', '|---|---|---|---|---|---|',...routes.map(r=>`|${r.method}|${r.route}|${r.requestCount}|${r.successCount}|${r.negativeCount}|${Object.entries(r.statuses).map(([s,n])=>s+':'+n).join(', ')}|`)].join('\n'));
const leaks=[];
function walk(v,p='root'){if(Array.isArray(v)){v.forEach((x,i)=>walk(x,p+'['+i+']'));return;}if(v&&typeof v==='object'){for(const[k,x]of Object.entries(v)){if(/token|password|cookie|devCode|^code$/i.test(k)&&x!=='[redacted]'&&x!==undefined)leaks.push(p+'.'+k);walk(x,p+'.'+k);}}else if(typeof v==='string'&&/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(v))leaks.push(p+' JWT-like');}
walk(results);assert.deepEqual(leaks,[], 'Unexpected credential output');
fs.writeFileSync(path.join(dir,'api-redaction-check.json'),JSON.stringify({runId:results.runId,checkedAt:new Date().toISOString(),status:'passed',checks:['secret-like keys contain redacted placeholder','no JWT-shaped token value','report omits cookie headers and database credentials']},null,2));
console.log(JSON.stringify({summary:results.summary,routes:audit.requestedRoutes+'/'+audit.totalRoutes,httpRequests:audit.httpRequests,redaction:'passed'}));
