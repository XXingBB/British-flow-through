// 分功能额度 + 积分消耗模型
import { db } from './db.js'
import { getMembership, spendPoints, getPoints } from './rewards.js'

// 每功能：免费层每月额度 / 会员层每月额度(按 30 天现实比例) / 超出后每次消耗积分
export const FEATURES = {
  writing: { key: 'writing', name: '写作 AI 批改', unit: '次', freeMonthly: 5, memberMonthly: 60, costPoints: 10, icon: 'pen' },
  sentence: { key: 'sentence', name: '词连句 AI 批改', unit: '次', freeMonthly: 10, memberMonthly: 300, costPoints: 3, icon: 'layers' },
  speaking: { key: 'speaking', name: '口语陪练反馈', unit: '次', freeMonthly: 3, memberMonthly: 60, costPoints: 8, icon: 'bot' },
  coach: { key: 'coach', name: 'AI-BFT对话', unit: '条', freeMonthly: 20, memberMonthly: 600, costPoints: 2, icon: 'sparkles' },
  plan: { key: 'plan', name: 'AI 学习规划', unit: '次', freeMonthly: 1, memberMonthly: 20, costPoints: 5, icon: 'target' },
}

export function monthStr() {
  return new Date().toISOString().slice(0, 7) // YYYY-MM
}

export function getUsage(userId, feature) {
  const r = db.prepare('SELECT "count" FROM feature_usage WHERE user_id=? AND feature=? AND month=?')
    .get(userId, feature, monthStr())
  return r?.count || 0
}

function incUsage(userId, feature) {
  const m = monthStr()
  db.prepare(`INSERT INTO feature_usage (user_id, feature, month, "count") VALUES (?,?,?,1)
    ON CONFLICT(user_id,feature,month) DO UPDATE SET "count" = feature_usage."count" + 1`).run(userId, feature, m)
}

export function featureStatus(userId, feature) {
  const cfg = FEATURES[feature]
  const member = getMembership(userId).tier === 'member'
  const limit = member ? cfg.memberMonthly : cfg.freeMonthly
  const used = getUsage(userId, feature)
  return {
    feature, name: cfg.name, unit: cfg.unit, icon: cfg.icon,
    isMember: member, limit, used, remaining: Math.max(0, limit - used), costPoints: cfg.costPoints,
  }
}

export function usageSummary(userId) {
  return Object.keys(FEATURES).map((f) => featureStatus(userId, f))
}

/**
 * 消费一次功能额度：
 *  - 未超月度额度：直接扣额度
 *  - 超额度：按 costPoints 扣积分（余额不足则拒绝）
 * 返回 { ok, charged, usage, balance, reason }
 */
export function consumeFeature(userId, feature) {
  const cfg = FEATURES[feature]
  if (!cfg) return { ok: false, reason: '未知功能' }
  const member = getMembership(userId).tier === 'member'
  const limit = member ? cfg.memberMonthly : cfg.freeMonthly
  const used = getUsage(userId, feature)

  if (used < limit) {
    incUsage(userId, feature)
    return {
      ok: true, charged: 0, viaQuota: true, costPoints: cfg.costPoints,
      usage: { limit, used: used + 1, remaining: limit - used - 1 },
      balance: getPoints(userId).balance, isMember: member,
    }
  }

  // 超出额度 → 扣积分
  const pts = getPoints(userId).balance
  if (pts < cfg.costPoints) {
    return {
      ok: false, code: 'INSUFFICIENT_POINTS', charged: 0, costPoints: cfg.costPoints, balance: pts,
      reason: `积分不足，请开通会员。（本次「${cfg.name}」需 ${cfg.costPoints} 积分，当前余额 ${pts}；也可通过打卡/学习赚取积分）`,
      usage: { limit, used, remaining: 0 }, isMember: member,
    }
  }
  spendPoints(userId, cfg.costPoints, `超出额度·${cfg.name}`)
  incUsage(userId, feature)
  return {
    ok: true, charged: cfg.costPoints, viaQuota: false, costPoints: cfg.costPoints,
    usage: { limit, used: used + 1, remaining: 0 },
    balance: getPoints(userId).balance, isMember: member,
  }
}
