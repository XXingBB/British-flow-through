// Run through Ego Lite only. This module intentionally creates a NEW TaskSpace
// when imported; it never claims/reuses an existing user or test space.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://127.0.0.1:4400';
const ADMIN = 'http://127.0.0.1:4410';
const NAVIGATION_ORIGINS = new Set([BASE, ADMIN]);
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = new Date().toISOString().replace(/[:.]/g, '-') + '-' + Math.random().toString(36).slice(2, 7);
const OUT = path.join(REPO, 'artifacts', 'e2e-ui', RUN);
const shared = globalThis.bftE2eContext;
const EMAIL = `ui-${RUN.toLowerCase()}@example.test`;
const PASSWORD = 'UiRegression123456!';
const NICK = `UI Regression ${RUN}`;
const POST = `UI regression ${RUN}: I keep learning English every day.`;
const ENGLISH = 'With the development of technology, students have more opportunities to study online. However, they should make a clear plan and practice English every day. Learning with classmates can help us share ideas and improve our communication skills.';
const CHINESE = '学者们对历史证据的解释存在分歧，这并不少见。我们应该认真分析不同观点，并且结合事实作出判断。';
const ROUTES = [
  ['/home', 'UI Regression'], ['/vocab', '词汇学习'], ['/assessment', '首次能力测评'],
  ['/mock', '模考与题库'], ['/grammar', '语法知识图谱'], ['/wrong', '错题本'],
  ['/translation', '英译汉批改'], ['/corpus', '个人语料库'], ['/community', '学习社区'],
  ['/packs', '行业词包'], ['/word-sentence', '词连句训练'], ['/writing', '中译英写作'],
  ['/listening', '听力精听'], ['/speaking', '口语陪练'], ['/plan', 'AI 学习规划'],
  ['/rewards', '积分中心'], ['/stats', '学习数据看板'], ['/settings', '设置'],
];
await fs.mkdir(path.join(OUT, 'screenshots'), { recursive: true });
const results = [];
const cooldowns = new Map();
const assert = (v, message) => { if (!v) throw new Error(message); };
let task, page, registered = false, onboarded = false, finished = false;
let preserveSpace = false, stopReason = null;

function isControlLoss(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || error || '');
  return /USER[_-]?(?:TAKEOVER|TOOK[_-]?CONTROL)|CONTROL[_-]?(?:LOST|REVOKED)|OWNERSHIP[_-]?(?:LOST|REVOKED)|(?:TASK_?)?SPACE[_-]?(?:INACTIVE|UNASSIGNED|NOT[_-]?ASSIGNED)/i.test(code)
    || /user (?:has |had )?(?:taken|took) control|user takeover|control (?:is |was )?(?:with|returned to) the user|agentDelegatedToUser|(?:lost|no longer (?:has|have)) (?:ownership|control) (?:of|over) (?:the )?(?:task\s*space|space)|ownership (?:was |has been )?(?:lost|revoked)/i.test(message)
    || (/\b(?:task\s*space|taskspace|space)\b/i.test(message) && /\b(?:inactive|unassigned|not assigned|owned by (?:the )?user)\b/i.test(message));
}
function stopForControlLoss(error) {
  if (!isControlLoss(error)) return false;
  preserveSpace = true;
  stopReason = String(error?.message || error);
  return true;
}

function localURL(value) {
  const url = new URL(value, BASE);
  assert(NAVIGATION_ORIGINS.has(url.origin), `External origin is forbidden for script navigation: ${url.origin}`);
  return url.href;
}
async function publicJSON(url) {
  const response = await fetch(localURL(url), { redirect: 'error', signal: AbortSignal.timeout(8000) });
  assert(response.ok, `Local preflight HTTP ${response.status}: ${url}`);
  return response.json();
}
async function cooldown(feature) {
  const delay = Math.max(0, (cooldowns.get(feature) || 0) + 5300 - Date.now());
  if (delay) await new Promise(resolve => setTimeout(resolve, delay));
  cooldowns.set(feature, Date.now());
}
async function append(entry) {
  results.push(entry);
  await fs.appendFile(path.join(OUT, 'results.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
  console.log(JSON.stringify(entry));
}
async function evidence(id) {
  if (!page) return {};
  const artifact = {};
  try {
    const snapshot = await page.snapshot({ scope: 'full_page' });
    artifact.snapshot = `${id}.txt`;
    await fs.writeFile(path.join(OUT, artifact.snapshot), snapshot, 'utf8');
  } catch (e) {
    if (stopForControlLoss(e)) throw e;
    artifact.snapshotError = String(e.message || e);
  }
  try {
    artifact.screenshot = `screenshots/${id}.png`;
    await page.screenshot({ path: path.join(OUT, artifact.screenshot).replaceAll('\\', '/') });
  } catch (e) {
    if (stopForControlLoss(e)) throw e;
    artifact.screenshotError = String(e.message || e);
  }
  return artifact;
}
async function recover() {
  if (!page) return;
  try {
    const info = await page.info();
    if (info.dialog) await page.dismissDialog();
  } catch (e) { if (stopForControlLoss(e)) throw e; }
}
async function test(id, name, fn, { knownIssue = false, needsAccount = true, dependsOn = [] } = {}) {
  const start = Date.now();
  const missing = dependsOn.filter(dependency => !results.some(r => r.id === dependency && r.status === 'PASS'));
  if (missing.length) {
    await append({ id, name, status: 'SKIP', reason: 'Prerequisite did not pass: ' + missing.join(', '), knownIssue, ms: 0 });
    return false;
  }
  if (needsAccount && !onboarded) {
    await append({ id, name, status: 'SKIP', reason: 'Registration/onboarding prerequisite failed', knownIssue, ms: 0 });
    return false;
  }
  try {
    const detail = await fn();
    await append({ id, name, status: 'PASS', knownIssue, detail: detail ?? null, ms: Date.now() - start });
    return true;
  } catch (e) {
    if (stopForControlLoss(e)) {
      await append({ id, name, status: 'STOPPED', knownIssue, error: stopReason, reason: 'Browser control was lost; no further browser calls or finish will be made', ms: Date.now() - start });
      throw e;
    }
    // A known regression remains FAIL. Never xfail, swallow, or retry it green.
    await append({ id, name, status: 'FAIL', knownIssue, error: String(e.message || e), ...(await evidence(id)), ms: Date.now() - start });
    await recover();
    return false;
  }
}
async function waitMain(title) {
  await page.waitForFunction(t => document.querySelector('main')?.innerText.includes(t) && !document.querySelector('main svg.animate-spin'), title, { timeout: 9000 });
}
async function go(route, title) {
  await page.goto(localURL(route));
  if (title) await waitMain(title);
}
async function metrics(width, height) {
  await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
  assert(await page.evaluate(w => innerWidth === w, width), `Viewport was not set to ${width}`);
}
async function settled() {
  await page.waitForFunction(() => document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).every(a => a.playState === 'finished'), undefined, { timeout: 3000 });
}
async function readJSON(apiPath) {
  assert(apiPath.startsWith('/api/'), 'Only local read-only API paths are allowed');
  return page.evaluate(async p => {
    const response = await fetch(p, { headers: { Authorization: 'Bearer ' + localStorage.getItem('bft_token') } });
    const data = await response.json();
    if (!response.ok) throw new Error(`Read-only API HTTP ${response.status}`);
    return data;
  }, apiPath);
}
async function balance() { return Number((await readJSON('/api/rewards/summary')).points.balance); }
async function grade(feature) {
  await cooldown(feature);
  await page.click('loc=role:button[name*="提交批改"]');
  await page.waitForFunction(() => !document.querySelector('main svg.animate-spin') && (document.querySelector('main')?.innerText.includes('规则评估') || document.querySelector('main')?.innerText.includes('逐句批注')), undefined, { timeout: 12000 });
}
async function geometry() {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    return {
      url: location.href, width: innerWidth, height: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      text: main?.innerText.slice(0, 500), textLength: main?.innerText.length || 0,
      controls: [...(main?.querySelectorAll('button,input,select,textarea') || [])].filter(visible).length,
      outside: [...(main?.querySelectorAll('button,svg,table') || [])].filter(visible).map(e => {
        const r = e.getBoundingClientRect();
        return { tag: e.tagName, text: e.innerText?.slice(0, 80), left: r.left, right: r.right, width: r.width };
      }).filter(e => e.left < -1 || e.right > innerWidth + 1),
    };
  });
}

try {
  assert(typeof taskSpace === 'function', 'Use ego-browser nodejs -e "await import(\'file:///.../scripts/e2e-ui.mjs\')"; plain node only supports --check.');
  const preflightOK = await test('PRE01', 'Only isolated local services, fallback AI, no SMTP or real payment', async () => {
    const environment = await publicJSON(BASE + '/api/e2e/environment');
    const health = await publicJSON(BASE + '/api/health');
    const products = await publicJSON(BASE + '/api/payments/products');
    assert(environment.kind === 'bft-isolated-e2e' && environment.database === 'bft_e2e_20261202', 'Refusing non-E2E database identity; use the current isolated E2E launcher');
    assert(health.ok && health.aiEnabled === false && health.smtp === false, 'Use the isolated E2E launcher: AI and SMTP must both be disabled');
    assert(products.providers?.wechat === false && products.providers?.alipay === false, 'Both payment providers must be sandbox only');
    return { base: BASE, admin: ADMIN, environment: { kind: environment.kind, database: environment.database }, aiEnabled: health.aiEnabled, smtp: health.smtp, providers: products.providers, output: OUT, email: EMAIL };
  }, { needsAccount: false });
  if (!preflightOK) throw new Error('Unsafe/unavailable local fixture; browser run was not started');

  task = shared ? await taskSpace(shared.spaceId) : await taskSpace(`BFT UI regression ${RUN}`);
  page = task.page(shared?.page || 'p1');
  console.log(JSON.stringify({ taskSpaceId: task.spaceId, page: page.label, output: OUT }));
  await metrics(1440, 900);
  await test('AUTH00', 'Prepare registration by logging out an existing local learner via UI', async () => {
    await page.goto(BASE + '/login');
    await page.waitForFunction(() => !!document.querySelector('form input[type=email]') || !!document.querySelector('main h1') || document.body.innerText.includes('设置你的学习目标'));
    if (await page.evaluate(() => !!document.querySelector('main h1'))) {
      await go('/settings', '设置'); await page.click('main button:text-is("退出登录")'); await page.waitForURL('**/login');
    }
    assert(await page.evaluate(() => !!document.querySelector('form input[type=email]')), 'An existing unonboarded local session cannot be logged out via available UI; finish/log out that local fixture before rerun. No storage was cleared.');
  }, { needsAccount: false });
  await test('AUTH01', 'Landing content and empty login form validation', async () => {
    await page.goto(BASE); await page.waitForSelector('h1');
    assert((await page.snapshot({ scope: 'full_page' })).includes('词连句'), 'Landing content missing');
    await page.goto(BASE + '/login'); await page.waitForSelector('form');
    await page.click('form button');
    assert(await page.evaluate(() => [...document.querySelectorAll('form input')].some(e => !e.checkValidity())), 'Empty login was not blocked');
  }, { needsAccount: false, dependsOn: ['AUTH00'] });
  await test('AUTH02', 'Register a unique local test learner through real UI', async () => {
    await page.goto(BASE + '/login?mode=register');
    await page.waitForSelector('input[placeholder="给自己起个名字（可选）"]');
    await page.fill('input[type=email]', EMAIL); await page.fill('input[type=password]', PASSWORD);
    await page.fill('input[placeholder="给自己起个名字（可选）"]', NICK);
    await page.click('loc=role:button[name="获取验证码"]');
    await page.waitForFunction(() => document.querySelector('input[placeholder="6 位验证码"]')?.value.length === 6, undefined, { timeout: 10000 });
    await page.click('form button:not([type])'); await page.waitForURL('**/onboarding');
    registered = true;
  }, { needsAccount: false, dependsOn: ['AUTH00'] });
  if (registered) {
    await test('AUTH03', 'Onboarding later button really leaves onboarding', async () => {
      await page.click('loc=role:button[name="稍后再说"]');
      await page.waitForURL('**/home');
      assert(!(await page.url()).includes('/onboarding'), 'Later returns to /onboarding');
    }, { knownIssue: true, needsAccount: false });
    await test('AUTH04', 'Finish three onboarding steps', async () => {
      if (!(await page.url()).includes('/onboarding')) await page.goto(BASE + '/onboarding');
      await page.click('loc=role:button[name*="考研英语"]'); await page.click('loc=role:button[name*="下一步"]');
      await page.fill('input[placeholder="如：六级 500 / 考研 70 / 雅思 6.5"]', '75');
      await page.click('loc=role:button[name*="下一步"]'); await page.click('loc=role:button[name*="美式发音"]');
      await page.click('loc=role:button[name*="完成，开始学习"]'); await page.waitForURL('**/home');
      await waitMain('UI Regression'); onboarded = true;
    }, { needsAccount: false });
  }

  await test('VOC01', 'All four flashcard ratings advance the actual queue', async () => {
    await go('/vocab', '词汇学习'); await page.waitForSelector('.flip-card');
    for (const [i, hint] of ['完全不记得', '有印象但不确定', '记得，需巩固', '完全掌握'].entries()) {
      await page.click('loc=role:button[name="翻看释义"]'); await page.waitForSelector('.flipped');
      await page.click(`loc=role:button[name*="${hint}"]`);
      await page.waitForFunction(n => [...document.querySelectorAll('span')].some(e => e.innerText.replace(/\s/g, '') === `${n}/20`), i + 2);
    }
  });
  await test('SENT01', 'Phrase, sentence, paragraph feedback with frequency limits', async () => {
    await go('/word-sentence', '词连句训练');
    const inputs = ['a useful learning approach', 'This approach can help students learn English effectively.', 'This approach helps me learn English. I practice new words every day. As a result, I can express my ideas more clearly.'];
    for (let i = 0; i < inputs.length; i++) {
      await page.waitForSelector('main textarea'); await page.fill('main textarea', inputs[i]); await grade('sentence');
      if (i < 2) await page.click('loc=role:button[name*="下一步"]');
    }
    assert(await page.evaluate(() => document.querySelector('main').innerText.includes('完成整套')), 'All three steps did not complete');
  });
  await test('SENT02', 'Paragraph alone must not claim full course completion', async () => {
    await go('/word-sentence', '词连句训练'); await page.click('loc=role:button[name*="3 句 → 段落"]');
    await page.fill('main textarea', ENGLISH); await grade('sentence');
    assert(!await page.evaluate(() => document.querySelector('main').innerText.includes('完成整套')), 'Only paragraph submitted, but complete course is shown');
  }, { knownIssue: true });
  await test('WRITE01', 'Writing length limit and actual grading with reference', async () => {
    await go('/writing', '中译英写作'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'Too short');
    assert(await page.evaluate(() => document.querySelector('main button.btn-primary').disabled), 'Less than five words enabled');
    await page.fill('main textarea', ENGLISH); await grade('writing');
    await waitMain('逐句批注');
    assert(await page.evaluate(() => document.querySelector('main').innerText.includes('参考译文')), 'Reference missing');
  });
  await test('TRANS01', 'English to Chinese grading and reference', async () => {
    await go('/translation', '英译汉批改'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', CHINESE); await grade('writing'); await waitMain('参考译文');
  });
  await test('CORP01', 'Three output types persist in corpus filters', async () => {
    await go('/corpus', '个人语料库');
    await page.waitForFunction(() => document.querySelectorAll('main .card').length >= 3);
    for (const label of ['词连句', '中译英', '英译汉']) {
      await page.click(`main button:text-is("${label}")`);
      assert(!await page.evaluate(() => document.querySelector('main').innerText.includes('还没有积累内容')), `${label} missing`);
    }
  });
  await test('ASSESS01', 'All 15 assessment questions, writing and report', async () => {
    await go('/assessment', '首次能力测评'); await page.click('loc=role:button[name="开始测评"]');
    assert(await page.evaluate(() => [...document.querySelectorAll('main button')].find(b => b.innerText === '下一题').disabled), 'Unanswered next enabled');
    for (let i = 0; i < 15; i++) {
      await page.click('main button.w-full >> nth=0');
      await page.click(`loc=role:button[name="${i === 14 ? '进入写作' : '下一题'}"]`);
    }
    await page.fill('main textarea', ENGLISH); await cooldown('writing');
    await page.click('loc=role:button[name="完成测评"]'); await waitMain('能力测评完成');
    assert(await page.evaluate(() => document.querySelector('main').innerText.includes('估计词汇量')), 'Assessment profile missing');
    return { note: 'First option selected as test input; this is not a perfect-score oracle.' };
  });
  await test('MOCK01', 'Mock unanswered confirmation, 15 answers and writing', async () => {
    await go('/mock', '模考与题库'); await page.click('loc=role:button[name="托福"]'); await waitMain('TOEFL');
    await page.click('loc=role:button[name="开始模考"]'); await page.waitForSelector('main textarea');
    const receipt = await page.click('loc=role:button[name="提交并判分"]');
    const info = await page.info(); assert(receipt.dialog || info.dialog, 'Unanswered confirmation missing'); await page.dismissDialog();
    const count = await page.evaluate(() => document.querySelectorAll('main button.text-left.rounded-lg.border-2').length / 4);
    assert(count === 15, `Expected 15 MCQs; got ${count}`);
    for (let i = 0; i < count; i++) await page.click(`main button.text-left.rounded-lg.border-2 >> nth=${i * 4}`);
    await page.fill('main textarea', ENGLISH); await cooldown('writing');
    await page.click('loc=role:button[name="提交并判分"]'); await waitMain('模考成绩');
    assert(await page.evaluate(() => document.querySelector('main').innerText.includes('分项得分')), 'Section scores missing');
  });
  await test('MOCK02', 'Returning to list immediately shows the submitted best score', async () => {
    await page.click('loc=role:button[name="返回题库"]');
    assert(await page.evaluate(() => /最佳|已做/.test(document.querySelector('main').innerText)), 'Best score stale until reload');
  }, { knownIssue: true, dependsOn: ['MOCK01'] });
  await test('COMM01', 'Community publish and like/unlike through UI', async () => {
    await go('/community', '学习社区'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', POST); await page.click('loc=role:button[name="发布"]'); await waitMain(POST);
    await page.click('main button:text-is("♥ 0") >> nth=0'); await page.waitForSelector('main button:text-is("♥ 1") >> nth=0');
    await page.click('main button:text-is("♥ 1") >> nth=0'); await page.waitForSelector('main button:text-is("♥ 0") >> nth=0');
  });
  await test('COMM02', 'Own post can be deleted', async () => {
    await page.click('main button:text-is("删除") >> nth=0');
    await page.waitForFunction(p => !document.querySelector('main').innerText.includes(p) || document.body.innerText.includes('is not a function'), POST);
    assert(!await page.evaluate(p => document.querySelector('main').innerText.includes(p), POST), 'Post remains after delete (api.del missing)');
  }, { knownIssue: true, dependsOn: ['COMM01'] });
  await test('COMM03', 'Leaderboard and group join/leave', async () => {
    await go('/community', '学习社区'); await page.click('loc=role:button[name="排行榜"]'); await waitMain('本周学习时长排行');
    await page.click('loc=role:button[name="小组"]'); await page.waitForSelector('main button:text-is("加入") >> nth=0');
    await page.click('main button:text-is("加入") >> nth=0'); await page.waitForSelector('main button:text-is("已加入") >> nth=0');
    await page.click('main button:text-is("已加入") >> nth=0'); await page.waitForSelector('main button:text-is("加入") >> nth=0');
  });
  await test('LISTEN01', 'Listening respects saved American accent', async () => {
    await go('/listening', '听力精听');
    await page.waitForSelector('main .cursor-pointer');
    const selected = await page.evaluate(() => [...document.querySelectorAll('main button')].filter(b => b.className.includes('border-brand-300')).map(b => b.innerText));
    assert(selected.some(t => t.includes('美式')), 'Saved American preference ignored: ' + selected.join(','));
  }, { knownIssue: true });
  await test('LISTEN02', 'Subtitle masking hides the selected original sentence too', async () => {
    await go('/listening', '听力精听');
    await page.waitForSelector('main .cursor-pointer');
    const sentence = await page.evaluate(() => {
      const item = document.querySelector('main .cursor-pointer');
      const line = [...item.querySelectorAll('div')].find(e => e.classList.contains('text-[15px]'));
      if (!line) throw new Error('Listening source sentence was not rendered');
      return line.innerText;
    });
    await page.click('loc=role:button[name="字幕显示"]');
    assert(!await page.evaluate(t => document.querySelector('main').innerText.includes(t), sentence), 'Selected original still shown after masking');
  }, { knownIssue: true });
  await test('SPEAK01', 'Text conversation and speaking feedback', async () => {
    await go('/speaking', '口语陪练'); await page.click('loc=role:button[name="开始对练"]');
    await page.waitForSelector('main textarea');
    for (const text of ['My name is Alex and I come from Beijing. I enjoy reading because it helps me learn new ideas.', 'I usually practice English with my friends. We share ideas and correct each other so that we can improve together.']) {
      const before = await page.evaluate(() => [...document.querySelectorAll('main div')].filter(e => e.classList.contains('max-w-[85%]')).length);
      await page.fill('main textarea', text); await page.press('main textarea', 'Enter');
      await page.waitForFunction(count => !document.querySelector('main svg.animate-spin') && [...document.querySelectorAll('main div')].filter(e => e.classList.contains('max-w-[85%]')).length >= count + 2, before);
    }
    await cooldown('speaking'); await page.click('loc=role:button[name*="结束并反馈"]');
    await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('发音') && !document.querySelector('main svg.animate-spin'));
  });
  await test('SPEAK02', 'Changing scene clears the unsent previous scene draft', async () => {
    await page.fill('main textarea', 'This is my previous IELTS draft.'); await page.click('loc=role:button[name*="英文面试"]');
    assert(await page.evaluate(() => document.querySelector('main textarea').value === ''), 'Scene switched with old draft retained');
  }, { knownIssue: true, dependsOn: ['SPEAK01'] });
  await test('PLAN01', 'Generate a seven-day actionable plan', async () => {
    await go('/plan', 'AI 学习规划'); await cooldown('plan'); await page.click('main button.btn-primary >> nth=0'); await waitMain('本周目标');
    const count = await page.evaluate(() => document.querySelectorAll('main button.w-full').length);
    assert(count >= 7, `Generated plan has ${count} task buttons`);
  }, { knownIssue: true });

  for (const [id, provider, index, expected] of [['PAY01', 'wechat', 0, 150], ['PAY02', 'alipay', 1, 500]]) {
    await test(id, `${provider} sandbox UI purchase adds exactly ${expected} points`, async () => {
      const products = await publicJSON(BASE + '/api/payments/products');
      assert(products.providers?.[provider] === false, 'Real payment provider configured; refusing order');
      await go('/rewards', '积分中心'); await page.waitForSelector('main button:text-is("购买") >> nth=0');
      if (provider === 'alipay') await page.click('loc=role:button[name="支付宝 沙箱"]');
      const before = await balance(); await page.click(`main button:text-is("购买") >> nth=${index}`);
      await page.waitForSelector('loc=role:button[name="模拟支付成功"]'); await page.click('loc=role:button[name="模拟支付成功"]');
      await page.waitForFunction(() => document.body.innerText.includes('✓ 支付成功'));
      const after = await balance(); assert(after - before === expected, `Points ${before} -> ${after}`);
      await page.waitForFunction(() => !document.body.innerText.includes('支付订单'));
      return { before, after, added: after - before };
    });
  }
  await test('DRAFT01', 'Leaving writing restores draft or asks for confirmation', async () => {
    await go('/writing', '中译英写作'); await page.waitForSelector('main textarea');
    await page.fill('main textarea', 'UNSAVED REGRESSION DRAFT: I spent time writing this paragraph.');
    const receipt = await page.click('aside a[href="/stats"]');
    if (receipt.dialog) { await page.dismissDialog(); return { confirmation: true }; }
    await page.click('aside a[href="/writing"]'); await page.waitForSelector('main textarea');
    assert(await page.evaluate(() => document.querySelector('main textarea').value.includes('UNSAVED REGRESSION DRAFT')), 'Draft silently lost');
  }, { knownIssue: true });
  await test('GUARD01', 'Ordinary learner cannot open admin', async () => {
    await go('/admin'); await page.waitForURL('**/home'); await waitMain('UI Regression');
  });

  for (const [width, height] of [[375, 812], [320, 700], [768, 1024]]) {
    await metrics(width, height);
    for (const [route, title] of ROUTES) {
      await test(`VIEW${width}-${route.slice(1)}`, `${width}px actual content and page overflow ${route}`, async () => {
        await go(route, title); const state = await geometry();
        await fs.writeFile(path.join(OUT, `layout-${width}-${route.slice(1)}.json`), JSON.stringify(state, null, 2), 'utf8');
        assert(state.width === width && state.textLength > 30, 'Actual module content/viewport missing');
        assert(state.scrollWidth <= width + 1, 'Document horizontal overflow');
        return state;
      });
    }
  }
  await metrics(375, 812);
  await test('MOBILE01', 'All five mobile bottom tabs via real clicks', async () => {
    await go('/home', 'UI Regression');
    for (const [label, route, title] of [['词汇', '/vocab', '词汇学习'], ['写作', '/writing', '中译英写作'], ['数据', '/stats', '学习数据看板'], ['我的', '/settings', '设置'], ['首页', '/home', 'UI Regression']]) {
      await page.click(`loc=role:link[name="${label}"]`); await page.waitForURL('**' + route); await waitMain(title);
    }
  });
  await test('MOBILE02', 'Invitation copy buttons fully inside 375px', async () => {
    await go('/rewards', '积分中心'); await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('我的邀请码')); await settled();
    const boxes = await page.evaluate(() => [...document.querySelectorAll('main button')].filter(b => b.innerText === '复制').map(b => ({ left: b.getBoundingClientRect().left, right: b.getBoundingClientRect().right })));
    assert(boxes.length === 2 && boxes.every(b => b.left >= 0 && b.right <= 375), 'Copy buttons offscreen: ' + JSON.stringify(boxes));
  }, { knownIssue: true });
  await metrics(320, 700);
  await test('MOBILE03', '320px radar and statistics are not internally clipped', async () => {
    await go('/stats', '学习数据看板'); await settled();
    const state = await page.evaluate(() => {
      const svg = [...document.querySelectorAll('main svg')].find(e => e.textContent.includes('词汇'));
      return { left: svg.getBoundingClientRect().left, right: svg.getBoundingClientRect().right, client: document.querySelector('main>div').clientWidth, scroll: document.querySelector('main>div').scrollWidth };
    });
    assert(state.left >= 0 && state.right <= 320 && state.scroll <= state.client, 'Internal clipping: ' + JSON.stringify(state));
  }, { knownIssue: true });
  await test('MOBILE03B', '320px homepage feature cards are not internally clipped', async () => {
    await go('/home', 'UI Regression'); await settled();
    const state = await geometry();
    assert(!state.outside.some(e => e.tag === 'BUTTON'), 'Homepage cards outside viewport: ' + JSON.stringify(state.outside));
  }, { knownIssue: true });
  await test('MOBILE04', '320px notification dropdown fits viewport', async () => {
    await go('/home', 'UI Regression'); await page.click('loc=role:button[name="通知"]');
    const state = await page.evaluate(() => { const r = document.querySelector('header [aria-label="通知列表"]').getBoundingClientRect(); return { left: r.left, right: r.right }; });
    assert(state.left >= 0 && state.right <= 320, 'Notification clipped: ' + JSON.stringify(state));
  }, { knownIssue: true });
  await metrics(375, 812);
  await test('A11Y01', 'Settings controls have associated accessible labels', async () => {
    await go('/settings', '设置');
    const missing = await page.evaluate(() => [...document.querySelectorAll('main input,main select')].filter(e => !e.labels?.length && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby')).map(e => ({ tag: e.tagName, type: e.type })));
    assert(!missing.length, 'Unlabelled controls: ' + JSON.stringify(missing));
  }, { knownIssue: true });
  await test('A11Y02', 'Closed coach drawer is not keyboard focusable', async () => {
    await go('/home', 'UI Regression'); await page.focus('button.fixed.z-40'); await page.keyboard.press('Tab');
    const r = await page.evaluate(() => { const e = document.activeElement, r = e.getBoundingClientRect(); return { tag: e.tagName, top: r.top, bottom: r.bottom, height: innerHeight }; });
    assert(r.top >= 0 && r.bottom <= r.height, 'Hidden control received focus: ' + JSON.stringify(r));
  }, { knownIssue: true });
  await test('A11Y03', 'Coach Escape closes the drawer', async () => {
    await go('/home', 'UI Regression'); await page.click('button.fixed.z-40');
    await page.waitForFunction(() => document.querySelector('textarea[placeholder="输入你的问题…"]').getBoundingClientRect().top < innerHeight);
    await page.keyboard.press('Escape');
    await settled();
    assert(await page.evaluate(() => !document.querySelector('#bft-coach-dialog')), 'Escape did not close drawer');
  }, { knownIssue: true });
  await test('AUTH05', 'Logout, protected-page redirect and fresh login', async () => {
    await metrics(1440, 900); await go('/settings', '设置'); await page.click('main button:text-is("退出登录")'); await page.waitForURL('**/login');
    assert(await page.evaluate(() => !localStorage.getItem('bft_token')), 'Token survived logout');
    await page.goto(BASE + '/stats'); await page.waitForURL('**/login');
    await page.fill('input[type=email]', EMAIL); await page.fill('input[type=password]', PASSWORD); await page.click('form button');
    await page.waitForURL('**/home'); await page.reload(); await waitMain('UI Regression');
  });
} catch (e) {
  // A top-level error has escaped the per-assertion handler. The current Page
  // state/ownership is uncertain, so leave the space intact for the user.
  preserveSpace = !!task;
  stopReason = String(e.message || e);
  const controlLost = stopForControlLoss(e);
  await append({ id: 'RUNNER', name: controlLost ? 'Stopped for browser control loss' : 'Runner setup/runtime failure', status: controlLost ? 'STOPPED' : 'FAIL', error: stopReason, preservedSpace: preserveSpace, ms: 0 });
} finally {
  if (task && !preserveSpace && !shared) {
    try { await task.finish({ keep: [] }); finished = true; }
    catch (e) { await append({ id: 'CLEANUP', name: 'Finish own TaskSpace', status: 'FAIL', error: String(e.message || e), ms: 0 }); }
  }
  const summary = { run: RUN, output: OUT, email: EMAIL, registered, onboarded,
    pass: results.filter(r => r.status === 'PASS').length,
    fail: results.filter(r => r.status === 'FAIL').length,
    skip: results.filter(r => r.status === 'SKIP').length,
    finished, preservedSpace: preserveSpace, stopReason, navigationOrigins: [...NAVIGATION_ORIGINS],
    limitations: ['Run status is reported by this execution; original defect evidence is retained separately.', 'Only script navigation is constrained; no network sandbox or interception. Server AI/SMTP/live-payment configuration must be disabled.', 'No real microphone, live payments, external AI/SMTP or full service-worker offline test.', 'First-option test answers are not a perfect-score oracle.'],
  };
  await fs.writeFile(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log(JSON.stringify({ summary }));
  if (summary.fail || preserveSpace) process.exitCode = 1;
}
