import { db } from './db.js'
import { todayStr } from './srs.js'
import { positiveDays } from './validation.js'

const DAILY_CAP = 300

export const MALL = [
  { id: 'agent_pack', name: 'AI 加量包', desc: '今日 AI 调用额外 +5 次', cost: 50, icon: 'sparkles', kind: 'bonus', value: 5 },
  { id: 'avatar_frame', name: '专属头像框', desc: '点亮学习头像装饰', cost: 100, icon: 'user', kind: 'avatar', value: 'gold' },
  { id: 'member_1d', name: '会员体验 1 天', desc: '当天享会员级月度功能额度', cost: 200, icon: 'flame', kind: 'member', value: 1 },
  { id: 'member_3d', name: '会员体验 3 天', desc: '连续 3 天会员级额度', cost: 500, icon: 'target', kind: 'member', value: 3 },
]

export function ensurePoints(userId) {
  db.prepare('INSERT INTO user_points (user_id, balance, total_earned) VALUES (?,0,0) ON CONFLICT (user_id) DO NOTHING').run(userId)
}

export function getPoints(userId) {
  ensurePoints(userId)
  const r = db.prepare('SELECT balance, total_earned FROM user_points WHERE user_id=?').get(userId)
  return { balance: r.balance, totalEarned: r.total_earned }
}

function dailySum(userId, date) {
  return db.prepare('SELECT COALESCE(SUM(points),0) s FROM point_logs WHERE user_id=? AND date=? AND points>0').get(userId, date).s
}
function dailyCount(userId, action, date) {
  return db.prepare('SELECT COUNT(*) c FROM point_logs WHERE user_id=? AND action=? AND date=?').get(userId, action, date).c
}

/**
 * 加分（带每日总量封顶 + 单行为封顶/次数限制）
 */
export function addPoints(userId, { action, points, note = '', maxPerDay = null, maxTimesPerDay = null }) {
  return db.transaction(() => {
  ensurePoints(userId)
  db.prepare('SELECT user_id FROM user_points WHERE user_id=? FOR UPDATE').get(userId)
  const date = todayStr()
  if (dailySum(userId, date) >= DAILY_CAP) return 0
  if (maxTimesPerDay != null && dailyCount(userId, action, date) >= maxTimesPerDay) return 0
  let award = points
  if (maxPerDay != null) {
    const got = db.prepare('SELECT COALESCE(SUM(points),0) s FROM point_logs WHERE user_id=? AND action=? AND date=?').get(userId, action, date).s
    if (got >= maxPerDay) return 0
    award = Math.min(points, maxPerDay - got)
  }
  const remainCap = DAILY_CAP - dailySum(userId, date)
  award = Math.min(award, remainCap)
  if (award <= 0) return 0
  ensurePoints(userId)
  db.prepare('UPDATE user_points SET balance = balance + ?, total_earned = total_earned + ? WHERE user_id=?').run(award, award, userId)
  db.prepare('INSERT INTO point_logs (user_id, action, points, note, date) VALUES (?,?,?,?,?)').run(userId, action, award, note || action, date)
  return award
  })
}

export function spendPoints(userId, cost, note) {
  if (!Number.isSafeInteger(cost) || cost <= 0) throw new TypeError('积分消耗必须为正整数')
  return db.transaction(() => {
    ensurePoints(userId)
    const spent = db.prepare('UPDATE user_points SET balance = balance - ? WHERE user_id=? AND balance >= ?').run(cost, userId, cost)
    if (!spent.changes) return null
    db.prepare('INSERT INTO point_logs (user_id, action, points, note, date) VALUES (?,?,?,?,?)').run(userId, 'redeem', -cost, note || '兑换', todayStr())
    return getPoints(userId)
  })
}

export function checkin(userId) {
  const today = todayStr()
  const row = db.prepare('SELECT * FROM checkins WHERE user_id=? AND date=?').get(userId, today)
  if (row) return { already: true, streak: row.streak, awarded: 0 }
  const y = new Date(); y.setDate(y.getDate() - 1)
  const yStr = todayStr(y)
  const prev = db.prepare('SELECT * FROM checkins WHERE user_id=? AND date=?').get(userId, yStr)
  const streak = prev ? prev.streak + 1 : 1
  db.prepare('INSERT INTO checkins (user_id, date, streak) VALUES (?,?,?)').run(userId, today, streak)
  let awarded = addPoints(userId, { action: 'checkin', points: 5, note: `每日打卡（连续${streak}天）` })
  if (streak === 7) awarded += addPoints(userId, { action: 'streak7', points: 50, note: '连续打卡 7 天' })
  if (streak > 0 && streak % 30 === 0) awarded += addPoints(userId, { action: 'streak30', points: 200, note: '连续打卡 30 天' })
  return { already: false, streak, awarded }
}

export function streakInfo(userId) {
  const today = todayStr()
  const todayRow = db.prepare('SELECT * FROM checkins WHERE user_id=? AND date=?').get(userId, today)
  let streak = 0
  if (todayRow) streak = todayRow.streak
  else {
    const y = new Date(); y.setDate(y.getDate() - 1)
    const prev = db.prepare('SELECT * FROM checkins WHERE user_id=? AND date=?').get(userId, todayStr(y))
    if (prev) streak = prev.streak
  }
  const set = new Set(db.prepare('SELECT date FROM checkins WHERE user_id=?').all(userId).map((r) => r.date))
  const last30 = []
  for (let i = 29; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i)
    const ds = todayStr(d)
    last30.push({ date: ds, done: set.has(ds) })
  }
  return { todayDone: !!todayRow, streak, last30 }
}

export function getMembership(userId) {
  const r = db.prepare('SELECT * FROM memberships WHERE user_id=?').get(userId)
  if (!r) return { tier: 'free', expiresAt: null, avatar: null }
  const active = r.tier === 'member' && r.expires_at && new Date(r.expires_at) > new Date()
  return { tier: active ? 'member' : 'free', expiresAt: r.expires_at, avatar: r.avatar }
}

export function upgradeMembership(userId, days = 30) {
  days = positiveDays(days)
  if (days == null) throw Object.assign(new Error('会员天数必须为1至3650的整数'), { status: 400 })
  const cur = db.prepare('SELECT * FROM memberships WHERE user_id=?').get(userId)
  const now = new Date()
  let base = now
  if (cur && cur.expires_at && new Date(cur.expires_at) > now) base = new Date(cur.expires_at)
  const exp = new Date(base.getTime() + days * 86400000).toISOString()
  if (cur) db.prepare('UPDATE memberships SET tier=?, expires_at=? WHERE user_id=?').run('member', exp, userId)
  else db.prepare('INSERT INTO memberships (user_id, tier, expires_at) VALUES (?,?,?)').run(userId, 'member', exp)
  return getMembership(userId)
}

export function setAvatar(userId, avatar) {
  const cur = db.prepare('SELECT * FROM memberships WHERE user_id=?').get(userId)
  if (cur) db.prepare('UPDATE memberships SET avatar=? WHERE user_id=?').run(avatar, userId)
  else db.prepare('INSERT INTO memberships (user_id, avatar) VALUES (?,?)').run(userId, avatar)
}

export function grantBonus(userId, n) {
  const date = todayStr()
  db.prepare('INSERT INTO user_bonus (user_id, date, ai_bonus) VALUES (?,?,?) ON CONFLICT(user_id,date) DO UPDATE SET ai_bonus = user_bonus.ai_bonus + EXCLUDED.ai_bonus')
    .run(userId, date, n)
}

export function aiQuota(userId) {
  const member = getMembership(userId).tier === 'member'
  const used = db.prepare('SELECT COALESCE(ai_calls,0) c FROM daily_stats WHERE user_id=? AND date=?').get(userId, todayStr())?.c || 0
  const bonus = db.prepare('SELECT COALESCE(ai_bonus,0) b FROM user_bonus WHERE user_id=? AND date=?').get(userId, todayStr())?.b || 0
  const limit = member ? 999999 : 20 + bonus
  return { isMember: member, limit, used, remaining: Math.max(0, limit - used), bonus }
}

export function canUseAi(userId) {
  const q = aiQuota(userId)
  return { ok: q.remaining > 0 || q.isMember, ...q }
}

export function summary(userId) {
  return {
    points: getPoints(userId),
    checkin: streakInfo(userId),
    member: getMembership(userId),
    quota: aiQuota(userId),
    dailyCap: DAILY_CAP,
  }
}


// ===== 邀请 / 会员（积分制）=====
export const INVITE_BONUS = 50
export const INVITE_WELCOME = 20
export const MEMBER_PLANS = [ { days: 7, cost: 150, name: '会员体验 7 天' }, { days: 30, cost: 500, name: '会员月卡 30 天' } ]

export function ensureInviteCode(userId) {
  const r = db.prepare('SELECT invite_code FROM users WHERE id=?').get(userId)
  if (r && r.invite_code) return r.invite_code
  let code = ''
  for (let i = 0; i < 10; i++) {
    code = 'BFT' + Number(userId).toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase()
    const dup = db.prepare('SELECT 1 x FROM users WHERE invite_code=?').get(code)
    if (!dup) break
  }
  db.prepare('UPDATE users SET invite_code=? WHERE id=?').run(code, userId)
  return code
}

export function getInviteInfo(userId) {
  const code = ensureInviteCode(userId)
  const cnt = Number(db.prepare('SELECT COUNT(*) c FROM invite_records WHERE inviter_id=?').get(userId).c)
  const earned = Number(db.prepare('SELECT COALESCE(SUM(points),0) s FROM invite_records WHERE inviter_id=?').get(userId).s)
  return { code, invitedCount: cnt, pointsEarned: earned, bonusPerInvite: INVITE_BONUS, welcome: INVITE_WELCOME }
}

export function awardInvite(inviterId, inviteeId, code) {
  if (!inviterId || !inviteeId || inviterId === inviteeId) return
  const exists = db.prepare('SELECT 1 x FROM invite_records WHERE invitee_id=?').get(inviteeId)
  if (exists) return
  const got = addPoints(inviterId, { action: 'invite', points: INVITE_BONUS, note: '邀请好友注册奖励' }) || 0
  db.prepare('INSERT INTO invite_records (inviter_id, invitee_id, code, points) VALUES (?,?,?,?)').run(inviterId, inviteeId, code, got)
  addPoints(inviteeId, { action: 'invite_welcome', points: INVITE_WELCOME, note: '受邀注册欢迎积分' })
}

export function openMembershipWithPoints(userId, days) {
  const plan = MEMBER_PLANS.find((p) => p.days === Number(days))
  if (!plan) throw Object.assign(new Error('请选择有效的会员套餐'), { status: 400 })
  return db.transaction(() => {
    const after = spendPoints(userId, plan.cost, '开通会员：' + plan.name)
    if (!after) return null
    const member = upgradeMembership(userId, plan.days)
    return { member, cost: plan.cost, days: plan.days, points: after }
  })
}

export function redeemItem(userId, item) {
  return db.transaction(() => {
    const spent = spendPoints(userId, item.cost, '兑换：' + item.name)
    if (!spent) return null
    if (item.kind === 'bonus') grantBonus(userId, item.value)
    else if (item.kind === 'member') upgradeMembership(userId, item.value)
    else if (item.kind === 'avatar') setAvatar(userId, item.value)
    db.prepare('INSERT INTO redeem_logs (user_id, item_id, cost) VALUES (?,?,?)').run(userId, item.id, item.cost)
    return summary(userId)
  })
}

export function checkinNoPoints(userId) {
  const today = todayStr()
  const row = db.prepare('SELECT * FROM checkins WHERE user_id=? AND date=?').get(userId, today)
  if (row) return { already: true, streak: row.streak }
  const y = new Date(); y.setDate(y.getDate() - 1)
  const prev = db.prepare('SELECT * FROM checkins WHERE user_id=? AND date=?').get(userId, todayStr(y))
  const streak = prev ? prev.streak + 1 : 1
  db.prepare('INSERT INTO checkins (user_id, date, streak) VALUES (?,?,?)').run(userId, today, streak)
  return { already: false, streak }
}
