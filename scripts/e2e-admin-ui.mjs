/**
 * Run inside Ego Lite, not directly with node:
 * ego-browser nodejs -e "await import('file:///D:/Git_Ku/British-flow-through/scripts/e2e-admin-ui.mjs')"
 *
 * Local, isolated E2E server only. Created fixtures have a unique run prefix.
 * Login/logout/posting also update the shared local administrator's session,
 * login metadata, points and derived statistics; never use a non-disposable DB.
 * Based on the real split-round execution in artifacts/e2e-20261202/admin-*.mjs.
 * This consolidated runner was syntax-checked, not executed as a whole at authoring.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'http://127.0.0.1:4410';
const ADMIN_EMAIL = 'admin@bft.com';
const ADMIN_PASSWORD = 'admin123456'; // Public local demo credential from README.
const runId = new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '-' + randomBytes(3).toString('hex');
const prefix = 'UIADMIN-' + runId;
const OUT = path.join(PROJECT, 'artifacts', 'e2e-admin-ui', runId);
const shared = globalThis.bftE2eContext;
const RESULTS = path.join(OUT, 'results.jsonl');
const userEmail = prefix.toLowerCase() + '@example.test';
const originalNickname = prefix + ' 用户';
const editedNickname = prefix + ' 昵称更新';
const csvName = prefix + ' CSV';
const jsonName = prefix + ' JSON';
const siteTitle = prefix + ' 公告';
const editedSiteTitle = prefix + ' 公告已编辑';
const postContent = prefix + ' 本人测试帖：仅用于隐藏、恢复与删除验证。';
const wordPrefix = 'e2e' + runId.replace(/[^a-z0-9]/gi, '').toLowerCase();
const csvFile = path.join(OUT, prefix + '.csv');
const jsonFile = path.join(OUT, prefix + '.json');
const cases = [];
const state = { userId: null, csvId: null, jsonId: null, siteId: null, postId: null, adminNickname: '' };
let task;
let page;
let controllerStopped = false;
let runnerAborted = false;
let controlStopRecorded = false;

function assert(value, message) { if (!value) throw new Error(message); }
function redact(value) {
  return JSON.parse(JSON.stringify(value, (key, val) => {
    if (/^(accessToken|refreshToken|token|cookie|set-cookie|password|devCode)$/i.test(key)) return '[REDACTED]';
    if (typeof val === 'string') return val.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_JWT]');
    return val;
  }));
}
function xpathText(value) {
  if (!value.includes("'")) return "'" + value + "'";
  if (!value.includes('"')) return '"' + value + '"';
  return 'concat(' + value.split("'").map(part => "'" + part + "'").join(',"\'",') + ')';
}
const MODAL = '//div[contains(concat(" ", normalize-space(@class), " "), " fixed ") and contains(concat(" ", normalize-space(@class), " "), " inset-0 ")]';
const modalField = (label, tag = 'input') => `xpath=${MODAL}//label[normalize-space(.)=${xpathText(label)}]/following-sibling::${tag}[1]`;
const roleButton = name => `loc=role:button[name="${name}"]`;
const rowPath = marker => `//main//tbody/tr[td[contains(normalize-space(.),${xpathText(marker)})]]`;
const rowButton = (marker, name) => `xpath=${rowPath(marker)}//button[normalize-space(.)=${xpathText(name)}]`;
const siteButton = (title, name) => `xpath=//main//div[contains(@class,"rounded-xl")][.//div[normalize-space(.)=${xpathText(title)}]]//button[normalize-space(.)=${xpathText(name)}]`;
const postCardPath = `//main//div[contains(concat(" ",normalize-space(@class)," ")," rounded-xl ") and contains(concat(" ",normalize-space(@class)," ")," border ")][div[normalize-space(.)=${xpathText(postContent)}]]`;
const postButton = name => `xpath=${postCardPath}//button[normalize-space(.)=${xpathText(name)}]`;
const text = () => page.evaluate(() => document.body.innerText);

async function emit(item) {
  const safe = redact({ runId, at: new Date().toISOString(), ...item });
  cases.push(safe);
  await fs.appendFile(RESULTS, JSON.stringify(safe) + '\n', 'utf8');
  console.log(JSON.stringify(safe));
  return safe;
}
function isControlStop(error) {
  const value = `${error?.code || ''} ${error?.message || error || ''}`.replace(/[_-]+/g, ' ');
  return /user (?:has )?(?:taken|taking) control|user (?:takeover|control)|manual takeover|not in control|control (?:was |has been )?(?:revoked|lost|transferred|denied|not owned|not assigned)|ownership[^\n]*(?:user|lost|mismatch|denied)|(?:task\s*space|space)[^\n]*(?:inactive|unassigned|not assigned|not owned|owned by (?:the )?user)|agentDelegatedToUser|用户(?:已)?(?:接管|取得控制)|控制权[^\n]*(?:用户|丢失|撤销)|空间[^\n]*(?:未分配|不活动|非活动)/i.test(value);
}
async function noteControlStop(error) {
  if (!controllerStopped && !isControlStop(error)) return false;
  controllerStopped = true;
  runnerAborted = true;
  if (!controlStopRecorded) {
    controlStopRecorded = true;
    await emit({ id: 'CONTROL_STOP', name: '浏览器控制已停止', status: 'CONTROL_STOP', error: String(error?.message || error),
      recovery: 'Return browser control to the agent before resuming. No further page/task actions or finish are performed.' });
  }
  return true;
}
async function snapshot(name) {
  const value = await page.snapshot({ scope: 'full_page' });
  await fs.writeFile(path.join(OUT, name + '.txt'), value, 'utf8');
  return value;
}
async function evidence(name) {
  const files = [];
  try { await snapshot(name); files.push(name + '.txt'); }
  catch (error) { if (await noteControlStop(error)) throw error; /* Preserve original case error. */ }
  try {
    await page.screenshot({ path: path.join(OUT, 'screenshots', name + '.png').replaceAll('\\', '/') });
    files.push('screenshots/' + name + '.png');
  } catch (error) { if (await noteControlStop(error)) throw error; /* Preserve the original product failure. */ }
  return files;
}
async function check(id, name, fn, dependency = true) {
  if (!dependency) return emit({ id, name, status: 'SKIP', reason: 'Prerequisite fixture or navigation did not complete.' });
  const start = Date.now();
  try { return await emit({ id, name, status: 'PASS', detail: await fn(), ms: Date.now() - start }); }
  catch (error) {
    if (await noteControlStop(error)) throw error;
    const files = page ? await evidence(id.toLowerCase()) : [];
    return emit({ id, name, status: 'FAIL', error: String(error?.message || error), evidence: files, ms: Date.now() - start });
  }
}
async function readApi(apiPath, authenticated = true, accepted = [200]) {
  assert(apiPath.startsWith('/api/'), 'Unexpected read API path');
  const response = await page.evaluate(async ({ apiPath, authenticated }) => {
    const headers = {};
    if (authenticated) {
      const token = localStorage.getItem('bft_token');
      if (token) headers.Authorization = 'Bearer ' + token;
    }
    const result = await fetch(apiPath, { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    let data = null;
    try { data = await result.json(); } catch { /* Status check below reports invalid response. */ }
    return { status: result.status, data };
  }, { apiPath, authenticated });
  assert(accepted.includes(response.status), `${apiPath} returned HTTP ${response.status}`);
  return response;
}
async function tab(name, ready) {
  await page.click(roleButton(name));
  await page.waitForFunction(key => document.body.innerText.includes(key), ready, { timeout: 15_000 });
  await snapshot('tab-' + name);
}
async function hasModal() {
  return page.evaluate(() => !!document.querySelector('[role="dialog"]'));
}
async function closeModal() {
  if (await hasModal()) {
    await page.click('[role="dialog"] button[aria-label^="关闭"]');
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  }
}
async function userSearch(query = userEmail) {
  await page.fill('input[placeholder="搜索邮箱/昵称"]', query);
  await page.click(roleButton('搜索'));
  await page.waitForFunction(q => {
    const rows = [...document.querySelectorAll('main tbody tr')];
    return rows.length === 1 && rows[0].innerText.includes(q);
  }, query);
}
async function datasetExists(id) {
  const { data } = await readApi('/api/admin/datasets');
  return data.items.some(item => item.id === id);
}
async function siteExists(id) {
  const { data } = await readApi('/api/admin/site');
  return data.items.some(item => item.id === id);
}
async function postSearch(query) {
  await page.fill('input[placeholder="搜索内容/作者"]', query);
  await page.press('input[placeholder="搜索内容/作者"]', 'Enter');
  await page.waitForFunction(q => {
    const input = document.querySelector('input[placeholder="搜索内容/作者"]');
    const posts = [...document.querySelectorAll('main .rounded-xl.border')];
    return input?.value === q && posts.length > 0 && posts.every(post => post.innerText.includes(q));
  }, query);
}
async function verifyOwnPost(expectedHidden) {
  assert(state.postId !== null, 'No verified own test post ID.');
  const { data } = await readApi('/api/admin/posts?q=' + encodeURIComponent(prefix));
  const items = data?.items;
  assert(Array.isArray(items) && items.length === 1, 'Refusing moderation: prefix must match exactly one persisted post.');
  const own = items[0];
  assert(Number(own.id) === Number(state.postId) && own.content === postContent && own.email === ADMIN_EMAIL,
    'Refusing moderation: persisted post ID/content/author do not match the fixture.');
  if (expectedHidden !== undefined) assert(own.hidden === expectedHidden, 'Moderation prerequisite state did not persist.');
  return own;
}
async function prepareOwnPostAction(name, expectedHidden) {
  await postSearch(prefix);
  await snapshot(name);
  const count = await page.evaluate(content => [...document.querySelectorAll('main .rounded-xl.border')]
    .filter(card => [...card.children].some(node => node.tagName === 'DIV' && node.textContent.trim() === content)).length, postContent);
  assert(count === 1, 'Refusing moderation: complete post content must identify exactly one rendered card.');
  // Last read before a moderation action verifies its immutable fixture ID and author.
  return verifyOwnPost(expectedHidden);
}
async function confirmDelete(selector, beforeClick) {
  // Avoid mistaking a preceding failure's transient toast for this delete result.
  await page.waitForFunction(() => !/\.delete is not a function|服务器内部错误/.test(document.body.innerText), undefined, { timeout: 5_000 });
  if (beforeClick) await beforeClick();
  const receipt = await page.click(selector);
  assert(receipt.dialog, 'Expected a real browser delete confirmation dialog.');
  await page.acceptDialog();
}
async function assertUiDeleteSucceeded(readExists, label) {
  // UI errors are synchronous in the current bundle. Read-back also catches a silent no-op.
  let uiError = '';
  try {
    await page.waitForFunction(() => /\.delete is not a function|服务器内部错误/.test(document.body.innerText), undefined, { timeout: 800 });
    uiError = (await text()).match(/\S*\.delete is not a function|服务器内部错误/)?.[0] || '';
  } catch (error) { if (await noteControlStop(error)) throw error; /* Still require eventual persisted deletion. */ }
  assert(!uiError, label + ' failed: ' + uiError);
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    if (!(await readExists())) return { persistedDeletion: true };
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(label + ' remained in read-back after confirming the real UI dialog.');
}

await fs.mkdir(path.join(OUT, 'screenshots'), { recursive: true });
await fs.mkdir(path.join(OUT, 'downloads'), { recursive: true });
await fs.writeFile(csvFile,
  'word,meaning,phonetic,pos,exam,difficulty,tags\n' +
  `${wordPrefix}csvclarity,"测试清晰，含逗号",,n.,cet6,中等,"测试,CSV"\n` +
  `${wordPrefix}csvpersist,测试持久保存,,v.,cet6,中等,测试\n`, 'utf8');
await fs.writeFile(jsonFile, JSON.stringify([
  { word: wordPrefix + 'jsonfocus', meaning: '测试专注', pos: 'n.', exam: 'kaoyan', tags: ['测试', 'JSON'] },
  { word: wordPrefix + 'jsonverify', meaning: '测试验证', pos: 'v.', exam: 'kaoyan', tags: ['测试'] },
], null, 2), 'utf8');

try {
  assert(new URL(BASE).origin === 'http://127.0.0.1:4410', 'Runner only permits the isolated loopback test origin.');
  const environmentResponse = await fetch(BASE + '/api/e2e/environment', { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  assert(environmentResponse.ok, 'Dedicated E2E launcher environment marker is missing.');
  const environment = await environmentResponse.json();
  assert(environment.kind === 'bft-isolated-e2e' && environment.database === 'bft_e2e_20261202',
    'Refusing to run: expected the isolated E2E launcher and bft_e2e_20261202 database.');
  const healthResponse = await fetch(BASE + '/api/health', { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  assert(healthResponse.ok, 'Isolated local server is not healthy.');
  const health = await healthResponse.json();
  assert(health.ok === true && health.aiEnabled === false && health.smtp === false,
    'Refusing to run: use the dedicated local E2E server with external AI and SMTP disabled.');
  // The marker is provided only by the dedicated test launcher, never by product routes.
  task = shared ? await taskSpace(shared.spaceId) : await taskSpace('BFT isolated admin E2E ' + runId);
  page = task.page(shared?.page || 'p1');
  await emit({ id: 'RUNNER-START', name: '独立后台UI测试运行', status: 'INFO', detail: { origin: BASE, taskSpaceId: task.spaceId, page: page.label, output: OUT, prefix } });

  const login = await check('UI-ADMIN01', '管理员真实登录并访问后台', async () => {
    await page.goto(BASE + '/admin');
    await page.waitForFunction(() => document.querySelector('input[type=email]') || document.body.innerText.includes('后台管理平台') || document.querySelector('button[title="退出登录"]'));
    // Real logout/login avoids assuming an existing browser actor; run with no other localhost work.
    if (!(await page.evaluate(() => !!document.querySelector('input[type=email]')))) {
      const onAdmin = (await page.url()).endsWith('/admin');
      await page.click(onAdmin ? roleButton('退出') : roleButton('退出登录'));
      await page.waitForSelector('input[type=email]');
    }
    await page.fill('input[type=email]', ADMIN_EMAIL);
    await page.fill('input[type=password]', ADMIN_PASSWORD);
    await page.click('form button');
    await page.waitForURL('**/admin', { timeout: 15_000 });
    await page.waitForSelector(roleButton('运营总览'));
    const { data } = await readApi('/api/auth/me');
    assert(data.user?.email === ADMIN_EMAIL && data.user?.role === 'admin', 'Unexpected logged-in actor.');
    state.adminNickname = data.user.nickname || ADMIN_EMAIL.split('@')[0];
    await snapshot('admin-overview');
    return { role: data.user.role, url: await page.url() };
  });
  assert(login.status === 'PASS', 'Cannot continue without a verified administrator login.');

  await check('UI-ADMIN02', '运营总览完整展示有效统计', async () => {
    const value = await text();
    for (const key of ['注册用户', '今日活跃', '支付营收', '近 14 天 AI 调用趋势', '词库总量', '用户画像', '社区概览']) assert(value.includes(key), 'Missing section: ' + key);
    assert(!/NaN|服务器内部错误/.test(value), 'Invalid statistics or server error.');
    const { data } = await readApi('/api/admin/overview');
    for (const [key, val] of Object.entries(data.kpi)) assert(Number.isFinite(Number(val)), 'Invalid KPI: ' + key);
    assert(data.trend.length === 14, 'Expected 14 trend days.');
    return { sections: 7, trendDays: data.trend.length };
  });
  for (const [id, name, ready] of [
    ['UI-ADMIN03', '数据集管理', '上传数据集'], ['UI-ADMIN04', '官网内容', '官网内容管理'],
    ['UI-ADMIN05', '用户管理', '新增用户'], ['UI-ADMIN06', '社区管理', '社区管理'], ['UI-ADMIN07', '订单管理', '订单号'],
  ]) await check(id, '真实切换' + name + 'Tab', () => tab(name, ready));

  await check('UI-ADMIN08', '订单列表与刷新', async () => {
    await tab('订单管理', '订单号');
    await page.click(roleButton('刷新'));
    const { data } = await readApi('/api/admin/orders?limit=100');
    assert(Array.isArray(data.items) && Number.isFinite(data.revenue), 'Invalid order response.');
    assert((await text()).includes('营收'), 'Order summary is absent.');
    const searchInputs = await page.evaluate(() => document.querySelectorAll('main input').length);
    return { orders: data.items.length, search: searchInputs ? 'inspect new product search separately' : 'not provided by product; not covered' };
  });

  await tab('用户管理', '新增用户');
  await page.click(roleButton('+ 新增用户'));
  await check('UI-ADMIN39', '管理弹窗具备dialog语义且打开后焦点进入', async () => {
    const focus = await page.evaluate(() => ({
      dialog: !!document.querySelector('[role="dialog"]'),
      inModal: !!document.activeElement?.closest('.fixed.inset-0'),
      activeTag: document.activeElement?.tagName,
    }));
    assert(focus.dialog && focus.inModal, 'Modal dialog/focus is missing: ' + JSON.stringify(focus));
    return focus;
  });
  await check('UI-ADMIN40', '管理弹窗Tab焦点限制在弹窗中', async () => {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => ({ inModal: !!document.activeElement?.closest('.fixed.inset-0'), text: document.activeElement?.textContent?.slice(0, 80) }));
    assert(focus.inModal, 'Tab focused background content: ' + JSON.stringify(focus));
    return focus;
  });
  await check('UI-ADMIN09', 'Escape关闭管理弹窗', async () => {
    await page.keyboard.press('Escape');
    assert(!(await hasModal()), 'Escape left the modal open.');
  });
  if (!(await hasModal())) await page.click(roleButton('+ 新增用户'));

  await check('UI-ADMIN10', '新建本次唯一用户并持久保存目标分580', async () => {
    await page.fill('input[placeholder="user@example.com"]', userEmail);
    await page.fill('input[placeholder="至少 6 位"]', 'LocalAdminUi123456');
    await page.fill(modalField('昵称'), originalNickname);
    await page.selectOption(modalField('目标考试', 'select'), 'cet6');
    await page.fill(modalField('目标分'), '580');
    await page.click(roleButton('保存'));
    await page.waitForFunction(email => [...document.querySelectorAll('main tbody tr')].some(row => row.innerText.includes(email)), userEmail);
    const { data } = await readApi('/api/admin/users?q=' + encodeURIComponent(userEmail));
    const user = data.items.find(item => item.email === userEmail);
    assert(user, 'Created user did not persist.'); state.userId = user.id;
    const detail = await readApi('/api/admin/users/' + state.userId);
    assert(detail.data.user.targetScore === '580', 'Creation did not save target score 580.');
    return { id: state.userId, email: userEmail, targetScore: detail.data.user.targetScore };
  });
  await closeModal();
  await check('UI-ADMIN11', '按本次唯一邮箱搜索用户', () => userSearch(), !!state.userId);
  await check('UI-ADMIN12', '用户详情展示身份与学习统计', async () => {
    await page.click(rowButton(userEmail, '详情'));
    await page.waitForFunction(() => document.body.innerText.includes('用户详情'));
    const value = await text();
    for (const key of [userEmail, '已引导', '待复习', '模考最佳', '邀请人数', '近 7 天学习']) assert(value.includes(key), 'Missing detail: ' + key);
    await snapshot('user-detail');
  }, !!state.userId);
  await closeModal();
  if (state.userId) {
    await page.click(rowButton(userEmail, '编辑'));
    await page.waitForSelector(modalField('目标分'));
    await check('UI-ADMIN13', '编辑回填既有目标分580', async () => {
      const value = await page.evaluate(() => {
        const label = [...document.querySelectorAll('.fixed.inset-0 label')].find(node => node.textContent.trim() === '目标分');
        return label?.parentElement?.querySelector('input')?.value;
      });
      assert(value === '580', 'Expected 580, received ' + JSON.stringify(value));
    });
    await check('UI-ADMIN14', '只改昵称后既有目标分保持580', async () => {
      await page.fill(modalField('昵称'), editedNickname);
      await page.click(roleButton('保存'));
      await page.waitForFunction(name => document.body.innerText.includes(name) && !document.body.innerText.includes('编辑用户'), editedNickname);
      const { data } = await readApi('/api/admin/users/' + state.userId);
      assert(data.user.nickname === editedNickname, 'Nickname was not saved.');
      assert(data.user.targetScore === '580', 'Editing nickname cleared targetScore: ' + JSON.stringify(data.user.targetScore));
    });
    await closeModal();
    await check('UI-ADMIN15', '授予与撤销本人创建用户的管理员角色', async () => {
      try {
        await page.click(rowButton(userEmail, '设为管理员'));
        await page.waitForSelector(rowButton(userEmail, '取消管理员'));
        assert((await readApi('/api/admin/users/' + state.userId)).data.user.role === 'admin', 'Grant did not persist.');
      } catch (error) {
        if (await noteControlStop(error)) throw error;
        throw error;
      } finally {
        // A user takeover cancels cleanup too; do not operate the page from finally.
        if (!controllerStopped) {
          const { data } = await readApi('/api/admin/users/' + state.userId);
          if (data.user.role === 'admin') {
            await page.click(rowButton(userEmail, '取消管理员'));
            await page.waitForSelector(rowButton(userEmail, '设为管理员'));
          }
        }
      }
      assert((await readApi('/api/admin/users/' + state.userId)).data.user.role === 'user', 'Role was not restored.');
    });
    await check('UI-ADMIN16', '取消删除确认保留本人测试用户', async () => {
      const receipt = await page.click(rowButton(userEmail, '删除'));
      assert(receipt.dialog, 'Expected a browser confirmation dialog.');
      await page.dismissDialog();
      assert((await readApi('/api/admin/users/' + state.userId)).data.user.email === userEmail, 'Cancel removed the user.');
    });
    await check('UI-ADMIN17', '确认删除本人测试用户并核对持久结果', async () => {
      await confirmDelete(rowButton(userEmail, '删除'));
      return assertUiDeleteSucceeded(async () => (await readApi('/api/admin/users/' + state.userId, true, [200, 404])).status === 200, 'User deletion');
    });
  } else {
    for (const id of ['13', '14', '15', '16', '17']) await check('UI-ADMIN' + id, '用户后续流程', async () => {}, false);
  }

  await tab('数据集管理', '上传数据集');
  for (const [id, kind] of [['UI-ADMIN18', 'CSV'], ['UI-ADMIN19', 'JSON']]) {
    await check(id, kind + '模板真实下载并校验', async () => {
      const pending = page.waitForEvent('download', { timeout: 15_000 });
      await page.click(roleButton(kind + ' 模板'));
      const download = await pending;
      const filename = path.basename(download.suggestedFilename());
      const destination = path.join(OUT, 'downloads', filename);
      await download.saveAs(destination.replaceAll('\\', '/'));
      const contents = await fs.readFile(destination, 'utf8');
      if (kind === 'JSON') assert(JSON.parse(contents).length === 2, 'Invalid JSON template.');
      else assert(contents.includes('word,meaning') && contents.includes('热情'), 'Invalid CSV template or Chinese encoding.');
      return { filename, bytes: (await fs.stat(destination)).size };
    });
  }
  await check('UI-ADMIN20', '展开与收起CSV/JSON示例', async () => {
    await page.click(roleButton('查看示例'));
    assert((await text()).includes('CSV 模板示例') && (await text()).includes('JSON 模板示例'), 'Template example missing.');
    await page.click(roleButton('收起示例'));
  });
  await check('UI-ADMIN21', '空数据集导入名称必填提示', async () => {
    await page.click(roleButton('导入数据集'));
    await page.waitForFunction(() => document.body.innerText.includes('请填写数据集名称'));
  });
  for (const dataSet of [
    { id: 'UI-ADMIN22', previewId: 'UI-ADMIN23', name: csvName, file: csvFile, format: 'CSV', exam: 'cet6', stateKey: 'csvId', firstWord: wordPrefix + 'csvclarity', meaning: '测试清晰，含逗号' },
    { id: 'UI-ADMIN24', previewId: 'UI-ADMIN25', name: jsonName, file: jsonFile, format: 'JSON', exam: 'kaoyan', stateKey: 'jsonId', firstWord: wordPrefix + 'jsonfocus', meaning: '测试专注' },
  ]) {
    await check(dataSet.id, dataSet.format + '真实文件上传并导入2条词汇', async () => {
      await page.setInputFiles('#ds-file', [dataSet.file.replaceAll('\\', '/')]);
      await page.waitForFunction(filename => document.body.innerText.includes(filename + '（'), path.basename(dataSet.file));
      await page.fill('input[placeholder="如：考研核心词汇 2026"]', dataSet.name);
      await page.selectOption('main select', dataSet.exam);
      await page.click(roleButton('导入数据集'));
      await page.waitForFunction(name => [...document.querySelectorAll('main tbody tr')].some(row => row.innerText.includes(name)), dataSet.name);
      const { data } = await readApi('/api/admin/datasets');
      const found = data.items.find(item => item.name === dataSet.name);
      assert(found && found.wordCount === 2, 'Imported dataset/count missing.');
      state[dataSet.stateKey] = found.id;
      return { id: found.id, name: found.name, count: found.wordCount };
    });
    await check(dataSet.previewId, dataSet.format + '数据集真实预览中文词汇', async () => {
      await page.click(rowButton(dataSet.name, '预览'));
      await page.waitForFunction(name => document.body.innerText.includes('预览：' + name), dataSet.name);
      assert((await text()).includes(dataSet.firstWord) && (await text()).includes(dataSet.meaning), 'Preview content/encoding mismatch.');
      await snapshot(dataSet.format.toLowerCase() + '-preview');
    }, !!state[dataSet.stateKey]);
    await closeModal();
  }
  await check('UI-ADMIN26', '系统数据集无删除入口', async () => {
    const row = await page.evaluate(() => [...document.querySelectorAll('main tbody tr')].find(node => node.innerText.includes('内置词库（系统）'))?.innerText);
    assert(row && !row.includes('删除'), 'System dataset protection is missing.');
  });
  for (const [id, name, key] of [['UI-ADMIN27', jsonName, 'jsonId'], ['UI-ADMIN41', csvName, 'csvId']]) {
    await check(id, '确认删除本人导入数据集 ' + name, async () => {
      await confirmDelete(rowButton(name, '删除'));
      return assertUiDeleteSucceeded(() => datasetExists(state[key]), 'Dataset deletion');
    }, !!state[key]);
  }

  await tab('官网内容', '官网内容管理');
  await check('UI-ADMIN28', '新增启用公告并核对公开site API', async () => {
    await page.click(roleButton('+ 新增内容'));
    await page.selectOption(modalField('类型', 'select'), 'announcement');
    await page.fill(modalField('排序'), '-10'); await page.fill(modalField('标题'), siteTitle);
    await page.fill(modalField('内容', 'textarea'), prefix + ' 测试公告正文');
    await page.fill(modalField('链接'), '/login');
    await page.click(roleButton('保存'));
    await page.waitForFunction(title => document.body.innerText.includes(title) && !document.body.innerText.includes('新增官网内容'), siteTitle);
    const { data } = await readApi('/api/site', false);
    const found = data.announcement.find(item => item.title === siteTitle);
    assert(found, 'Enabled announcement is not public.'); state.siteId = found.id;
    return { id: found.id, title: found.title };
  });
  await closeModal();
  await check('UI-ADMIN29', '公告编辑后公开内容更新', async () => {
    await page.click(siteButton(siteTitle, '编辑'));
    await page.fill(modalField('标题'), editedSiteTitle);
    await page.fill(modalField('内容', 'textarea'), prefix + ' 更新正文');
    await page.click(roleButton('保存'));
    await page.waitForFunction(title => document.body.innerText.includes(title) && !document.body.innerText.includes('编辑官网内容'), editedSiteTitle);
    assert((await readApi('/api/site', false)).data.announcement.some(item => item.id === state.siteId && item.content === prefix + ' 更新正文'), 'Public edit did not persist.');
  }, !!state.siteId);
  await closeModal();
  for (const [id, expected, label] of [['UI-ADMIN30', false, '停用'], ['UI-ADMIN31', true, '重新启用']]) {
    await check(id, label + '公告联动公开API', async () => {
      await page.click(siteButton(editedSiteTitle, '编辑'));
      const checked = await page.evaluate(() => document.querySelector('#act').checked);
      if (checked !== expected) await page.click('#act');
      await page.click(roleButton('保存'));
      await page.waitForFunction(() => !document.body.innerText.includes('编辑官网内容'));
      const visible = (await readApi('/api/site', false)).data.announcement.some(item => item.id === state.siteId);
      assert(visible === expected, 'Public announcement visibility mismatch.');
    }, !!state.siteId);
    await closeModal();
  }
  await check('UI-ADMIN32', '确认删除本人公告并核对持久结果', async () => {
    await confirmDelete(siteButton(editedSiteTitle, '删除'));
    return assertUiDeleteSucceeded(() => siteExists(state.siteId), 'Site content deletion');
  }, !!state.siteId);

  await check('UI-ADMIN33', '管理员前台真实发布本次测试帖', async () => {
    await page.goto(BASE + '/community');
    await page.waitForSelector('textarea[placeholder="分享今天的学习进展、打卡或一句鼓励…"]');
    await snapshot('community-before-post');
    await page.fill('textarea[placeholder="分享今天的学习进展、打卡或一句鼓励…"]', postContent);
    await page.click(roleButton('发布'));
    await page.waitForFunction(content => document.body.innerText.includes(content), postContent);
    const { data } = await readApi('/api/admin/posts?q=' + encodeURIComponent(prefix));
    const found = data.items.find(item => item.content === postContent && item.email === ADMIN_EMAIL);
    assert(found, 'Own post was not persisted.'); state.postId = found.id;
    return { id: found.id, content: found.content };
  });
  await page.goto(BASE + '/admin');
  await page.waitForSelector(roleButton('社区管理'));
  await tab('社区管理', '社区管理');
  const contentSearch = await check('UI-ADMIN34', '按唯一内容搜索本人测试帖', async () => {
    await prepareOwnPostAction('own-post-content-search');
  }, !!state.postId);
  let moderationReady = contentSearch.status === 'PASS';
  for (const [id, label, hidden] of [['UI-ADMIN35', '隐藏', true], ['UI-ADMIN36', '取消隐藏', false]]) {
    const result = await check(id, label + '测试帖并核对前台feed', async () => {
      await prepareOwnPostAction(id.toLowerCase() + '-before', !hidden);
      await page.click(postButton(label));
      await page.waitForSelector(postButton(hidden ? '取消隐藏' : '隐藏'));
      await verifyOwnPost(hidden);
      const { data } = await readApi('/api/community/feed');
      const present = JSON.stringify(data).includes(postContent);
      assert(present === !hidden, 'Feed visibility does not match moderation state.');
    }, !!state.postId && moderationReady);
    moderationReady = result.status === 'PASS';
  }
  let postSearchRestored = false;
  await check('UI-ADMIN38', '作者搜索与无结果状态', async () => {
    try {
      await postSearch(state.adminNickname);
      assert((await text()).includes(postContent), 'Author query omitted own post.');
      await page.fill('input[placeholder="搜索内容/作者"]', prefix + '-no-such-post');
      await page.press('input[placeholder="搜索内容/作者"]', 'Enter');
      await page.waitForFunction(() => document.body.innerText.includes('暂无帖子'));
      assert((await text()).includes('共 0 帖'), 'Empty result count is wrong.');
    } catch (error) {
      if (await noteControlStop(error)) throw error;
      throw error;
    } finally {
      // Restore a verified single fixture even when an author/empty-state assertion fails.
      if (!controllerStopped) {
        await prepareOwnPostAction('own-post-restored-after-author-search');
        postSearchRestored = true;
      }
    }
  }, !!state.postId && contentSearch.status === 'PASS');
  await check('UI-ADMIN37', '确认删除本人帖子并核对持久结果', async () => {
    await prepareOwnPostAction('own-post-before-delete');
    await confirmDelete(postButton('删除'), () => verifyOwnPost());
    return assertUiDeleteSucceeded(async () => {
      const { data } = await readApi('/api/admin/posts?q=' + encodeURIComponent(prefix));
      return data.items.some(item => Number(item.id) === Number(state.postId));
    }, 'Community post deletion');
  }, !!state.postId && postSearchRestored);
  await tab('运营总览', '注册用户');
  await snapshot('final-overview');
} catch (error) {
  runnerAborted = true;
  if (!(await noteControlStop(error))) {
    await emit({ id: 'RUNNER-ERROR', name: '运行环境或流程中断', status: 'FAIL', error: String(error?.message || error),
      recovery: 'Unhandled runner error: browser space is left open for inspection; finish is not called.' });
  }
} finally {
  if (task && !controllerStopped && !runnerAborted && !shared) {
    try { await task.finish({ keep: [] }); }
    catch (error) {
      runnerAborted = true;
      if (!(await noteControlStop(error))) await emit({ id: 'RUNNER-CLEANUP', name: '关闭本次独立浏览器空间', status: 'FAIL', error: String(error?.message || error) });
    }
  }
  // Do not delete through a hidden API fallback: keep failed UI-deletion fixtures as evidence.
  await fs.writeFile(path.join(OUT, 'fixtures.json'), JSON.stringify({ prefix, userEmail, csvName, jsonName, siteTitle, editedSiteTitle, postContent, ...state }, null, 2), 'utf8');
  const tests = cases.filter(item => item.id.startsWith('UI-ADMIN'));
  const summary = {
    runId, output: OUT, total: tests.length,
    pass: tests.filter(item => item.status === 'PASS').length,
    fail: tests.filter(item => item.status === 'FAIL').length,
    skip: tests.filter(item => item.status === 'SKIP').length,
    infrastructureFailures: cases.filter(item => item.id.startsWith('RUNNER-') && item.status === 'FAIL').length,
    failures: cases.filter(item => item.status === 'FAIL').map(({ id, name, error }) => ({ id, name, error })),
    controllerStopped, runnerAborted,
    recovery: controllerStopped ? 'User must return browser control before resuming; no page/task cleanup was performed.'
      : runnerAborted ? 'Inspect the open browser space and resolve the runner error before continuing.' : null,
    fixturePolicy: 'Only own unique-prefix resources are eligible for deletion. Shared administrator login/logout/posting also change its session, login metadata, points and derived statistics. Failed UI-deletion fixtures remain in the disposable DB.',
  };
  await fs.writeFile(path.join(OUT, 'summary.json'), JSON.stringify(redact(summary), null, 2), 'utf8');
  console.log(JSON.stringify(redact(summary), null, 2));
  process.exitCode = summary.fail || summary.infrastructureFailures || summary.skip || controllerStopped || runnerAborted ? 1 : 0;
}
