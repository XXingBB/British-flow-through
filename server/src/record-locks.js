import { db } from './db.js'

const fail = (message, status) => Object.assign(new Error(message), { status })

// Serialize administrator membership changes before taking row locks. Re-read
// both identities after waiting: a request's authenticated actor may have been
// deleted or demoted by another process in the meantime.
export function withAdminTarget(actorId, targetId, change) {
  return db.transaction(() => {
    db.prepare('SELECT pg_advisory_xact_lock(192478331)').get()
    const admins = db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY id FOR UPDATE").all()
    const actor = db.prepare('SELECT * FROM users WHERE id=? FOR UPDATE').get(actorId)
    if (!actor) throw fail('登录账号已不存在，请重新登录', 401)
    if (actor.role !== 'admin') throw fail('无管理员权限', 403)
    const target = db.prepare('SELECT * FROM users WHERE id=? FOR UPDATE').get(targetId)
    if (!target) throw fail('用户不存在', 404)
    return change({ actor, target, adminCount: admins.length })
  })
}

// Must run inside the same synchronous transaction as a feature debit and save.
// The matching delete paths acquire these rows before removing dependent data.
export function lockFeatureResources(userId, wordId) {
  if (!db.prepare('SELECT id FROM users WHERE id=? FOR UPDATE').get(userId)) throw fail('用户不存在，请重新登录', 401)
  if (wordId && !db.prepare('SELECT id FROM words WHERE id=? FOR UPDATE').get(wordId)) throw fail('词条已不存在，请重新选择', 404)
}
