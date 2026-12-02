import fs from 'node:fs'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import config from './config.js'
import { db, initDb, wordsCount } from './db.js'
import { buildVocabQuestions } from './exam.js'
import { GRAMMAR } from './grammar_seed.js'
import { GRAMMAR_QUESTIONS } from './grammar_questions_seed.js'
import { PACKS } from './industry_seed.js'
import { readFileSync } from 'node:fs'

const VOCAB_DIR = path.join(config.root, 'data', 'vocab')

function readJson(name) {
  const p = path.join(VOCAB_DIR, name)
  if (!fs.existsSync(p)) return []
  return JSON.parse(fs.readFileSync(p, 'utf-8'))
}

function buildWords() {
  const rows = []
  const push = (w) => rows.push(w)

  for (const it of readJson('cet4.json')) {
    push({
      id: it.id, word: it.word, phonetic: it.phonetic || '', pos: '', meaning: it.meaning || '',
      exam: 'cet4', kind: 'word', difficulty: '', freq: null, sets: null, exam_hits: 0,
      type: '', source_table: 'cet4', related: '', tags: JSON.stringify(['四级']),
    })
  }
  for (const it of readJson('cet6.json')) {
    push({
      id: it.id, word: it.word, phonetic: '', pos: it.pos || '', meaning: it.meaning || '',
      exam: 'cet6', kind: 'word', difficulty: '', freq: null, sets: null, exam_hits: 0,
      type: '', source_table: 'cet6', related: '', tags: JSON.stringify(['六级']),
    })
  }

  // 考研：合并 大纲考频 + 考点词 + 熟词僻义
  const kyMap = new Map()
  const merge = (it, table) => {
    const key = it.word.toLowerCase()
    const cur = kyMap.get(key)
    if (!cur) {
      kyMap.set(key, {
        word: it.word, phonetic: '', pos: '', meaning: it.meaning || '',
        exam: 'kaoyan', kind: 'word', difficulty: it.difficulty || '',
        freq: it.freq ?? null, sets: it.sets ?? null, exam_hits: it.examHits || 0,
        source_table: table, related: it._related || '',
        tags: new Set(['考研']),
      })
    } else {
      cur.exam_hits = Math.max(cur.exam_hits, it.examHits || 0)
      cur.freq = Math.max(cur.freq || 0, it.freq || 0)
      if (!cur.difficulty) cur.difficulty = it.difficulty || ''
      if (!cur.related && it._related) cur.related = it._related
    }
    if (table === 'keywords') kyMap.get(key).tags.add('考点词')
    if (table === 'polysemy') kyMap.get(key).tags.add('熟词僻义')
  }
  for (const it of readJson('kaoyan_syllabus.json')) merge(it, 'syllabus')
  for (const it of readJson('kaoyan_keywords.json')) merge(it, 'keywords')
  for (const it of readJson('kaoyan_polysemy.json')) merge(it, 'polysemy')

  let ki = 0
  for (const v of kyMap.values()) {
    ki += 1
    push({
      id: `ky-${String(ki).padStart(4, '0')}`, word: v.word, phonetic: '', pos: '',
      meaning: v.meaning, exam: 'kaoyan', kind: 'word', difficulty: v.difficulty,
      freq: v.freq, sets: v.sets, exam_hits: v.exam_hits, type: '', source_table: v.source_table,
      related: v.related, tags: JSON.stringify([...v.tags]),
    })
  }

  for (const it of readJson('kaoyan_phrases.json')) {
    push({
      id: it.id, word: it.word, phonetic: '', pos: '', meaning: it.meaning || '',
      exam: 'kaoyan', kind: 'phrase', difficulty: it.difficulty || '',
      freq: it.freq ?? null, sets: it.sets ?? null, exam_hits: it.examHits || 0,
      type: it.type || '', source_table: 'phrases', related: '',
      tags: JSON.stringify(['考研', '词组']),
    })
  }

  return rows
}

const PROMPTS = [
  { id: 'cet4-s1', exam: 'cet4', level: 'sentence',
    chinese: '随着互联网的普及，越来越多的学生选择在网上学习。',
    reference: 'With the popularity of the Internet, more and more students choose to study online.',
    hint: '“随着……”可用 with the popularity of；注意 more and more 的位置。' },
  { id: 'cet4-s2', exam: 'cet4', level: 'sentence',
    chinese: '保护环境不仅是政府的责任，也是每个公民的义务。',
    reference: 'Protecting the environment is not only the responsibility of the government but also the obligation of every citizen.',
    hint: 'not only ... but also 连接并列成分，注意主谓一致。' },
  { id: 'cet4-p1', exam: 'cet4', level: 'paragraph',
    chinese: '很多人喜欢在假期旅行，因为它可以让人们放松身心、开阔眼界。然而，旅行也需要提前做好计划，才能避免不必要的麻烦。',
    reference: 'Many people like to travel during holidays because it allows them to relax and broaden their horizons. However, travel also requires advance planning to avoid unnecessary trouble.',
    hint: '注意两句之间的转折关系，可用 However 衔接。' },
  { id: 'cet6-s1', exam: 'cet6', level: 'sentence',
    chinese: '尽管这项研究仍处于早期阶段，但它的结果已经引起了学术界的广泛关注。',
    reference: 'Although the research is still in its early stages, its results have already attracted widespread attention in academia.',
    hint: '让步状语从句 Although ...；现在完成时 have attracted。' },
  { id: 'cet6-p1', exam: 'cet6', level: 'paragraph',
    chinese: '面对日益激烈的竞争，年轻人应当不断提升自己的能力，同时保持积极的心态。只有这样，他们才能在职场中立于不败之地。',
    reference: 'Faced with increasingly fierce competition, young people should constantly improve their abilities while maintaining a positive attitude. Only in this way can they remain invincible in the workplace.',
    hint: '“只有……才……”用 Only in this way can ... 的倒装结构。' },
  { id: 'kaoyan-s1', exam: 'kaoyan', level: 'sentence',
    chinese: '正是这些看似微不足道的努力，最终决定了一个人能否取得成功。',
    reference: 'It is these seemingly insignificant efforts that ultimately determine whether a person can achieve success.',
    hint: '强调句 It is ... that ...；whether 引导宾语从句。' },
  { id: 'kaoyan-p1', exam: 'kaoyan', level: 'paragraph',
    chinese: '科学技术的迅猛发展深刻地改变了人们的生活方式，同时也带来了新的伦理挑战，这需要全社会共同思考与应对。',
    reference: 'The rapid development of science and technology has profoundly changed people’s way of life while bringing new ethical challenges, which requires the whole society to think about and respond to together.',
    hint: '“这需要……”可用 which 引导非限制性定语从句指代前文。' },
  { id: 'cet4-e1', exam: 'cet4', level: 'essay',
    chinese: '题目：The Importance of Reading Classics（阅读经典的重要性）。请写一篇 120 词左右的短文，说明阅读经典对个人成长的意义。',
    reference: 'Reading classics is of great importance to personal growth. First, classics are the crystallization of human wisdom, from which we can draw valuable life experience. Second, reading them helps us develop critical thinking and a broader perspective. Therefore, we should make reading classics a habit in our daily life.',
    hint: '议论文三段式：观点—两点理由—结论。' },
  { id: 'cet6-e1', exam: 'cet6', level: 'essay',
    chinese: '题目：On the Value of Lifelong Learning（论终身学习的价值）。请写一篇 150 词左右的议论文。',
    reference: 'In an era of rapid change, lifelong learning has become essential. On the one hand, knowledge is updated at an unprecedented speed, so we must keep learning to stay competitive. On the other hand, learning enriches our inner world and keeps us curious. In conclusion, lifelong learning should be a way of life rather than a one-off task.',
    hint: '用 On the one hand ... On the other hand ... 展开两个论点。' },
  { id: 'kaoyan-e1', exam: 'kaoyan', level: 'essay',
    chinese: '题目：Write an essay of about 160-200 words based on the topic “The Impact of Artificial Intelligence on Employment”. 说明人工智能对就业的影响，并提出你的看法。',
    reference: 'Artificial intelligence is reshaping the job market in profound ways. While it may displace certain routine jobs, it also creates new positions that demand creativity and complex problem-solving. In my view, the key lies in adaptation: workers should continuously upgrade their skills, and governments should provide retraining programs. Only by embracing change can we turn the challenge of AI into an opportunity.',
    hint: '先承认影响，再提出应对，最后给出观点；注意段落衔接。' },
  { id: 'toefl-e1', exam: 'toefl', level: 'essay',
    chinese: '题目：Some students take a gap year before entering university to work or travel. Do you agree or disagree that this is a good idea? Write about 300 words.',
    reference: 'Taking a gap year before university can be beneficial if it is well planned. First, working or travelling helps students understand the real world and discover what they truly want to study. Second, it develops independence and time-management skills. However, a gap year may become a waste of time without clear goals. Therefore, I believe it is a good idea only when students set specific plans, such as volunteering or learning a skill. In short, the value of a gap year depends on how deliberately it is used.',
    hint: '托福独立写作：明确立场 + 两点理由 + 让步 + 结论。' },
  { id: 'ielts-e1', exam: 'ielts', level: 'essay',
    chinese: '题目：Some people think that social media does more harm than good to young people. To what extent do you agree or disagree? Write at least 250 words.',
    reference: 'Social media has a mixed influence on young people. On the one hand, it connects them with friends and provides access to useful information. On the other hand, excessive use can harm mental health and reduce face-to-face communication. In my view, the harm outweighs the benefits when use is uncontrolled. The key is digital literacy: schools and parents should teach young people to manage their time and think critically about online content. Thus, social media is not inherently harmful; its effect depends on how wisely it is used.',
    hint: '雅思 Task 2：就程度表态，正反论证 + 结论。' },
]

const LISTENING = [
  ['c4-l1', 'cet4', '校园生活', 'I usually go to the library after class.', '我通常下课后去图书馆。'],
  ['c4-l2', 'cet4', '校园通知', 'The meeting has been put off until next Monday.', '会议已推迟到下周一。'],
  ['c4-l3', 'cet4', '日常口语', 'She is looking forward to the summer vacation.', '她正期待暑假的到来。'],
  ['c4-l4', 'cet4', '问路', 'Could you tell me how to get to the train station?', '你能告诉我怎么去火车站吗？'],
  ['c4-l5', 'cet4', '学习建议', 'Reading widely helps improve your writing skills.', '广泛阅读有助于提高你的写作能力。'],
  ['c4-l6', 'cet4', '校园生活', 'Many students take part-time jobs to gain experience.', '许多学生做兼职来积累经验。'],
  ['c6-l1', 'cet6', '社会议题', 'The government has taken measures to reduce air pollution.', '政府已采取措施减少空气污染。'],
  ['c6-l2', 'cet6', '科技', 'Technological advances have transformed the way we communicate.', '技术进步改变了我们的沟通方式。'],
  ['c6-l3', 'cet6', '励志', 'Despite the difficulties, they managed to complete the project on time.', '尽管困难重重，他们仍按时完成了项目。'],
  ['c6-l4', 'cet6', '教育', 'It is widely believed that education is the key to success.', '人们普遍认为教育是成功的关键。'],
  ['c6-l5', 'cet6', '商业', 'The company is committed to sustainable development.', '该公司致力于可持续发展。'],
  ['c6-l6', 'cet6', '科研', 'Researchers are investigating the impact of social media on teenagers.', '研究人员正在调查社交媒体对青少年的影响。'],
  ['ky-l1', 'kaoyan', '科技', 'The rapid development of artificial intelligence is reshaping the job market.', '人工智能的快速发展正在重塑就业市场。'],
  ['ky-l2', 'kaoyan', '科研', 'Scientists have long debated the ethical implications of genetic engineering.', '科学家们长期争论基因工程的伦理影响。'],
  ['ky-l3', 'kaoyan', '经济', 'Globalization has brought both opportunities and challenges to developing countries.', '全球化给发展中国家带来了机遇与挑战。'],
  ['ky-l4', 'kaoyan', '健康', 'The study suggests that regular exercise can significantly improve mental health.', '研究表明规律运动能显著改善心理健康。'],
  ['ky-l5', 'kaoyan', '环保', 'Consumers are increasingly aware of the environmental cost of their choices.', '消费者越来越意识到自身选择的环保代价。'],
  ['ky-l6', 'kaoyan', '社会', 'It is essential to strike a balance between economic growth and environmental protection.', '在经济增长与环境保护之间取得平衡至关重要。'],
  ['tf-l1', 'toefl', '校园通知', 'The campus library will extend its opening hours during the final examination period.', '期末考试期间，校园图书馆将延长开放时间。'],
  ['tf-l2', 'toefl', '课堂讨论', 'Students are encouraged to compare different explanations before drawing a conclusion.', '学生应在得出结论之前比较不同的解释。'],
  ['tf-l3', 'toefl', '生物讲座', 'Some desert plants store water in their stems to survive long periods without rain.', '一些沙漠植物在茎中储水，以度过长期无雨的时期。'],
  ['tf-l4', 'toefl', '学习安排', 'You can discuss your research proposal with the professor during office hours.', '你可以在答疑时间和教授讨论研究计划。'],
  ['tf-l5', 'toefl', '环境科学', 'Wetlands provide shelter for wildlife and help remove pollutants from water.', '湿地为野生动物提供栖息地，并帮助清除水中的污染物。'],
  ['tf-l6', 'toefl', '历史讲座', 'New evidence can change the way historians understand a familiar event.', '新的证据可以改变历史学家对熟悉事件的理解。'],
  ['ie-l1', 'ielts', '日常预约', 'I would like to book a single room for three nights, starting next Friday.', '我想从下周五开始预订三晚单人间。'],
  ['ie-l2', 'ielts', '交通出行', 'The train to the city centre leaves from platform four every twenty minutes.', '开往市中心的列车每二十分钟从四号站台发车。'],
  ['ie-l3', 'ielts', '校园导览', 'The student support centre is opposite the main entrance to the science building.', '学生支持中心位于科学楼正门对面。'],
  ['ie-l4', 'ielts', '课程讨论', 'Our group decided to collect survey data before preparing the final presentation.', '我们小组决定在准备最终展示之前收集问卷数据。'],
  ['ie-l5', 'ielts', '社会讲座', 'Access to public green spaces can improve physical health and strengthen community connections.', '公共绿地的可及性可以改善身体健康并加强社区联系。'],
  ['ie-l6', 'ielts', '城市规划', 'A reliable transport network makes it easier for residents to reach schools and workplaces.', '可靠的交通网络使居民更容易到达学校和工作场所。'],
]

export function seedListening() {
  initDb()
  // Add missing built-ins in existing installations as well as fresh databases.
  const stmt = db.prepare('INSERT INTO listening_items (id, exam, title, en, zh, ord) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
  LISTENING.forEach((r, i) => stmt.run(r[0], r[1], r[2], r[3], r[4], i))
  return { count: LISTENING.length }
}

export function seedWords({ force = false } = {}) {
  initDb()
  if (!force && wordsCount() > 0) return { skipped: true, count: wordsCount() }
  const rows = buildWords()
  if (force) db.exec('DELETE FROM words')
  const stmt = db.prepare(`INSERT INTO words
    (id, word, phonetic, pos, meaning, exam, kind, difficulty, freq, sets, exam_hits, type, source_table, related, tags)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  db.exec('BEGIN')
  try {
    for (const r of rows) {
      stmt.run(r.id, r.word, r.phonetic, r.pos, r.meaning, r.exam, r.kind, r.difficulty,
        r.freq, r.sets, r.exam_hits, r.type, r.source_table, r.related, r.tags)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { count: rows.length }
}

export function seedPrompts() {
  initDb()
  const stmt = db.prepare(`INSERT INTO writing_prompts (id, exam, level, chinese, reference, hint) VALUES (?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET exam=EXCLUDED.exam, level=EXCLUDED.level, chinese=EXCLUDED.chinese, reference=EXCLUDED.reference, hint=EXCLUDED.hint`)
  for (const p of PROMPTS) stmt.run(p.id, p.exam, p.level, p.chinese, p.reference, p.hint)
  return { count: PROMPTS.length }
}

export function ensureSeed() {
  initDb()
  const w = seedWords()
  const p = seedPrompts()
  const l = seedListening()
  const a = ensureAdmin()
  const s = seedSiteContent()
  const m = seedMock()
  const g = seedGrammar()
  const e2c = seedE2C()
  const wm = seedWordMeta()
  const kb = seedKb()
  const grp = seedGroups()
  const pk = seedPacks()
  const ds = seedDatasets()
  const mc = seedMobileCatalog()
  return { words: w, prompts: p, listening: l, admin: a, site: s, mock: m, grammar: g, e2c: e2c, wordMeta: wm, kb: kb, groups: grp, packs: pk, datasets: ds, mobileCatalog: mc }
}

const E2C_PROMPTS = [
  { id: 'e2c-ky-1', exam: 'kaoyan', level: 'sentence', source: 'It is not uncommon for scholars to disagree about the interpretation of historical evidence.', reference: '学者们对历史证据的解读存在分歧，这并不罕见。', hint: '注意形式主语 It is not uncommon for... to... 的译法。' },
  { id: 'e2c-ky-2', exam: 'kaoyan', level: 'sentence', source: 'The extent to which technology shapes our habits is often underestimated.', reference: '技术塑造我们习惯的程度往往被低估。', hint: 'to which 引导定语从句修饰 extent，可译为“程度”。' },
  { id: 'e2c-ky-3', exam: 'kaoyan', level: 'paragraph', source: 'Rather than treating failure as a final verdict, successful people tend to regard it as feedback that guides adjustment.', reference: '成功者往往并不把失败当作最终结论，而是将其视为指导调整的反馈。', hint: 'Rather than 表取舍；that 引导定语从句修饰 feedback。' },
  { id: 'e2c-ky-4', exam: 'kaoyan', level: 'sentence', source: 'What matters is not how fast you read but how well you understand what you read.', reference: '重要的不在于你读得多快，而在于你对所读内容理解得多好。', hint: 'What matters 主语从句；not...but... 并列。' },
  { id: 'e2c-c6-1', exam: 'cet6', level: 'sentence', source: 'Although the plan seemed practical at first, it proved difficult to carry out.', reference: '尽管该计划起初看似可行，但事实证明难以实施。', hint: 'Although 让步；prove + adj. 表“结果是”。' },
  { id: 'e2c-c6-2', exam: 'cet6', level: 'sentence', source: 'People who are open to new ideas are more likely to adapt to rapid change.', reference: '乐于接受新观念的人更有可能适应快速变化。', hint: 'who 引导定语从句；be likely to 表可能性。' },
  { id: 'e2c-c4-1', exam: 'cet4', level: 'sentence', source: 'Learning to manage your time is as important as learning new knowledge.', reference: '学会管理时间和学习新知识同样重要。', hint: 'as...as 同级比较。' },
  { id: 'e2c-c4-2', exam: 'cet4', level: 'sentence', source: 'The more you practice, the more confident you will become.', reference: '你练习得越多，就会越自信。', hint: 'the more..., the more... 结构。' },
]

export function seedE2C() {
  initDb()
  const stmt = db.prepare(`INSERT INTO translation_prompts (id, exam, level, source_text, reference, hint)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET exam=EXCLUDED.exam, level=EXCLUDED.level, source_text=EXCLUDED.source_text, reference=EXCLUDED.reference, hint=EXCLUDED.hint`)
  E2C_PROMPTS.forEach((p) => stmt.run(p.id, p.exam, p.level, p.source, p.reference, p.hint))
  return { count: E2C_PROMPTS.length }
}

export function seedWordMeta() {  initDb()
  const n = Number(db.prepare('SELECT COUNT(*) c FROM word_meta').get().c)
  if (n > 0) return { skipped: true, count: n }
  let data
  try { data = JSON.parse(readFileSync(new URL('../data/word_meta.json', import.meta.url), 'utf8')) } catch (e) { return { skipped: true, error: String(e.message || e) } }
  const rows = db.prepare('SELECT id, word FROM words').all()
  const byWord = new Map(rows.map((r) => [String(r.word || '').toLowerCase(), r.id]))
  const stmt = db.prepare(`INSERT INTO word_meta (word_id, phonetic_uk, phonetic_us, senses_json, examples_json, collocations_json, family_json, tip, cefr, topic)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT (word_id) DO UPDATE SET phonetic_uk=EXCLUDED.phonetic_uk, phonetic_us=EXCLUDED.phonetic_us, senses_json=EXCLUDED.senses_json, examples_json=EXCLUDED.examples_json, collocations_json=EXCLUDED.collocations_json, family_json=EXCLUDED.family_json, tip=EXCLUDED.tip, cefr=EXCLUDED.cefr, topic=EXCLUDED.topic`)
  let c = 0
  for (const [wkey, m] of Object.entries(data)) {
    const wid = byWord.get(String(wkey).toLowerCase())
    if (!wid) continue
    stmt.run(wid, m.uk || '', m.us || '', JSON.stringify(m.senses || []), JSON.stringify(m.ex || []), JSON.stringify(m.col || []), JSON.stringify(m.fam || []), m.tip || '', m.cefr || '', m.topic || '')
    c++
  }
  return { count: c }
}

export function seedGrammar() {
  initDb()
  const ins = db.prepare(`INSERT INTO grammar_nodes (id, name, category, level, summary, content, examples_json, tags, sort)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, category=EXCLUDED.category, level=EXCLUDED.level,
      summary=EXCLUDED.summary, content=EXCLUDED.content, examples_json=EXCLUDED.examples_json, tags=EXCLUDED.tags, sort=EXCLUDED.sort`)
  GRAMMAR.forEach((g, i) => ins.run(g.id, g.name, g.category, g.level, g.summary, g.content, JSON.stringify(g.examples || []), JSON.stringify(g.tags || []), g.sort || i))
  db.exec('DELETE FROM grammar_edges')
  const ie = db.prepare('INSERT INTO grammar_edges (child_id, parent_id, relation) VALUES (?,?,?)')
  GRAMMAR.forEach((g) => (g.prereq || []).forEach((p) => ie.run(g.id, p, 'prereq')))
  // 专项练习题
  const iq = db.prepare(`INSERT INTO grammar_questions (id, node_id, stem, options_json, answer, analysis, level)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET node_id=EXCLUDED.node_id, stem=EXCLUDED.stem, options_json=EXCLUDED.options_json, answer=EXCLUDED.answer, analysis=EXCLUDED.analysis, level=EXCLUDED.level`)
  GRAMMAR_QUESTIONS.forEach((q) => iq.run(q.id, q.node, q.stem, JSON.stringify(q.options), q.answer, q.analysis, q.level || ''))
  return { nodes: GRAMMAR.length, questions: GRAMMAR_QUESTIONS.length }
}

// ---- 模考题库（原创阅读素材，规避真题版权） ----
const MOCK_READING = {
  cet4: {
    title: 'The Habit of Lifelong Reading',
    passage: 'Many people believe that reading is only useful during school years. In fact, reading is a habit that can change a person for a lifetime. When we read, we meet new ideas and different ways of thinking. A student who reads widely often finds it easier to write clear essays, because good writing grows out of good input. Reading also helps us relax after a busy day. Some people prefer paper books, while others like reading on a phone or a tablet. The form does not matter much; what matters is that we keep reading a little every day. Ten minutes before sleep is enough to build the habit. Over a year, those short minutes add up to many books and a richer mind.',
    questions: [
      { stem: 'According to the passage, reading is useful ______.', options: ['only during school years', 'for a whole lifetime', 'only for exams', 'only for young people'], answer: 1, analysis: '首句指出很多人误以为只在学校有用，实际上是一生的习惯。' },
      { stem: 'Why do students who read widely write better?', options: ['Because they buy more books', 'Because good writing grows out of good input', 'Because they sleep less', 'Because they use phones'], answer: 1, analysis: '文中提到 good writing grows out of good input。' },
      { stem: 'What does the writer say about the form of reading?', options: ['Paper books are the only choice', 'Phones must be avoided', 'The form does not matter much', 'Tablets are harmful'], answer: 2, analysis: 'The form does not matter much. ' },
      { stem: 'How much time does the writer suggest each day?', options: ['Ten minutes before sleep', 'One hour', 'Half a day', 'No time'], answer: 0, analysis: '文中提到 Ten minutes before sleep is enough。' },
      { stem: 'What is the main idea of the passage?', options: ['Reading is boring', 'Building a daily reading habit benefits you for life', 'Only paper books are useful', 'Students should not read at night'], answer: 1, analysis: '主旨是养成每日阅读习惯终身受益。' },
    ],
  },
  cet6: {
    title: 'Technology and the Way We Talk',
    passage: 'Technology has changed not only how we work but also how we talk to each other. A few decades ago, a letter might take days to arrive; today a message reaches the other side of the world in a second. This speed brings clear benefits, yet it also creates new problems. Because replies are expected quickly, people often feel pressure to stay online. Face-to-face conversation, with its pauses and gestures, is being replaced in part by short texts that leave little room for emotion. Researchers warn that this shift may weaken our ability to read others\u2019 feelings. Still, technology itself is neither good nor bad; it is how we use it that matters. If we set clear boundaries and make time for real conversation, we can enjoy the convenience without losing the warmth of human contact.',
    questions: [
      { stem: 'What is one benefit of modern messaging mentioned in the passage?', options: ['It is cheaper than paper', 'Messages reach the world in a second', 'It improves handwriting', 'It replaces all conversation'], answer: 1, analysis: '文中提到 a message reaches the other side of the world in a second。' },
      { stem: 'Why do people feel pressure according to the writer?', options: ['Because letters are slow', 'Because quick replies are expected', 'Because phones are expensive', 'Because writing is hard'], answer: 1, analysis: 'Because replies are expected quickly, people often feel pressure。' },
      { stem: 'What may be weakened by short texts?', options: ['Our ability to read others\u2019 feelings', 'Our eyesight', 'Our memory of words', 'Our handwriting'], answer: 0, analysis: 'may weaken our ability to read others\u2019 feelings。' },
      { stem: 'What is the writer\u2019s attitude toward technology?', options: ['Completely negative', 'Balanced: it depends on how we use it', 'Completely positive', 'Uninterested'], answer: 1, analysis: 'it is how we use it that matters 体现辩证态度。' },
      { stem: 'What does the writer suggest at the end?', options: ['Stop using phones', 'Set boundaries and make time for real talk', 'Write more letters', 'Avoid all messages'], answer: 1, analysis: '最后建议 set clear boundaries and make time for real conversation。' },
    ],
  },
  kaoyan: {
    title: 'Artificial Intelligence and Human Judgment',
    passage: 'Artificial intelligence is increasingly used to make decisions that were once left to people, from recommending films to screening job applications. Supporters argue that algorithms can process far more information than humans and reduce obvious mistakes. Critics, however, point out that a model is only as fair as the data it learns from. If the historical data contain hidden prejudice, the system may repeat and even amplify it, while appearing neutral and objective. This raises a serious question: when an automated system makes a harmful choice, who should be held responsible? Some scholars propose that humans must remain in the loop for high-stakes decisions, using AI as an assistant rather than a replacement. Others insist that transparency, not simply human oversight, is the key, because people cannot correct what they cannot understand. The debate suggests that the real challenge is not technical but ethical and institutional.',
    questions: [
      { stem: 'What do supporters say about algorithms?', options: ['They are always fair', 'They can process more information and reduce obvious mistakes', 'They are cheaper than people', 'They never fail'], answer: 1, analysis: '支持者认为算法能处理更多信息、减少明显错误。' },
      { stem: 'What is the critics\u2019 main concern?', options: ['Algorithms are too slow', 'Models may repeat hidden prejudice in the data', 'Algorithms cost too much', 'People dislike technology'], answer: 1, analysis: 'critics 指出模型会重复甚至放大数据中的偏见。' },
      { stem: 'What question does the passage raise about automated decisions?', options: ['Who should be responsible', 'How fast they are', 'How much they cost', 'Who built them'], answer: 0, analysis: 'who should be held responsible 是关键问题。' },
      { stem: 'What do some scholars propose for high-stakes decisions?', options: ['Remove humans entirely', 'Keep humans in the loop', 'Use only paper records', 'Ban artificial intelligence'], answer: 1, analysis: 'humans must remain in the loop。' },
      { stem: 'What is the real challenge according to the passage?', options: ['Technical', 'Ethical and institutional', 'Financial', 'Linguistic'], answer: 1, analysis: '最后一句 the real challenge is not technical but ethical and institutional。' },
    ],
  },
  toefl: {
    title: 'Urban Green Spaces',
    passage: 'As cities grow denser, urban green spaces have become more than decoration. Parks, rooftop gardens and tree-lined streets help lower temperatures, absorb rainwater and filter dust, reducing the burden on urban infrastructure. Beyond the physical benefits, access to greenery is linked to better mental health: studies report lower stress and improved concentration among residents who live near parks. Yet green spaces are not equally distributed. Wealthier districts often enjoy abundant parks, while poorer neighborhoods may have few safe outdoor areas. Planners increasingly argue that green space should be treated as basic infrastructure rather than a luxury. Doing so requires long-term funding and careful design, but the social and environmental returns can be substantial.',
    questions: [
      { stem: 'According to the passage, urban green spaces can help ______.', options: ['increase traffic', 'lower temperatures and absorb rainwater', 'raise housing prices only', 'replace public transport'], answer: 1, analysis: '文中 lower temperatures, absorb rainwater and filter dust。' },
      { stem: 'What mental benefit is mentioned?', options: ['Higher income', 'Lower stress and improved concentration', 'Faster reading', 'Better eyesight'], answer: 1, analysis: 'lower stress and improved concentration。' },
      { stem: 'What problem does the passage point out?', options: ['Green spaces are too cheap', 'Green spaces are not equally distributed', 'Too many parks', 'People dislike parks'], answer: 1, analysis: 'green spaces are not equally distributed。' },
      { stem: 'What do planners argue?', options: ['Green space is a luxury', 'Green space should be treated as basic infrastructure', 'Parks should be removed', 'Only rich districts need parks'], answer: 1, analysis: 'green space should be treated as basic infrastructure。' },
      { stem: 'What is needed to treat green space as infrastructure?', options: ['Less funding', 'Long-term funding and careful design', 'Fewer trees', 'More cars'], answer: 1, analysis: 'requires long-term funding and careful design。' },
    ],
  },
  ielts: {
    title: 'The Rise of Remote Work',
    passage: 'Remote work, once a rare arrangement, has become common in many industries. Supporters emphasize its flexibility: employees save commuting time, and companies can hire talent from anywhere. This can reduce costs and broaden the pool of candidates. However, remote work also brings challenges. Without face-to-face contact, team communication may become less spontaneous, and new employees can feel isolated. Managers must therefore develop new ways to build trust and culture at a distance. Some organizations adopt a hybrid model, combining office days with remote work, to balance flexibility and collaboration. The debate suggests that remote work is not simply good or bad; its success depends on clear communication, appropriate tools and a supportive management style.',
    questions: [
      { stem: 'What advantage of remote work is mentioned?', options: ['Longer commuting', 'Saving commuting time', 'Fewer employees', 'Higher office rent'], answer: 1, analysis: 'employees save commuting time。' },
      { stem: 'What challenge does remote work bring to new employees?', options: ['Higher salary', 'Feeling isolated', 'More travel', 'Shorter hours'], answer: 1, analysis: 'new employees can feel isolated。' },
      { stem: 'What model do some organizations adopt?', options: ['Only remote', 'Only office', 'A hybrid model', 'No meetings'], answer: 2, analysis: 'a hybrid model。' },
      { stem: 'What must managers develop?', options: ['New ways to build trust and culture', 'Stricter rules', 'Bigger offices', 'Longer hours'], answer: 0, analysis: 'new ways to build trust and culture at a distance。' },
      { stem: 'What does the passage conclude about remote work?', options: ['It is always good', 'It is always bad', 'Its success depends on communication and management', 'It should be banned'], answer: 2, analysis: 'its success depends on clear communication, appropriate tools and a supportive management style。' },
    ],
  },
}

function seedMock() {
  const papers = [
    ['cet4', '大学英语四级 全真模拟卷（一）', 'CET-4', 60],
    ['cet6', '大学英语六级 全真模拟卷（一）', 'CET-6', 70],
    ['kaoyan', '考研英语 全真模拟卷（一）', '考研', 80],
    ['toefl', 'TOEFL 全真模拟卷（一）', 'TOEFL', 90],
    ['ielts', 'IELTS 全真模拟卷（一）', 'IELTS', 90],
  ]
  // toefl/ielts 无独立词表，借用六级/考研词库出词汇题
  const VOCAB_SRC = { toefl: 'cet6', ielts: 'kaoyan' }
  const insPaper = db.prepare('INSERT INTO mock_papers (id, exam, title, level, duration_min, intro, writing_prompt, writing_reference, reading_passage, total_points) VALUES (?,?,?,?,?,?,?,?,?,100)')
  const insQ = db.prepare('INSERT INTO mock_questions (id, paper_id, section, ord, type, stem, options_json, answer, analysis, points) VALUES (?,?,?,?,?,?,?,?,?,?)')
  let created = 0, updated = 0
  for (const [exam, title, level, dur] of papers) {
    const pid = `mock-${exam}-1`
    const rd = MOCK_READING[exam]
    const exists = db.prepare('SELECT id FROM mock_papers WHERE id=?').get(pid)
    if (exists) {
      if (rd) db.prepare('UPDATE mock_papers SET reading_passage=? WHERE id=?').run(rd.passage, pid)
      updated++
      continue
    }
    const wp = db.prepare("SELECT * FROM writing_prompts WHERE exam=? ORDER BY (level='essay') DESC LIMIT 1").get(exam)
    insPaper.run(pid, exam, title, level, dur,
      '本卷为平台原创模拟试卷，含词汇、阅读与写作三部分，用于能力诊断与分数预测（非官方真题）。',
      wp?.chinese || '', wp?.reference || '', rd?.passage || '')
    const vq = buildVocabQuestions(VOCAB_SRC[exam] || exam, 10)
    vq.forEach((q, i) => insQ.run(`${pid}-v${i}`, pid, 'vocab', i, 'vocab', q.stem, JSON.stringify(q.options), q.answer, q.analysis, 4))
    if (rd) rd.questions.forEach((q, i) => insQ.run(`${pid}-r${i}`, pid, 'reading', i, 'reading', q.stem, JSON.stringify(q.options), q.answer, q.analysis, 8))
    insQ.run(`${pid}-w0`, pid, 'writing', 0, 'writing', wp?.chinese || '写一篇短文', '[]', null, '', 20)
    created++
  }
  return { created, updated, papers: created }
}

export function ensureAdmin() {
  const email = 'admin@bft.com'
  const exists = db.prepare('SELECT id FROM users WHERE email=?').get(email)
  if (exists) {
    db.prepare("UPDATE users SET role='admin' WHERE id=?").run(exists.id)
    return { exists: true }
  }
  const hash = bcrypt.hashSync('admin123456', 10)
  db.prepare("INSERT INTO users (email, password_hash, nickname, email_verified, role, onboarded) VALUES (?,?,?,1,'admin',1)")
    .run(email, hash, '平台管理员')
  return { created: true }
}

const SITE_SEED = [
  { slot: 'announcement', title: '新用户福利', content: '注册即送免费体验额度，完成每日打卡还能赚积分兑换 AI 加量包。', link: '/login', sort: 1 },
  { slot: 'entry', title: '词连句', content: '词 → 短语 → 句子 → 段落，AI 逐步反馈。', link: '/word-sentence', sort: 1 },
  { slot: 'entry', title: 'AI 写作批改', content: '先写后对照，逐句批注 + 四维评分。', link: '/writing', sort: 2 },
  { slot: 'entry', title: 'AI 口语陪练', content: '模拟雅思考官，多轮对练并给出反馈。', link: '/speaking', sort: 3 },
]

export function seedSiteContent() {
  const n = db.prepare('SELECT COUNT(*) c FROM site_content').get().c
  if (n > 0) return { skipped: true, count: n }
  const stmt = db.prepare('INSERT INTO site_content (slot, title, content, link, sort) VALUES (?,?,?,?,?)')
  for (const s of SITE_SEED) stmt.run(s.slot, s.title, s.content, s.link, s.sort)
  return { count: SITE_SEED.length }
}

const KB_SEED = [
  { id: 'kb-vocab', category: '词汇', question: '单词总是记不住怎么办？', answer: '不要孤立背单词：先记 1 个真题/权威例句，再用它造 1 个句子（词连句），配合 SM-2 间隔复习（今天-明天-3天-7天）。每天 20 个比一次背 100 个更有效。', keywords: '单词,记不住,背单词,记忆,遗忘' },
  { id: 'kb-writing', category: '写作', question: '写作怎么提分？', answer: '先自己写，再用 AI 批改对照参考译文，逐句找差距；把好用的搭配与句型记进个人语料库；考研写作关注四档评分，优先解决切题与结构，再打磨词汇与语法。', keywords: '写作,作文,提分,批改,翻译' },
  { id: 'kb-speaking', category: '口语', question: '口语发音不标准怎么练？', answer: '每天跟读 3 分钟：先听（可选英/美/澳音），再模仿语调与连读，最后用跟读评分检查准确度；先求流利再求准确，录音回听效果最好。', keywords: '口语,发音,跟读,语调,连读' },
  { id: 'kb-listening', category: '听力', question: '听力听不懂怎么办？', answer: '精听 + 跟读：第一遍抓主旨，第二遍听细节并做笔记，第三遍跟读模仿。可切换英/美/澳口音与 0.75–1.2 倍速，逐步适应真实语速。', keywords: '听力,听不懂,精听,速记,口音' },
  { id: 'kb-kaoyan', category: '考研', question: '考研长难句怎么突破？', answer: '先找主谓宾主干，再剥离定语从句/状语/插入语，最后还原非谓语。配合「语法知识图谱」的长难句节点与英译汉批改，逐句对照参考译文。', keywords: '考研,长难句,语法,翻译,阅读' },
  { id: 'kb-grammar', category: '语法', question: '时态和从句总是搞混？', answer: '先建立框架：时态看「时间+体貌」，从句看「引导词+成分」。去语法图谱按「前置→进阶」顺序学习，每个节点做完专项练习，错题会自动进错题本。', keywords: '语法,时态,从句,虚拟,倒装' },
  { id: 'kb-sentence', category: '词连句', question: '词连句怎么用？', answer: '词 → 短语 → 句子 → 段落逐步输出，AI 会逐步反馈。建议用当天新学的词造句，系统会把你的输出沉淀到「个人语料库」。', keywords: '词连句,造句,输出,语料' },
  { id: 'kb-wrong', category: '错题', question: '错题本怎么复习？', answer: '模考/测评/语法练习的错题会自动按知识点归类；建议对超 3 天未复习的错题进行「重测」，答对会自动标记掌握，并按艾宾浩斯节奏安排下次复习。', keywords: '错题,错题本,重测,复习,知识点' },
  { id: 'kb-mock', category: '模考', question: '模考和分数预测怎么用？', answer: '模考含词汇/阅读/写作三部分并自动判分；分数预测综合词汇、模考与写作三项给出目标达成度与短板建议。建议每周 1 次全真限时模考。', keywords: '模考,预测,分数,真题,限时' },
  { id: 'kb-score', category: '评分', question: 'AI 批改的档位/分数可信吗？', answer: '批改按官方维度（如考研四档：16–20/11–15/6–10/0–5）给出档位与差距，并提供逐句批注与升档建议；AI 与规则双通道，最终以持续练习趋势为准。', keywords: '评分,档位,四档,可信,分数' },
  { id: 'kb-plan', category: '规划', question: '如何制定学习计划？', answer: '在「学习规划」生成一周计划，系统会结合目标考试、词汇掌握与写作水平安排每日 30–60 分钟任务；也可把个性化推荐一键写入计划。', keywords: '计划,规划,时间,安排,任务' },
  { id: 'kb-accent', category: '听力', question: '英音、美音、澳音怎么选？', answer: '按目标选择：雅思偏英音、托福偏美音、考研以英音为主；建议主听一种、泛听多种，避免只适应单一发音。', keywords: '口音,英音,美音,澳音,发音' },
  { id: 'kb-member', category: '平台', question: '额度和积分怎么算？', answer: '各功能有免费月度额度，超出后可用积分兑换；完成每日任务、打卡、写作等可获得积分。会员可提升额度。', keywords: '额度,积分,会员,兑换,次数' },
  { id: 'kb-etoc', category: '翻译', question: '英译汉怎么练？', answer: '在「英译汉」选择题目，先不看参考译文独立翻译，提交后系统区分【理解偏差】与【表达问题】、定位语法难点，并按考研 10 分制四档评档。', keywords: '英译汉,翻译,理解偏差,表达,考研' },
]

export function seedKb() {
  initDb()
  const stmt = db.prepare(`INSERT INTO kb_articles (id, category, question, answer, keywords, sort) VALUES (?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET category=EXCLUDED.category, question=EXCLUDED.question, answer=EXCLUDED.answer, keywords=EXCLUDED.keywords, sort=EXCLUDED.sort`)
  KB_SEED.forEach((k, i) => stmt.run(k.id, k.category, k.question, k.answer, k.keywords, i))
  return { count: KB_SEED.length }
}

const GROUP_SEED = [
  { id: 'grp-cet', name: '四六级冲刺小组', goal: '每天 30 分钟，425+ 一起上岸', sort: 1 },
  { id: 'grp-kaoyan', name: '考研英语小组', goal: '长难句 + 翻译 + 写作，冲刺 75+', sort: 2 },
  { id: 'grp-abroad', name: '托福雅思留学组', goal: '口语写作双练，90+ / 6.5+', sort: 3 },
]

export function seedGroups() {
  initDb()
  const stmt = db.prepare(`INSERT INTO study_groups (id, name, goal, sort) VALUES (?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, goal=EXCLUDED.goal, sort=EXCLUDED.sort`)
  GROUP_SEED.forEach((g) => stmt.run(g.id, g.name, g.goal, g.sort))
  return { count: GROUP_SEED.length }
}

export function seedPacks() {
  initDb()
  const ip = db.prepare(`INSERT INTO industry_packs (id, name, description, category, sort) VALUES (?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, category=EXCLUDED.category, sort=EXCLUDED.sort`)
  PACKS.forEach((p, i) => ip.run(p.id, p.name, p.description, p.category, i))
  db.exec('DELETE FROM industry_words')
  const iw = db.prepare('INSERT INTO industry_words (id, pack_id, word, pos, meaning, example, sort) VALUES (?,?,?,?,?,?,?)')
  let total = 0
  PACKS.forEach((p) => p.words.forEach((w, j) => { iw.run(`${p.id}-${j}`, p.id, w[0], w[1], w[2], w[3], j); total++ }))
  return { packs: PACKS.length, words: total }
}

export function seedDatasets() {
  initDb()
  db.prepare("INSERT INTO word_datasets (id, name, filename, format, exam, word_count, note) VALUES ('ds-system','内置词库（系统）','内置','system','',0,'平台内置词表（不可删除）') ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name").run()
  db.prepare("UPDATE words SET dataset_id='ds-system' WHERE dataset_id IS NULL").run()
  const c = Number(db.prepare("SELECT COUNT(*) c FROM words WHERE dataset_id='ds-system'").get().c)
  db.prepare("UPDATE word_datasets SET word_count=? WHERE id='ds-system'").run(c)
  return { system: c }
}

export function seedMobileCatalog() {
  initDb()
  db.prepare('INSERT INTO mobile_catalog_state (singleton, epoch) VALUES (TRUE, 1) ON CONFLICT (singleton) DO NOTHING').run()
  db.prepare('INSERT INTO mobile_catalog_word_ids (word_id) SELECT id FROM words ON CONFLICT (word_id) DO NOTHING').run()
  const epoch = Number(db.prepare('SELECT epoch FROM mobile_catalog_state WHERE singleton=TRUE').get().epoch)
  const ids = Number(db.prepare('SELECT COUNT(*) c FROM mobile_catalog_word_ids').get().c)
  return { epoch, ids }
}
