import { useEffect, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, StatCard, toast } from '../components/ui'

const TABS = [
  { key: 'overview', label: '运营总览', icon: 'chart' },
  { key: 'words', label: '词汇管理', icon: 'book' },
  { key: 'site', label: '官网内容', icon: 'layers' },
  { key: 'users', label: '用户管理', icon: 'user' },
]

function Modal({ title, children, onClose }: any) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4"><div className="text-lg font-bold text-slate-900">{title}</div><button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400"><Icon name="x" /></button></div>
        {children}
      </div>
    </div>
  )
}

export default function Admin() {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const [tab, setTab] = useState('overview')
  const [ov, setOv] = useState<any>(null)
  const [content, setContent] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  // users
  const [users, setUsers] = useState<any[]>([])
  const [userQ, setUserQ] = useState('')
  // words
  const [words, setWords] = useState<any[]>([])
  const [wordTotal, setWordTotal] = useState(0)
  const [wordQ, setWordQ] = useState('')
  const [wordExam, setWordExam] = useState('')
  const [editWord, setEditWord] = useState<any>(null)
  const [wordForm, setWordForm] = useState<any>({ exam: 'cet4', kind: 'word' })
  const [importText, setImportText] = useState('')
  const [showImport, setShowImport] = useState(false)
  // site
  const [site, setSite] = useState<any[]>([])
  const [editSite, setEditSite] = useState<any>(null)
  const [siteForm, setSiteForm] = useState<any>({ slot: 'entry', sort: 0, active: 1 })

  async function loadOverview() {
    const [o, c] = await Promise.all([api.get('/admin/overview'), api.get('/admin/content')])
    setOv(o); setContent(c)
  }
  async function loadUsers(keyword = userQ) { const d = await api.get(`/admin/users?limit=30&q=${encodeURIComponent(keyword)}`); setUsers(d.items) }
  async function loadWords() {
    const d = await api.get(`/admin/words?limit=30&q=${encodeURIComponent(wordQ)}&exam=${wordExam}`)
    setWords(d.items); setWordTotal(d.total)
  }
  async function loadSite() { const d = await api.get('/admin/site'); setSite(d.items) }

  useEffect(() => { loadOverview().catch(() => {}).finally(() => setLoading(false)) }, [])
  useEffect(() => { if (tab === 'users') loadUsers(); if (tab === 'words') loadWords(); if (tab === 'site') loadSite() }, [tab])

  async function toggleRole(u: any) {
    try { await api.post(`/admin/users/${u.id}/role`, { role: u.role === 'admin' ? 'user' : 'admin' }); toast('已更新角色'); loadUsers() } catch (e: any) { toast(e.message, 'err') }
  }
  function openNewWord() { setEditWord({}); setWordForm({ exam: wordExam || 'cet4', kind: 'word', word: '', phonetic: '', pos: '', meaning: '', difficulty: '', tags: '' }) }
  function openEditWord(w: any) {
    setEditWord(w)
    let tags = w.tags
    try { tags = (JSON.parse(w.tags || '[]') || []).join(',') } catch {}
    setWordForm({ ...w, tags })
  }
  async function saveWord() {
    if (!wordForm.word) return toast('请填写单词', 'err')
    const payload = { ...wordForm, tags: String(wordForm.tags || '').split(/[,，]/).map((s: string) => s.trim()).filter(Boolean) }
    try {
      if (editWord?.id) await api.put(`/admin/words/${editWord.id}`, payload)
      else await api.post('/admin/words', payload)
      toast('已保存'); setEditWord(null); loadWords(); loadOverview()
    } catch (e: any) { toast(e.message, 'err') }
  }
  async function delWord(w: any) { if (!confirm(`删除词条「${w.word}」？`)) return; try { await api.delete(`/admin/words/${w.id}`); toast('已删除'); loadWords() } catch (e: any) { toast(e.message, 'err') } }
  async function doImport() {
    if (!importText.trim()) return toast('请粘贴内容', 'err')
    try { const d = await api.post('/admin/words/import', { exam: wordExam || 'cet4', text: importText }); toast(`已导入 ${d.imported} 条`); setImportText(''); setShowImport(false); loadWords(); loadOverview() } catch (e: any) { toast(e.message, 'err') }
  }
  function openNewSite() { setEditSite({}); setSiteForm({ slot: 'entry', title: '', content: '', link: '', sort: 0, active: 1 }) }
  function openEditSite(s: any) { setEditSite(s); setSiteForm({ ...s }) }
  async function saveSite() {
    try {
      if (editSite?.id) await api.put(`/admin/site/${editSite.id}`, siteForm)
      else await api.post('/admin/site', siteForm)
      toast('已保存'); setEditSite(null); loadSite()
    } catch (e: any) { toast(e.message, 'err') }
  }
  async function delSite(s: any) { if (!confirm('删除该条内容？')) return; try { await api.delete(`/admin/site/${s.id}`); toast('已删除'); loadSite() } catch (e: any) { toast(e.message, 'err') } }

  if (loading) return <div className="min-h-screen grid place-items-center text-brand-600"><Spinner className="w-8 h-8" /></div>
  if (!ov) return null
  const maxUsage = Math.max(1, ...ov.featureUsage.map((f: any) => f.total))
  const maxAi = Math.max(1, ...ov.trend.map((t: any) => t.ai))

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-100">
        <div className="max-w-7xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white grid place-items-center font-black">A</div>
            <div><div className="font-extrabold text-slate-900 leading-tight">后台管理平台</div><div className="text-[10.5px] text-slate-400">British Flow Through · Admin · :4100</div></div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/home" className="btn-ghost !py-2 text-sm">前台</Link>
            <button onClick={async () => { await logout(); nav('/login') }} className="btn-danger !py-2 text-sm">退出</button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-5 flex gap-1 overflow-x-auto no-scrollbar">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap ${tab === t.key ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
              <Icon name={t.icon} className="w-4 h-4" />{t.label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-5 py-6">
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <StatCard icon="user" label="注册用户" value={ov.kpi.users} unit="人" />
              <StatCard icon="flame" label="今日活跃" value={ov.kpi.activeToday} unit="人" tone="flame" />
              <StatCard icon="bot" label="本月 AI 用量" value={ov.kpi.aiMonth} unit="次" tone="violet" />
              <StatCard icon="target" label="有效会员" value={ov.kpi.members} unit="人" tone="green" />
              <StatCard icon="chart" label="今日 AI 调用" value={ov.kpi.aiToday} tone="brand" />
              <StatCard icon="sparkles" label="累计发放积分" value={ov.kpi.pointsIssued} tone="violet" />
              <StatCard icon="clock" label="用户积分余额" value={ov.kpi.pointsBalance} tone="brand" />
              <StatCard icon="layers" label="会员营收(模拟)" value={`¥${ov.kpi.revenueMock}`} tone="green" />
            </div>
            <div className="grid lg:grid-cols-3 gap-4">
              <div className="card p-5">
                <div className="section-title mb-4">本月功能用量（{ov.month}）</div>
                <div className="space-y-3">
                  {ov.featureUsage.map((f: any) => (
                    <div key={f.feature}>
                      <div className="flex justify-between text-xs mb-1"><span className="text-slate-600">{f.name}</span><span className="font-bold text-slate-800">{f.total} <span className="text-slate-400 font-normal">· 超{f.costPoints}分/次</span></span></div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-brand-500" style={{ width: `${(f.total / maxUsage) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="card p-5 lg:col-span-2">
                <div className="section-title mb-4">近 14 天 AI 调用趋势</div>
                <div className="flex items-end justify-between gap-1.5 h-40">
                  {ov.trend.map((t: any) => (
                    <div key={t.date} className="flex-1 flex flex-col items-center gap-1">
                      <div className="w-full flex items-end justify-center" style={{ height: 120 }}><div className="w-full max-w-[22px] rounded-t-md bg-gradient-to-t from-brand-600 to-brand-300" style={{ height: `${Math.max(3, (t.ai / maxAi) * 100)}%` }} title={`${t.date} · AI ${t.ai}`} /></div>
                      <span className="text-[9px] text-slate-300">{t.date.slice(5)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="grid md:grid-cols-3 gap-4">
              <div className="card p-5"><div className="text-xs text-slate-400">词库总量</div><div className="text-3xl font-extrabold text-slate-900 mt-1">{content?.words?.toLocaleString()}</div><div className="mt-3 flex flex-wrap gap-1.5">{content?.byExam?.map((e: any) => <span key={e.exam} className="chip bg-slate-100 text-slate-500">{EXAM_LABEL[e.exam] || e.exam} {e.c}</span>)}</div></div>
              <div className="card p-5"><div className="text-xs text-slate-400">听力语料</div><div className="text-3xl font-extrabold text-slate-900 mt-1">{content?.listening}</div><div className="text-xs text-slate-400 mt-3">三套口音 TTS</div></div>
              <div className="card p-5"><div className="text-xs text-slate-400">写作题库</div><div className="text-3xl font-extrabold text-slate-900 mt-1">{content?.prompts}</div><div className="text-xs text-slate-400 mt-3">句子/段落/作文</div></div>
            </div>
          </div>
        )}

        {tab === 'words' && (
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="section-title">词汇管理 <span className="text-sm font-normal text-slate-400">共 {wordTotal} 条</span></div>
              <div className="flex flex-wrap gap-2">
                <input value={wordQ} onChange={(e) => setWordQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadWords()} placeholder="搜索单词/释义" className="input !py-2 !w-44" />
                <select value={wordExam} onChange={(e) => setWordExam(e.target.value)} className="input !py-2 !w-32"><option value="">全部考试</option><option value="cet4">四级</option><option value="cet6">六级</option><option value="kaoyan">考研</option></select>
                <button onClick={loadWords} className="btn-ghost !py-2">搜索</button>
                <button onClick={() => setShowImport(true)} className="btn-ghost !py-2">批量导入</button>
                <button onClick={openNewWord} className="btn-primary !py-2">+ 新增词条</button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100"><th className="py-2 pr-3">单词</th><th className="py-2 pr-3">考试</th><th className="py-2 pr-3">词性</th><th className="py-2 pr-3">释义</th><th className="py-2 pr-3">难度</th><th className="py-2">操作</th></tr></thead>
                <tbody>
                  {words.map((w) => (
                    <tr key={w.id} className="border-b border-slate-50 last:border-0">
                      <td className="py-2 pr-3 font-semibold text-slate-800">{w.word}</td>
                      <td className="py-2 pr-3 text-slate-500">{EXAM_LABEL[w.exam] || w.exam}</td>
                      <td className="py-2 pr-3 text-slate-500">{w.pos}</td>
                      <td className="py-2 pr-3 text-slate-600 max-w-[320px] truncate">{w.meaning}</td>
                      <td className="py-2 pr-3 text-slate-400">{w.difficulty}</td>
                      <td className="py-2 whitespace-nowrap"><button onClick={() => openEditWord(w)} className="text-xs text-brand-600 font-semibold mr-3">编辑</button><button onClick={() => delWord(w)} className="text-xs text-rose-500 font-semibold">删除</button></td>
                    </tr>
                  ))}
                  {!words.length && <tr><td colSpan={6} className="py-8 text-center text-slate-400">暂无词条</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'site' && (
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4">
              <div><div className="section-title">官网内容管理</div><div className="text-xs text-slate-400 mt-0.5">官网「学习入口 / 公告」等实时联动，保存即生效</div></div>
              <button onClick={openNewSite} className="btn-primary !py-2">+ 新增内容</button>
            </div>
            <div className="space-y-2.5">
              {site.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                  <span className="chip bg-slate-100 text-slate-500 shrink-0">{s.slot}</span>
                  <div className="flex-1 min-w-0"><div className="font-semibold text-slate-800 text-sm truncate">{s.title}</div><div className="text-[11px] text-slate-400 truncate">{s.content} {s.link && <span className="text-brand-500">→ {s.link}</span>}</div></div>
                  <span className={`chip ${s.active ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>{s.active ? '启用' : '停用'}</span>
                  <button onClick={() => openEditSite(s)} className="text-xs text-brand-600 font-semibold">编辑</button>
                  <button onClick={() => delSite(s)} className="text-xs text-rose-500 font-semibold">删除</button>
                </div>
              ))}
              {!site.length && <div className="py-8 text-center text-slate-400 text-sm">暂无内容</div>}
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
              <div className="section-title">用户管理 <span className="text-sm font-normal text-slate-400">共 {ov.kpi.users} 人</span></div>
              <div className="flex gap-2"><input value={userQ} onChange={(e) => setUserQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadUsers(userQ)} placeholder="搜索邮箱/昵称" className="input !py-2 !w-48" /><button onClick={() => loadUsers(userQ)} className="btn-ghost !py-2">搜索</button></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[760px]">
                <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100"><th className="py-2 pr-3">ID</th><th className="py-2 pr-3">用户</th><th className="py-2 pr-3">目标</th><th className="py-2 pr-3">会员</th><th className="py-2 pr-3">积分</th><th className="py-2 pr-3">今日AI</th><th className="py-2 pr-3">已学词</th><th className="py-2 pr-3">注册</th><th className="py-2">操作</th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className="border-b border-slate-50 last:border-0">
                      <td className="py-2.5 pr-3 text-slate-400">{u.id}</td>
                      <td className="py-2.5 pr-3"><div className="font-semibold text-slate-800">{u.nickname || '-'}</div><div className="text-[11px] text-slate-400">{u.email}{u.role === 'admin' && <span className="ml-1 chip bg-slate-800 text-white !py-0 !px-1.5">管理员</span>}</div></td>
                      <td className="py-2.5 pr-3 text-slate-500">{u.examGoal ? EXAM_LABEL[u.examGoal] : '-'}</td>
                      <td className="py-2.5 pr-3">{u.member === 'member' ? <span className="chip bg-amber-50 text-amber-600">会员</span> : <span className="chip bg-slate-100 text-slate-500">免费</span>}</td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-700">{u.points}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{u.aiToday}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{u.learned}</td>
                      <td className="py-2.5 pr-3 text-[11px] text-slate-400">{u.createdAt}</td>
                      <td className="py-2.5"><button onClick={() => toggleRole(u)} className="text-xs text-brand-600 font-semibold">{u.role === 'admin' ? '取消管理员' : '设为管理员'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* 词汇编辑弹窗 */}
      {editWord && (
        <Modal title={editWord.id ? '编辑词条' : '新增词条'} onClose={() => setEditWord(null)}>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-1"><label className="label">单词 *</label><input className="input" value={wordForm.word} onChange={(e) => setWordForm({ ...wordForm, word: e.target.value })} /></div>
            <div><label className="label">词性</label><input className="input" value={wordForm.pos} onChange={(e) => setWordForm({ ...wordForm, pos: e.target.value })} placeholder="n. / vt." /></div>
            <div><label className="label">音标</label><input className="input" value={wordForm.phonetic} onChange={(e) => setWordForm({ ...wordForm, phonetic: e.target.value })} /></div>
            <div><label className="label">考试</label><select className="input" value={wordForm.exam} onChange={(e) => setWordForm({ ...wordForm, exam: e.target.value })}><option value="cet4">四级</option><option value="cet6">六级</option><option value="kaoyan">考研</option></select></div>
            <div><label className="label">难度</label><input className="input" value={wordForm.difficulty} onChange={(e) => setWordForm({ ...wordForm, difficulty: e.target.value })} placeholder="简单/中等/困难" /></div>
            <div><label className="label">标签(逗号分隔)</label><input className="input" value={wordForm.tags} onChange={(e) => setWordForm({ ...wordForm, tags: e.target.value })} /></div>
            <div className="col-span-2"><label className="label">释义</label><textarea className="input resize-none" rows={3} value={wordForm.meaning} onChange={(e) => setWordForm({ ...wordForm, meaning: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 mt-5"><button onClick={() => setEditWord(null)} className="btn-ghost">取消</button><button onClick={saveWord} className="btn-primary">保存</button></div>
        </Modal>
      )}
      {showImport && (
        <Modal title="批量导入词条" onClose={() => setShowImport(false)}>
          <p className="text-xs text-slate-400 mb-2">每行一条，格式：单词 [Tab/两个空格/逗号] 释义。当前导入到：{EXAM_LABEL[wordExam || 'cet4']}</p>
          <textarea className="input resize-none font-mono text-xs" rows={8} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={'abandon  v. 放弃，抛弃\nbenefit  n. 利益；v. 有益于'} />
          <div className="flex justify-end gap-2 mt-4"><button onClick={() => setShowImport(false)} className="btn-ghost">取消</button><button onClick={doImport} className="btn-primary">导入</button></div>
        </Modal>
      )}
      {editSite && (
        <Modal title={editSite.id ? '编辑官网内容' : '新增官网内容'} onClose={() => setEditSite(null)}>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">类型</label><select className="input" value={siteForm.slot} onChange={(e) => setSiteForm({ ...siteForm, slot: e.target.value })}><option value="announcement">公告</option><option value="entry">学习入口</option><option value="banner">横幅</option></select></div>
            <div><label className="label">排序</label><input type="number" className="input" value={siteForm.sort} onChange={(e) => setSiteForm({ ...siteForm, sort: Number(e.target.value) })} /></div>
            <div className="col-span-2"><label className="label">标题</label><input className="input" value={siteForm.title} onChange={(e) => setSiteForm({ ...siteForm, title: e.target.value })} /></div>
            <div className="col-span-2"><label className="label">内容</label><textarea className="input resize-none" rows={2} value={siteForm.content} onChange={(e) => setSiteForm({ ...siteForm, content: e.target.value })} /></div>
            <div className="col-span-2"><label className="label">链接</label><input className="input" value={siteForm.link} onChange={(e) => setSiteForm({ ...siteForm, link: e.target.value })} placeholder="/login 或 /word-sentence" /></div>
            <div className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={!!siteForm.active} onChange={(e) => setSiteForm({ ...siteForm, active: e.target.checked ? 1 : 0 })} id="act" /><label htmlFor="act" className="text-sm text-slate-600">启用</label></div>
          </div>
          <div className="flex justify-end gap-2 mt-5"><button onClick={() => setEditSite(null)} className="btn-ghost">取消</button><button onClick={saveSite} className="btn-primary">保存</button></div>
        </Modal>
      )}
    </div>
  )
}
