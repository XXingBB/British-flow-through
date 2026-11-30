import fs from 'node:fs'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import config from './config.js'
import { db, initDb, wordsCount } from './db.js'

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
]

export function seedListening() {
  initDb()
  const n = db.prepare('SELECT COUNT(*) c FROM listening_items').get().c
  if (n > 0) return { skipped: true, count: n }
  const stmt = db.prepare('INSERT OR REPLACE INTO listening_items (id, exam, title, en, zh, ord) VALUES (?,?,?,?,?,?)')
  LISTENING.forEach((r, i) => stmt.run(r[0], r[1], r[2], r[3], r[4], i))
  return { count: LISTENING.length }
}

export function seedWords({ force = false } = {}) {
  initDb()
  if (!force && wordsCount() > 0) return { skipped: true, count: wordsCount() }
  const rows = buildWords()
  if (force) db.exec('DELETE FROM words')
  const stmt = db.prepare(`INSERT OR REPLACE INTO words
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
  const n = db.prepare('SELECT COUNT(*) c FROM writing_prompts').get().c
  if (n > 0) return { skipped: true, count: n }
  const stmt = db.prepare('INSERT OR REPLACE INTO writing_prompts (id, exam, level, chinese, reference, hint) VALUES (?,?,?,?,?,?)')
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
  return { words: w, prompts: p, listening: l, admin: a, site: s }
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
