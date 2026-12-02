// B 客户端离线会话 / outbox / 同步（Web 回退实现）
import { api } from '../api'
import { load, save } from './store'
import { getPack } from './packs'

interface OfflineEvent { eventId: string; clientSeq: string; type: string; wordId: string; rating: number; packId: string; packVersion: string; baseProgressVersion: string; dependsOnEventId: string | null; occurredAtClaimed: string; state?: string }
interface OfflineState {
  clientId: string; nextSeq: number; outbox: OfflineEvent[]; progress: Record<string, any>;
  localDone: Record<string, number>; session: { exam: string; wordIds: string[]; index: number; done: number } | null;
}
const stateKey = (uid: number | string) => `bft_off_${uid}_state`

function uuid() { try { return crypto.randomUUID() } catch { return 'ev' + Date.now() + Math.random().toString(16).slice(2) } }

export function getState(uid: number | string): OfflineState {
  const def: OfflineState = { clientId: uuid(), nextSeq: 1, outbox: [], progress: {}, localDone: {}, session: null }
  const s = load<OfflineState>(stateKey(uid), def)
  if (!s.clientId) s.clientId = def.clientId
  return s
}
function put(uid: number | string, s: OfflineState) { save(stateKey(uid), s) }

export function status(uid: number | string, exam: string) {
  const st = getState(uid)
  const pack = getPack(uid, exam)
  return { packCount: pack?.words.length || 0, packVersion: pack?.version || '', pending: st.outbox.length, session: st.session, done: Object.keys(st.localDone).length }
}

export function startSession(uid: number | string, exam: string, limit = 20) {
  const st = getState(uid)
  const pack = getPack(uid, exam)
  if (!pack || !pack.words.length) throw new Error('请先下载该考试离线词包')
  const list = pack.words.filter((w) => !st.localDone[w.id]).slice(0, limit)
  const words = list.length ? list : pack.words.slice(0, limit)
  st.session = { exam, wordIds: words.map((w) => w.id), index: 0, done: 0 }
  put(uid, st)
  return st.session
}

export function currentWord(uid: number | string, exam: string) {
  const st = getState(uid); const pack = getPack(uid, exam)
  if (!st.session || !pack) return null
  const id = st.session.wordIds[st.session.index]
  if (!id) return null
  return pack.words.find((w) => w.id === id) || null
}

export function rate(uid: number | string, exam: string, rating: 0 | 1 | 2 | 3) {
  const st = getState(uid); const pack = getPack(uid, exam)
  if (!st.session || !pack) return status(uid, exam)
  const id = st.session.wordIds[st.session.index]
  if (!id) return status(uid, exam)
  const ev: OfflineEvent = {
    eventId: uuid(), clientSeq: String(st.nextSeq), type: 'vocab.review', wordId: id, rating,
    packId: pack.packId, packVersion: pack.version, baseProgressVersion: String(st.progress[id]?.progressVersion || 0),
    dependsOnEventId: null, occurredAtClaimed: new Date().toISOString(), state: 'pending',
  }
  st.nextSeq += 1
  st.outbox.push(ev)
  st.localDone[id] = rating
  st.session.index += 1; st.session.done += 1
  put(uid, st)
  return status(uid, exam)
}

export async function sync(uid: number | string) {
  const st = getState(uid)
  if (!st.outbox.length) return { pushed: 0, pending: 0, outcomes: [] as string[] }
  const batch = st.outbox.slice(0, 100).map((e) => { const { state, ...p } = e; return p })
  const r: any = await api.post('/mobile/v1/sync/events', { clientId: st.clientId, events: batch })
  const term = new Set((r.results || []).map((x: any) => x.eventId))
  st.outbox = st.outbox.filter((e) => !term.has(e.eventId))
  for (const dto of (r.currentProgress || [])) st.progress[dto.wordId] = dto
  st.nextSeq = Number(r.expectedSeq || st.nextSeq)
  put(uid, st)
  return { pushed: (r.results || []).length, pending: st.outbox.length, outcomes: (r.results || []).map((x: any) => x.outcome), expectedSeq: r.expectedSeq }
}
