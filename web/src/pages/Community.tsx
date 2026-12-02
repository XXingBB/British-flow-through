import { useEffect, useState } from 'react'
import { api } from '../api'
import { Icon, Spinner, toast, Empty } from '../components/ui'

const TABS = [{ k: 'feed', n: '动态' }, { k: 'rank', n: '排行榜' }, { k: 'groups', n: '小组' }]

export default function Community() {
  const [tab, setTab] = useState('feed')
  const [feed, setFeed] = useState<any[]>([])
  const [rank, setRank] = useState<any>(null)
  const [groups, setGroups] = useState<any[]>([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [posting, setPosting] = useState(false)

  async function loadFeed() { try { const d = await api.get('/community/feed'); setFeed(d.items) } catch (e: any) { toast(e.message, 'err') } }
  async function loadRank() { try { setRank(await api.get('/community/leaderboard')) } catch {} }
  async function loadGroups() { try { const d = await api.get('/community/groups'); setGroups(d.items) } catch {} }

  useEffect(() => { setLoading(true); Promise.all([loadFeed(), loadRank(), loadGroups()]).finally(() => setLoading(false)) }, [])

  async function publish() {
    if ((text || '').trim().length < 2) return toast('说点什么吧', 'err')
    setPosting(true)
    try { await api.post('/community/posts', { content: text }); setText(''); await loadFeed(); toast('已发布') } catch (e: any) { toast(e.message, 'err') } finally { setPosting(false) }
  }
  async function like(p: any) { try { const d = await api.post(`/community/posts/${p.id}/like`); setFeed((arr) => arr.map((x) => x.id === p.id ? { ...x, liked: d.liked, likes: x.likes + (d.liked ? 1 : -1) } : x)) } catch (e: any) { toast(e.message, 'err') } }
  async function del(p: any) { try { await api.delete(`/community/posts/${p.id}`); await loadFeed(); toast('已删除') } catch (e: any) { toast(e.message, 'err') } }
  async function join(g: any) { try { const d = await api.post(`/community/groups/${g.id}/join`); setGroups((arr) => arr.map((x) => x.id === g.id ? { ...x, joined: d.joined, members: x.members + (d.joined ? 1 : -1) } : x)) } catch (e: any) { toast(e.message, 'err') } }

  return (
    <div className="max-w-3xl mx-auto animate-fade-up space-y-4">
      <div><h1 className="text-2xl font-extrabold text-slate-900">学习社区</h1><p className="muted mt-0.5">互相鼓励 · 打卡排行 · 小组共学</p></div>
      <div className="flex gap-2">{TABS.map((t) => <button key={t.k} onClick={() => setTab(t.k)} className={`chip border ${tab === t.k ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200'}`}>{t.n}</button>)}</div>

      {loading ? <div className="py-20 grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div> : tab === 'feed' ? (
        <div className="space-y-3">
          <div className="card p-4">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="分享今天的学习进展、打卡或一句鼓励…" className="input resize-none" />
            <div className="flex justify-end mt-2"><button onClick={publish} disabled={posting} className="btn-primary !py-2">{posting ? <Spinner className="w-4 h-4" /> : <Icon name="send" className="w-4 h-4" />}发布</button></div>
          </div>
          {feed.length === 0 ? <div className="card p-8"><Empty text="还没有动态，来发第一条吧" /></div> : feed.map((p) => (
            <div key={p.id} className="card p-4">
              <div className="flex items-center gap-2 mb-2"><div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 grid place-items-center text-sm font-bold">{String(p.nickname).slice(0, 1).toUpperCase()}</div><div className="font-semibold text-slate-800 text-sm">{p.nickname}</div><span className="text-[11px] text-slate-300">{p.createdAt}</span>{p.mine && <button onClick={() => del(p)} className="ml-auto text-[11px] text-slate-400 hover:text-rose-500">删除</button>}</div>
              <div className="text-[15px] text-slate-700 whitespace-pre-wrap">{p.content}</div>
              <button onClick={() => like(p)} className={`mt-2 chip ${p.liked ? 'bg-rose-50 text-rose-500' : 'bg-slate-100 text-slate-500'}`}>♥ {p.likes}</button>
            </div>
          ))}
        </div>
      ) : tab === 'rank' ? (
        <div className="card p-5">
          <div className="flex items-center justify-between mb-3"><div className="section-title">本周学习时长排行（近 7 天）</div>{rank?.myRank && <span className="chip bg-brand-50 text-brand-600">我的排名 #{rank.myRank}</span>}</div>
          <div className="space-y-1.5">
            {(rank?.items || []).map((r: any) => (
              <div key={r.userId} className={`flex items-center gap-3 rounded-lg px-3 py-2 ${r.me ? 'bg-brand-50' : 'hover:bg-slate-50'}`}>
                <span className={`w-7 text-center font-extrabold ${r.rank <= 3 ? 'text-amber-500' : 'text-slate-400'}`}>{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</span>
                <span className="font-semibold text-slate-800 text-sm flex-1 truncate">{r.nickname}{r.me && '（我）'}</span>
                <span className="text-xs text-slate-400">{r.days} 天</span>
                <span className="text-sm font-bold text-brand-600">{r.minutes} 分钟</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {groups.map((g) => (
            <div key={g.id} className="card p-4">
              <div className="font-bold text-slate-900">{g.name}</div>
              <div className="text-sm text-slate-500 mt-1">{g.goal}</div>
              <div className="flex items-center justify-between mt-3"><span className="text-xs text-slate-400">{g.members} 人加入</span><button onClick={() => join(g)} className={`chip ${g.joined ? 'bg-emerald-50 text-emerald-600' : 'bg-brand-600 text-white'}`}>{g.joined ? '已加入' : '加入'}</button></div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
