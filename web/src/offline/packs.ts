import { api } from '../api'
import { load, save } from './store'

export interface PackWord { id: string; word: string; phonetic: string; pos: string; meaning: string; exam: string; kind: string; difficulty: string; tags: string[] }
export interface LocalPack { packId: string; exam: string; version: string; epoch: string; words: PackWord[] }

const packKey = (uid: number | string, exam: string) => `bft_off_${uid}_pack_${exam}`

export function getPack(uid: number | string, exam: string): LocalPack | null {
  return load<LocalPack | null>(packKey(uid, exam), null)
}

export async function downloadPack(uid: number | string, exam: string, onProgress?: (done: number, total: number) => void): Promise<{ count: number }> {
  const list: any = await api.get('/mobile/v1/packs')
  const p = (list.packs || []).find((x: any) => x.exam === exam)
  if (!p) throw new Error('该考试暂无可用词包')
  const man: any = await api.get(`/mobile/v1/packs/${p.packId}/manifest?version=${encodeURIComponent(p.packVersion)}`)
  const words: PackWord[] = []
  const chunks = man.chunks || []
  for (let i = 0; i < chunks.length; i++) {
    const c: any = await api.get(`/mobile/v1/packs/${p.packId}/chunks/${chunks[i].chunkId}`)
    for (const w of c.items || []) words.push(w)
    if (onProgress) onProgress(i + 1, chunks.length)
  }
  const pack: LocalPack = { packId: p.packId, exam, version: p.packVersion, epoch: String(man.catalogEpoch || list.catalogEpoch || '1'), words }
  save(packKey(uid, exam), pack)
  return { count: words.length }
}
