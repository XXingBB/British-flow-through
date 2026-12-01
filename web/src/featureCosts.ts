// 各功能超出免费额度后的积分消耗（与后端 features.js FEATURES.costPoints 保持一致）
export const FEATURE_COST: Record<string, number> = {
  writing: 10,
  sentence: 3,
  speaking: 8,
  coach: 2,
  plan: 5,
}
export function costText(key: string) {
  const c = FEATURE_COST[key]
  return c ? `${c} 积分/次` : ''
}
// 按钮用：如 “ · 超额度 10 积分/次”
export function costSuffix(key: string) {
  const c = FEATURE_COST[key]
  return c ? ` · 超额度 ${c} 积分/次` : ''
}
