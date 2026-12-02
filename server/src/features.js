// 纯积分消耗模型（无会员/无免费额度）
import { db } from './db.js'
import { spendPoints, getPoints } from './rewards.js'
import { lockFeatureResources } from './record-locks.js'

export const FEATURES = {
  writing: { key: 'writing', name: '写作 AI 批改', unit: '次', costPoints: 10, icon: 'pen' },
  sentence: { key: 'sentence', name: '词连句 AI 批改', unit: '次', costPoints: 3, icon: 'layers' },
  speaking: { key: 'speaking', name: '口语陪练反馈', unit: '次', costPoints: 8, icon: 'bot' },
  coach: { key: 'coach', name: 'AI-BFT对话', unit: '条', costPoints: 2, icon: 'sparkles' },
  plan: { key: 'plan', name: 'AI 学习规划', unit: '次', costPoints: 5, icon: 'target' },
}

export function monthStr() { return new Date().toISOString().slice(0, 7) }

export function getUsage(userId, feature) {
  const r = db.prepare('SELECT "count" FROM feature_usage WHERE user_id=? AND feature=? AND month=?').get(userId, feature, monthStr())
  return r?.count || 0
}

function incUsage(userId, feature) {
  const m = monthStr()
  db.prepare(`INSERT INTO feature_usage (user_id, feature, month, "count") VALUES (?,?,?,1)
    ON CONFLICT(user_id,feature,month) DO UPDATE SET "count" = feature_usage."count" + 1`).run(userId, feature, m)
}

export function featureStatus(userId, feature) {
  const cfg = FEATURES[feature]
  return { feature, name: cfg.name, unit: cfg.unit, icon: cfg.icon, costPoints: cfg.costPoints, used: getUsage(userId, feature), balance: getPoints(userId).balance }
}

export function usageSummary(userId) {
  return Object.keys(FEATURES).map((f) => featureStatus(userId, f))
}

// 每次使用功能直接按 costPoints 扣积分；余额不足则拒绝
export function checkFeature(userId, feature) {
  const cfg = FEATURES[feature]
  if (!cfg) return { ok: false, reason: '未知功能' }
  const bal = getPoints(userId).balance
  if (bal < cfg.costPoints) {
    return { ok: false, code: 'INSUFFICIENT_POINTS', charged: 0, costPoints: cfg.costPoints, balance: bal, reason: `积分不足：本次「${cfg.name}」需 ${cfg.costPoints} 积分，当前余额 ${bal}。请购买积分套餐后再试。` }
  }
  return { ok: true, costPoints: cfg.costPoints, balance: bal }
}

export function consumeFeature(userId, feature) {
  return db.transaction(() => {
    const check = checkFeature(userId, feature)
    if (!check.ok) return check
    const cfg = FEATURES[feature]
    const spent = spendPoints(userId, cfg.costPoints, `消耗·${cfg.name}`)
    // The conditional debit also protects two server processes spending the same
    // balance. A preflight check is never treated as a successful payment.
    if (!spent) return { ok: false, code: 'INSUFFICIENT_POINTS', charged: 0, costPoints: cfg.costPoints, balance: getPoints(userId).balance, reason: '积分余额已变化，请确认余额后重试。' }
    incUsage(userId, feature)
    return { ok: true, charged: cfg.costPoints, costPoints: cfg.costPoints, balance: spent.balance }
  })
}

export function commitFeature(userId, feature, save, { wordId } = {}) {
  return db.transaction(() => {
    lockFeatureResources(userId, wordId)
    const gate = consumeFeature(userId, feature)
    if (!gate.ok) return { gate }
    const payload = save()
    return { gate, payload, balance: getPoints(userId).balance }
  })
}
