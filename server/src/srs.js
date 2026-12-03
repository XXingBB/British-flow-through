// SM-2 间隔重复调度
export function schedule(prev, rating, nowMs = Date.now()) {
  // rating: 0=again 1=hard 2=good 3=easy
  let ease = prev?.ease ?? 2.5
  let interval = prev?.interval_days ?? 0
  let reps = prev?.repetitions ?? 0

  if (rating === 0) {
    reps = 0
    interval = 10 / (24 * 60) // 10 分钟后再来
    ease = Math.max(1.3, ease - 0.2)
  } else {
    if (reps === 0) interval = 1
    else if (reps === 1) interval = 6
    else interval = Math.round(interval * ease)
    if (rating === 1) { interval = Math.max(1, Math.round(interval * 0.6)); ease = Math.max(1.3, ease - 0.05) }
    if (rating === 3) { interval = Math.round(interval * 1.3); ease = Math.min(3.0, ease + 0.1) }
    reps += 1
  }

  const due = new Date(nowMs + interval * 24 * 60 * 60 * 1000)
  const status = interval >= 21 ? 'mastered' : reps > 0 ? 'review' : 'new'
  return { ease, interval_days: interval, repetitions: reps, due_at: due.toISOString(), status }
}

export function todayStr(d = new Date()) {
  const tz = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return tz.toISOString().slice(0, 10)
}
