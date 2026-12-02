export const EXAMS = ['cet4', 'cet6', 'kaoyan', 'toefl', 'ielts']
const ACCENTS = ['standard', 'british', 'american', 'australian', 'indian']

export function validDate(value) {
  if (value === '') return true
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function validateProfileFields(body, { partial = true } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return '资料格式不正确'
  for (const key of ['nickname', 'examGoal', 'targetScore', 'examDate', 'accent']) {
    if (body[key] !== undefined && body[key] !== null && typeof body[key] !== 'string') return `${key} 必须为文本`
  }
  if (body.examGoal && !EXAMS.includes(body.examGoal)) return '请选择有效的目标考试'
  if (!partial && !EXAMS.includes(body.examGoal)) return '请选择目标考试'
  if (body.examDate != null && !validDate(body.examDate)) return '考试日期格式不正确'
  if (body.accent && !ACCENTS.includes(body.accent)) return '请选择有效的口音'
  if (body.nickname?.length > 100) return '昵称最多100字'
  if (body.targetScore?.length > 100) return '目标分数最多100字'
  return null
}

// Validate before the route's numeric defaults/caps. Zero is valid for an offset
// but an empty page size is not; decimals, arrays, infinity and negative values
// must never be sent to PostgreSQL LIMIT/OFFSET.
export function validatePagination(req, res, next) {
  for (const key of ['limit', 'offset', 'days']) {
    const raw = req.query[key]
    if (raw === undefined) continue
    if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < (key === 'offset' ? 0 : 1)) {
      return res.status(400).json({ error: `${key} 必须为${key === 'offset' ? '非负' : '正'}整数` })
    }
  }
  next()
}

export function positiveDays(value, fallback = 30) {
  if (value !== undefined && typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null
  const days = value === undefined ? fallback : Number(value)
  return Number.isSafeInteger(days) && days > 0 && days <= 3650 ? days : null
}

export function validateWordFields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return '词条格式不正确'
  for (const key of ['id', 'word', 'phonetic', 'pos', 'meaning', 'exam', 'kind', 'difficulty']) {
    if (body[key] != null && typeof body[key] !== 'string') return `${key} 必须为文本`
  }
  if (body.tags != null) {
    let tags = body.tags
    if (typeof tags === 'string') {
      try { tags = JSON.parse(tags) } catch { return '标签必须为有效的JSON数组' }
    }
    if (!Array.isArray(tags) || !tags.every(tag => typeof tag === 'string')) return '标签必须为文本数组'
  }
  return null
}
