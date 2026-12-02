import { ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { api, EXAM_LABEL } from '../api'
import { useAuth } from '../store'
import { Icon, Spinner, StatCard, toast, BrandMark } from '../components/ui'
import Dialog from '../components/Dialog'

const TEMPLATE_CSV = `word,meaning,phonetic,pos,exam,difficulty,tags
zeal,热情；热忱,/ziːl/,n.,cet6,中等,"核心,高频"
quaint,古怪的；古色古香的,/kweɪnt/,adj.,cet6,困难,阅读
venerate,尊敬；崇拜,,v.,cet6,困难,阅读`
const TEMPLATE_JSON = JSON.stringify([
  { word: 'ephemeral', meaning: '短暂的；转瞬即逝的', phonetic: '/ɪˈfemərəl/', pos: 'adj.', exam: 'kaoyan', difficulty: '困难', tags: ['阅读', '高频'] },
  { word: 'lucid', meaning: '清晰的；明白易懂的', phonetic: '/ˈluːsɪd/', pos: 'adj.', exam: 'kaoyan', difficulty: '中等', tags: ['写作'] },
], null, 2)

const TABS = [
  { key: 'overview', label: '运营总览', icon: 'chart' },
  { key: 'words', label: '数据集管理', icon: 'book' },
  { key: 'site', label: '官网内容', icon: 'layers' },
  { key: 'users', label: '用户管理', icon: 'user' },
  { key: 'posts', label: '社区管理', icon: 'layers' },
  { key: 'orders', label: '订单管理', icon: 'chart' },
]

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const titleId = useId()
  return (
    <Dialog open onClose={onClose} labelledBy={titleId} className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl max-h-[90dvh] overflow-y-auto animate-pop">
      <div className="flex items-center justify-between mb-4"><h2 id={titleId} className="text-lg font-bold text-slate-900">{title}</h2><button type="button" aria-label={`关闭${title}`} onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400"><Icon name="x" /></button></div>
      {children}
    </Dialog>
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
  const [posts, setPosts] = useState<any[]>([])
  const [orders, setOrders] = useState<any[]>([])
  const [postQ, setPostQ] = useState('')
  const [userModal, setUserModal] = useState<any>(null)
  const [userForm, setUserForm] = useState<any>({ role: 'user', examGoal: 'cet4' })
  const [userDetail, setUserDetail] = useState<any>(null)
  const [userSaving, setUserSaving] = useState(false)
  const [userEditLoadingId, setUserEditLoadingId] = useState<number | null>(null)
  const userEditRequest = useRef(0)
  // words
  const [words, setWords] = useState<any[]>([])
  const [wordTotal, setWordTotal] = useState(0)
  const [wordQ, setWordQ] = useState('')
  const [wordExam, setWordExam] = useState('')
  const [editWord, setEditWord] = useState<any>(null)
  const [wordForm, setWordForm] = useState<any>({ exam: 'cet4', kind: 'word' })
  const [importText, setImportText] = useState('')
  const [showImport, setShowImport] = useState(false)
  // datasets
  const [datasets, setDatasets] = useState<any[]>([])
  const [dsName, setDsName] = useState('')
  const [dsExam, setDsExam] = useState('kaoyan')
  const [dsFileName, setDsFileName] = useState('')
  const [dsFormat, setDsFormat] = useState('csv')
  const [dsContent, setDsContent] = useState('')
  const [dsBusy, setDsBusy] = useState(false)
  const [previewDs, setPreviewDs] = useState<any>(null)
  const [previewWords, setPreviewWords] = useState<any[]>([])
  const [showTpl, setShowTpl] = useState(false)
  // site
  const [site, setSite] = useState<any[]>([])
  const [editSite, setEditSite] = useState<any>(null)
  const [siteForm, setSiteForm] = useState<any>({ slot: 'entry', sort: 0, active: 1 })

  async function loadOverview() {
    const [o, c] = await Promise.all([api.get('/admin/overview'), api.get('/admin/content')])
    setOv(o); setContent(c)
  }
  async function loadUsers(keyword = userQ) { const d = await api.get(`/admin/users?limit=30&q=${encodeURIComponent(keyword)}`); setUsers(d.items) }
  async function loadOrders() { try { const d = await api.get('/admin/orders?limit=100'); setOrders(d.items) } catch (e: any) { toast(e.message, 'err') } }
  async function loadPosts(keyword = postQ) { try { const d = await api.get('/admin/posts?limit=100&q=' + encodeURIComponent(keyword)); setPosts(d.items) } catch (e: any) { toast(e.message, 'err') } }
  async function toggleHide(p: any) { try { await api.post('/admin/posts/' + p.id + '/hide', {}); loadPosts() } catch (e: any) { toast(e.message, 'err') } }
  async function delPost(p: any) { if (!confirm('删除该帖子？')) return; try { await api.delete('/admin/posts/' + p.id); toast('已删除'); loadPosts() } catch (e: any) { toast(e.message, 'err') } }
  function openNewUser() { userEditRequest.current++; setUserEditLoadingId(null); setUserModal({}); setUserForm({ email: '', password: '', nickname: '', examGoal: 'cet4', targetScore: '', role: 'user' }) }
  async function openEditUser(u: any) {
    const request = ++userEditRequest.current
    setUserEditLoadingId(u.id)
    try {
      // The table intentionally omits targetScore; fetch the authoritative profile before editing.
      const detail = await api.get('/admin/users/' + u.id)
      if (request !== userEditRequest.current) return
      const profile = detail.user
      setUserForm({ nickname: profile.nickname ?? '', examGoal: profile.examGoal ?? '', targetScore: profile.targetScore ?? '', examDate: profile.examDate ?? '', role: profile.role || 'user' })
      setUserModal(profile)
    } catch (e: any) { if (request === userEditRequest.current) toast(e.message, 'err') }
    finally { if (request === userEditRequest.current) setUserEditLoadingId(null) }
  }
  async function saveUser() {
    if (userSaving) return
    setUserSaving(true)
    try {
      if (userModal?.id) await api.put('/admin/users/' + userModal.id, userForm)
      else await api.post('/admin/users', userForm)
      toast('已保存'); setUserModal(null)
      await Promise.all([loadUsers(), loadOverview()])
    } catch (e: any) { toast(e.message, 'err') }
    finally { setUserSaving(false) }
  }
  async function delUser(u: any) { if (!confirm(`删除用户「${u.email}」及其全部数据？`)) return; try { await api.delete('/admin/users/' + u.id); toast('已删除'); loadUsers(); loadOverview() } catch (e: any) { toast(e.message, 'err') } }
  async function viewUser(u: any) { try { setUserDetail(await api.get('/admin/users/' + u.id)) } catch (e: any) { toast(e.message, 'err') } }
  async function loadWords() {
    const d = await api.get(`/admin/words?limit=30&q=${encodeURIComponent(wordQ)}&exam=${wordExam}`)
    setWords(d.items); setWordTotal(d.total)
  }
  async function loadSite() { const d = await api.get('/admin/site'); setSite(d.items) }

  useEffect(() => { loadOverview().catch(() => {}).finally(() => setLoading(false)) }, [])
  useEffect(() => { if (tab === 'users') loadUsers(); if (tab === 'words') loadDatasets(); if (tab === 'site') loadSite(); if (tab === 'posts') loadPosts(); if (tab === 'orders') loadOrders() }, [tab])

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

  function downloadTemplate(kind: 'csv' | 'json') {
    const content = kind === 'json' ? TEMPLATE_JSON : TEMPLATE_CSV
    const body = kind === 'csv' ? '\uFEFF' + content : content
    const blob = new Blob([body], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = kind === 'csv' ? 'words_template.csv' : 'words_template.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function loadDatasets() { try { const d = await api.get('/admin/datasets'); setDatasets(d.items) } catch (e: any) { toast(e.message, 'err') } }
  function onDatasetFile(e: any) {
    const f = e.target.files && e.target.files[0]; if (!f) return
    setDsFileName(f.name); setDsFormat(/\.json$/i.test(f.name) ? 'json' : 'csv')
    const reader = new FileReader(); reader.onload = () => setDsContent(String(reader.result || '')); reader.readAsText(f)
    if (!dsName) setDsName(f.name.replace(/\.(csv|json)$/i, ''))
  }
  async function importDataset() {
    if (!dsName.trim()) return toast('请填写数据集名称', 'err')
    if (!dsContent.trim()) return toast('请选择 CSV/JSON 文件', 'err')
    setDsBusy(true)
    try {
      const d = await api.post('/admin/datasets/import', { name: dsName, filename: dsFileName, format: dsFormat, exam: dsExam, content: dsContent })
      toast(`导入成功：${d.imported} 条${d.skipped ? `，跳过 ${d.skipped}` : ''}`)
      setDsName(''); setDsFileName(''); setDsContent('')
      const el = document.getElementById('ds-file') as HTMLInputElement | null; if (el) el.value = ''
      await loadDatasets(); await loadOverview()
    } catch (e: any) { toast(e.message, 'err') } finally { setDsBusy(false) }
  }
  async function delDataset(ds: any) {
    if (ds.system) return toast('系统词库不可删除', 'err')
    if (!confirm(`删除数据集「${ds.name}」及其 ${ds.wordCount} 条词？`)) return
    try { await api.delete('/admin/datasets/' + ds.id); toast('已删除'); loadDatasets(); loadOverview() } catch (e: any) { toast(e.message, 'err') }
  }
  async function previewDataset(ds: any) { try { const d = await api.get('/admin/datasets/' + ds.id + '/words?limit=20'); setPreviewWords(d.items); setPreviewDs(ds) } catch (e: any) { toast(e.message, 'err') } }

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
            <BrandMark size={36} className="shrink-0" />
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
              <StatCard icon="target" label="付费订单" value={ov.kpi.paidOrders || 0} unit="单" tone="green" />
              <StatCard icon="chart" label="今日 AI 调用" value={ov.kpi.aiToday} tone="brand" />
              <StatCard icon="sparkles" label="累计发放积分" value={ov.kpi.pointsIssued} tone="violet" />
              <StatCard icon="clock" label="用户积分余额" value={ov.kpi.pointsBalance} tone="brand" />
              <StatCard icon="layers" label="支付营收" value={`¥${ov.kpi.revenueReal || 0}`} tone="green" />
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

            <div className="grid lg:grid-cols-3 gap-4">
              <div className="card p-5">
                <div className="section-title mb-3">用户画像</div>
                <div className="text-xs text-slate-400 mb-1">目标考试分布</div>
                {(ov.persona?.byExam || []).map((e: any) => <div key={e.exam} className="flex items-center gap-2 text-xs mb-1"><span className="w-16 text-slate-500">{EXAM_LABEL[e.exam] || e.exam}</span><div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-brand-500" style={{ width: `${(e.c / Math.max(1, ov.persona.byExam[0]?.c || 1)) * 100}%` }} /></div><span className="w-8 text-right text-slate-600">{e.c}</span></div>)}
                <div className="text-xs text-slate-400 mt-2 mb-1">CEFR 等级</div>
                <div className="flex flex-wrap gap-1.5">{(ov.persona?.cefr || []).map((c: any) => <span key={c.cefr} className="chip bg-slate-100 text-slate-600">{c.cefr} {c.c}</span>)}</div>
                <div className="text-xs text-slate-400 mt-2 mb-1">转化漏斗</div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">{Object.entries(ov.persona?.funnel || {}).map(([k, v]: any) => <div key={k} className="flex justify-between bg-slate-50 rounded px-2 py-1"><span className="text-slate-500">{({ registered: '注册', onboarded: '已引导', assessed: '已测评', mock: '模考过', active7: '7日活跃', tested: '测评次数' } as any)[k] || k}</span><b className="text-slate-700">{v as any}</b></div>)}</div>
              </div>
              <div className="card p-5">
                <div className="section-title mb-1">访问 IP / 地区</div>
                <div className="text-xs text-slate-400 mb-3">独立 IP {ov.region?.uniqueIps} · 总访问 {ov.region?.totalVisits}</div>
                <div className="space-y-1.5">
                  {(ov.region?.items || []).map((r: any) => <div key={r.ip} className="flex items-center gap-2 text-xs"><span className="font-mono text-slate-600 w-28 truncate">{r.ip}</span><span className="flex-1 text-slate-500 truncate">{r.region}</span><span className="text-slate-400">{r.hits} 次</span></div>)}
                  {!(ov.region?.items || []).length && <div className="text-xs text-slate-400">暂无访问数据</div>}
                </div>
              </div>
              <div className="card p-5">
                <div className="section-title mb-3">社区概览</div>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="bg-slate-50 rounded-xl p-2"><div className="text-2xl font-extrabold text-slate-900">{ov.community?.posts}</div><div className="text-[11px] text-slate-400">帖子总数</div></div>
                  <div className="bg-slate-50 rounded-xl p-2"><div className="text-2xl font-extrabold text-slate-900">{ov.community?.likes}</div><div className="text-[11px] text-slate-400">累计点赞</div></div>
                  <div className="bg-slate-50 rounded-xl p-2"><div className="text-2xl font-extrabold text-slate-900">{ov.community?.todayPosts}</div><div className="text-[11px] text-slate-400">近24h发帖</div></div>
                  <div className="bg-slate-50 rounded-xl p-2"><div className="text-2xl font-extrabold text-slate-900">{ov.persona?.newUsers7}</div><div className="text-[11px] text-slate-400">7日新增</div></div>
                </div>
                <div className="text-xs text-slate-400 mt-3 mb-1">活跃发帖人</div>
                <div className="space-y-1">{(ov.community?.topPosters || []).map((pp: any, i: number) => <div key={i} className="flex justify-between text-xs"><span className="text-slate-600">{pp.name}</span><span className="text-slate-400">{pp.c} 帖</span></div>)}</div>
              </div>
            </div>
          </div>
        )}

        {tab === 'words' && (
          <div className="space-y-4">
            <div className="card p-5">
              <div className="section-title mb-1">上传数据集（JSON / CSV）</div>
              <p className="text-xs text-slate-400 mb-3">结构化文件批量导入。CSV 需含表头（word, meaning, phonetic, pos, exam, difficulty, tags）；JSON 为对象数组或 {"{ words: [...] }"}。</p>
              <div className="flex items-center gap-2 flex-wrap text-xs mb-3">
                <span className="text-slate-400">模板下载：</span>
                <button onClick={() => downloadTemplate('csv')} className="chip bg-brand-50 text-brand-600">CSV 模板</button>
                <button onClick={() => downloadTemplate('json')} className="chip bg-brand-50 text-brand-600">JSON 模板</button>
                <button onClick={() => setShowTpl((v) => !v)} className="chip bg-slate-100 text-slate-500">{showTpl ? '收起示例' : '查看示例'}</button>
              </div>
              {showTpl && (
                <div className="mb-3 grid md:grid-cols-2 gap-3">
                  <div><div className="text-xs font-semibold text-slate-500 mb-1">CSV 模板示例</div><pre className="text-[11px] bg-slate-50 rounded-lg p-2.5 overflow-auto whitespace-pre">{TEMPLATE_CSV}</pre></div>
                  <div><div className="text-xs font-semibold text-slate-500 mb-1">JSON 模板示例</div><pre className="text-[11px] bg-slate-50 rounded-lg p-2.5 overflow-auto whitespace-pre">{TEMPLATE_JSON}</pre></div>
                </div>
              )}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div><label htmlFor="admin-dataset-name" className="label">数据集名称</label><input id="admin-dataset-name" className="input" value={dsName} onChange={(e) => setDsName(e.target.value)} placeholder="如：考研核心词汇 2026" /></div>
                <div><label htmlFor="admin-dataset-exam" className="label">考试</label><select id="admin-dataset-exam" className="input" value={dsExam} onChange={(e) => setDsExam(e.target.value)}><option value="cet4">四级</option><option value="cet6">六级</option><option value="kaoyan">考研</option><option value="toefl">托福</option><option value="ielts">雅思</option></select></div>
                <div><label htmlFor="ds-file" className="label">文件 (.csv/.json)</label><input id="ds-file" type="file" accept=".csv,.json,application/json,text/csv" onChange={onDatasetFile} className="input !py-1.5 text-xs" /></div>
                <div className="flex items-end"><button onClick={importDataset} disabled={dsBusy} className="btn-primary w-full !py-2.5">{dsBusy ? <Spinner className="w-4 h-4" /> : <Icon name="layers" className="w-4 h-4" />}导入数据集</button></div>
              </div>
              {dsFileName && <div className="text-xs text-slate-400 mt-2">已选：{dsFileName}（{dsFormat.toUpperCase()}，{dsContent.length} 字符）</div>}
            </div>
            <div className="card p-5">
              <div className="flex items-center justify-between mb-3"><div className="section-title">数据集列表 <span className="text-sm font-normal text-slate-400">共 {datasets.length} 个</span></div><button onClick={loadDatasets} className="btn-ghost !py-1.5 !px-3 text-xs">刷新</button></div>
              <div className="overflow-x-auto"><table className="w-full text-sm min-w-[680px]">
                <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100"><th className="py-2 pr-3">名称</th><th className="py-2 pr-3">格式</th><th className="py-2 pr-3">考试</th><th className="py-2 pr-3">词条数</th><th className="py-2 pr-3">来源文件</th><th className="py-2 pr-3">创建时间</th><th className="py-2">操作</th></tr></thead>
                <tbody>
                  {datasets.map((ds) => (
                    <tr key={ds.id} className="border-b border-slate-50 last:border-0">
                      <td className="py-2 pr-3 font-semibold text-slate-800">{ds.name}{ds.system && <span className="ml-1 chip bg-slate-800 text-white !py-0 !px-1.5">系统</span>}</td>
                      <td className="py-2 pr-3 text-slate-500 uppercase">{ds.format}</td>
                      <td className="py-2 pr-3 text-slate-500">{ds.exam ? (EXAM_LABEL[ds.exam] || ds.exam) : '-'}</td>
                      <td className="py-2 pr-3 text-slate-700 font-semibold">{ds.wordCount}</td>
                      <td className="py-2 pr-3 text-slate-400 max-w-[160px] truncate">{ds.filename}</td>
                      <td className="py-2 pr-3 text-[11px] text-slate-400">{ds.createdAt}</td>
                      <td className="py-2 whitespace-nowrap"><button onClick={() => previewDataset(ds)} className="text-xs text-brand-600 font-semibold mr-3">预览</button>{!ds.system && <button onClick={() => delDataset(ds)} className="text-xs text-rose-500 font-semibold">删除</button>}</td>
                    </tr>
                  ))}
                  {!datasets.length && <tr><td colSpan={7} className="py-8 text-center text-slate-400">暂无数据集</td></tr>}
                </tbody>
              </table></div>
            </div>
          </div>
        )}

        {tab === 'posts' && (
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
              <div className="section-title">社区管理 <span className="text-sm font-normal text-slate-400">共 {posts.length} 帖</span></div>
              <div className="flex gap-2"><input aria-label="搜索帖子内容或作者" value={postQ} onChange={(e) => setPostQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadPosts(postQ)} placeholder="搜索内容/作者" className="input !py-2 !w-48" /><button onClick={() => loadPosts(postQ)} className="btn-ghost !py-2">搜索</button></div>
            </div>
            <div className="space-y-2.5">
              {posts.map((p) => (
                <div key={p.id} className="rounded-xl border border-slate-100 p-3">
                  <div className="flex items-center gap-2 text-xs mb-1"><b className="text-slate-800">{p.author}</b><span className="text-slate-300">{p.createdAt}</span>{p.hidden && <span className="chip bg-rose-50 text-rose-500">已隐藏</span>}<span className="ml-auto text-slate-400">♥ {p.likes}</span></div>
                  <div className="text-sm text-slate-700 whitespace-pre-wrap">{p.content}</div>
                  <div className="flex gap-3 mt-2"><button onClick={() => toggleHide(p)} className="text-xs text-amber-600 font-semibold">{p.hidden ? '取消隐藏' : '隐藏'}</button><button onClick={() => delPost(p)} className="text-xs text-rose-500 font-semibold">删除</button></div>
                </div>
              ))}
              {!posts.length && <div className="py-8 text-center text-slate-400 text-sm">暂无帖子</div>}
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
              <div className="section-title">订单管理 <span className="text-sm font-normal text-slate-400">共 {orders.length} 单 · 营收 ¥{orders.filter((o) => o.status === 'paid').reduce((a, b) => a + Number(b.amount), 0).toFixed(2)}</span></div>
              <button onClick={loadOrders} className="btn-ghost !py-1.5 !px-3 text-xs">刷新</button>
            </div>
            <div className="overflow-x-auto"><table className="w-full text-sm min-w-[720px]">
              <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100"><th className="py-2 pr-3">订单号</th><th className="py-2 pr-3">商品</th><th className="py-2 pr-3">金额</th><th className="py-2 pr-3">渠道</th><th className="py-2 pr-3">状态</th><th className="py-2 pr-3">用户</th><th className="py-2 pr-3">创建</th><th className="py-2">支付</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-500">{o.id}</td>
                    <td className="py-2 pr-3 text-slate-700">{o.product}</td>
                    <td className="py-2 pr-3 font-semibold text-slate-800">¥{Number(o.amount).toFixed(2)}</td>
                    <td className="py-2 pr-3">{o.provider === 'wechat' ? <span className="chip bg-emerald-50 text-emerald-600">微信</span> : <span className="chip bg-sky-50 text-sky-600">支付宝</span>}</td>
                    <td className="py-2 pr-3"><span className={`chip ${o.status === 'paid' ? 'bg-emerald-50 text-emerald-600' : o.status === 'pending' ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500'}`}>{o.status}</span></td>
                    <td className="py-2 pr-3 text-slate-500">{o.user}</td>
                    <td className="py-2 pr-3 text-[11px] text-slate-400">{o.createdAt}</td>
                    <td className="py-2 text-[11px] text-slate-400">{o.paidAt || '-'}</td>
                  </tr>
                ))}
                {!orders.length && <tr><td colSpan={8} className="py-8 text-center text-slate-400">暂无订单</td></tr>}
              </tbody>
            </table></div>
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
              <div className="flex gap-2"><input aria-label="搜索用户邮箱或昵称" value={userQ} onChange={(e) => setUserQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadUsers(userQ)} placeholder="搜索邮箱/昵称" className="input !py-2 !w-48" /><button onClick={() => loadUsers(userQ)} className="btn-ghost !py-2">搜索</button><button onClick={openNewUser} className="btn-primary !py-2">+ 新增用户</button></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[760px]">
                <thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100"><th className="py-2 pr-3">ID</th><th className="py-2 pr-3">用户</th><th className="py-2 pr-3">目标</th><th className="py-2 pr-3">积分</th><th className="py-2 pr-3">今日AI</th><th className="py-2 pr-3">已学词</th><th className="py-2 pr-3">注册</th><th className="py-2">操作</th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className="border-b border-slate-50 last:border-0">
                      <td className="py-2.5 pr-3 text-slate-400">{u.id}</td>
                      <td className="py-2.5 pr-3"><div className="font-semibold text-slate-800">{u.nickname || '-'}</div><div className="text-[11px] text-slate-400">{u.email}{u.role === 'admin' && <span className="ml-1 chip bg-slate-800 text-white !py-0 !px-1.5">管理员</span>}</div>{u.lastIp && <div className="text-[10px] text-slate-300 font-mono">IP {u.lastIp}</div>}</td>
                      <td className="py-2.5 pr-3 text-slate-500">{u.examGoal ? EXAM_LABEL[u.examGoal] : '-'}</td>
                      
                      <td className="py-2.5 pr-3 font-semibold text-slate-700">{u.points}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{u.aiToday}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{u.learned}</td>
                      <td className="py-2.5 pr-3 text-[11px] text-slate-400">{u.createdAt}</td>
                      <td className="py-2.5 whitespace-nowrap space-x-2"><button onClick={() => viewUser(u)} className="text-xs text-slate-500 font-semibold">详情</button><button aria-busy={userEditLoadingId === u.id} onClick={() => openEditUser(u)} className="text-xs text-brand-600 font-semibold">{userEditLoadingId === u.id ? '加载中…' : '编辑'}</button><button onClick={() => toggleRole(u)} className="text-xs text-brand-600 font-semibold">{u.role === 'admin' ? '取消管理员' : '设为管理员'}</button><button onClick={() => delUser(u)} className="text-xs text-rose-500 font-semibold">删除</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {previewDs && (
        <Modal title={`预览：${previewDs.name}（前 ${previewWords.length} 条）`} onClose={() => { setPreviewDs(null); setPreviewWords([]) }}>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-400 border-b border-slate-100"><th className="py-1.5 pr-3">单词</th><th className="py-1.5 pr-3">词性</th><th className="py-1.5">释义</th></tr></thead>
              <tbody>{previewWords.map((w) => (<tr key={w.id} className="border-b border-slate-50 last:border-0"><td className="py-1.5 pr-3 font-semibold text-slate-800">{w.word}</td><td className="py-1.5 pr-3 text-slate-500">{w.pos}</td><td className="py-1.5 text-slate-600">{w.meaning}</td></tr>))}{!previewWords.length && <tr><td colSpan={3} className="py-6 text-center text-slate-400">空</td></tr>}</tbody>
            </table>
          </div>
        </Modal>
      )}
      {userModal && (
        <Modal title={userModal.id ? '编辑用户' : '新增用户'} onClose={() => setUserModal(null)}>
          <div className="grid grid-cols-2 gap-3">
            {!userModal.id && <><div className="col-span-2"><label htmlFor="admin-user-email" className="label">邮箱 *</label><input id="admin-user-email" type="email" autoComplete="off" className="input" value={userForm.email || ''} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="user@example.com" /></div><div className="col-span-2"><label htmlFor="admin-user-password" className="label">初始密码 *</label><input id="admin-user-password" type="password" autoComplete="new-password" minLength={6} className="input" value={userForm.password || ''} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="至少 6 位" /></div></>}
            <div><label htmlFor="admin-user-nickname" className="label">昵称</label><input id="admin-user-nickname" autoComplete="off" maxLength={80} className="input" value={userForm.nickname || ''} onChange={(e) => setUserForm({ ...userForm, nickname: e.target.value })} /></div>
            <div><label htmlFor="admin-user-exam" className="label">目标考试</label><select id="admin-user-exam" className="input" value={userForm.examGoal ?? ''} onChange={(e) => setUserForm({ ...userForm, examGoal: e.target.value })}><option value="">未设置</option><option value="cet4">四级</option><option value="cet6">六级</option><option value="kaoyan">考研</option><option value="toefl">托福</option><option value="ielts">雅思</option></select></div>
            <div><label htmlFor="admin-user-target" className="label">目标分</label><input id="admin-user-target" inputMode="decimal" className="input" value={userForm.targetScore ?? ''} onChange={(e) => setUserForm({ ...userForm, targetScore: e.target.value })} /></div>
            <div><label htmlFor="admin-user-role" className="label">角色</label><select id="admin-user-role" className="input" value={userForm.role || 'user'} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}><option value="user">普通用户</option><option value="admin">管理员</option></select></div>
          </div>
          <div className="flex justify-end gap-2 mt-5"><button onClick={() => setUserModal(null)} className="btn-ghost">取消</button><button disabled={userSaving} onClick={saveUser} className="btn-primary">{userSaving ? '保存中…' : '保存'}</button></div>
        </Modal>
      )}
      {userDetail && (
        <Modal title="用户详情" onClose={() => setUserDetail(null)}>
          <div className="space-y-3 text-sm">
            <div><div className="text-lg font-bold text-slate-900">{userDetail.user.nickname || '-'}</div><div className="text-xs text-slate-400">{userDetail.user.email} · {userDetail.user.role}</div></div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">积分</div><b className="text-slate-800">{userDetail.user.points}</b></div>
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">状态</div><b className="text-slate-800">{userDetail.user.onboarded ? '已引导' : '未引导'}</b></div>
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">已学词</div><b className="text-slate-800">{userDetail.user.learned}</b></div>
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">待复习</div><b className="text-slate-800">{userDetail.user.due}</b></div>
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">错题</div><b className="text-slate-800">{userDetail.user.wrong}</b></div>
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">模考最佳</div><b className="text-slate-800">{userDetail.user.mockBest}</b></div>
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">邀请人数</div><b className="text-slate-800">{userDetail.user.invited}</b></div>
              <div className="bg-slate-50 rounded-lg p-2"><div className="text-slate-400">目标</div><b className="text-slate-800">{userDetail.user.examGoal ? (EXAM_LABEL[userDetail.user.examGoal] || userDetail.user.examGoal) : '-'}</b></div>
            </div>
            <div className="text-xs text-slate-500">最后登录 IP：<span className="font-mono">{userDetail.user.lastIp || '-'}</span> · 地区：{userDetail.user.region || '-'}</div>
            <div className="text-xs text-slate-500">注册：{userDetail.user.createdAt} · 最后登录：{userDetail.user.lastLoginAt || '-'}</div>
            <div><div className="text-xs text-slate-400 mb-1">近 7 天学习</div><div className="space-y-1">{userDetail.activity?.length ? userDetail.activity.map((a: any) => <div key={a.date} className="flex justify-between text-xs bg-slate-50 rounded px-2 py-1"><span>{a.date}</span><span className="text-slate-500">{a.minutes} 分钟 · 词 {a.words_learned} · 写 {a.writings}</span></div>) : <span className="text-xs text-slate-400">暂无</span>}</div></div>
          </div>
        </Modal>
      )}
      {editSite && (
        <Modal title={editSite.id ? '编辑官网内容' : '新增官网内容'} onClose={() => setEditSite(null)}>
          <div className="grid grid-cols-2 gap-3">
            <div><label htmlFor="admin-site-slot" className="label">类型</label><select id="admin-site-slot" className="input" value={siteForm.slot} onChange={(e) => setSiteForm({ ...siteForm, slot: e.target.value })}><option value="announcement">公告</option><option value="entry">学习入口</option><option value="banner">横幅</option></select></div>
            <div><label htmlFor="admin-site-sort" className="label">排序</label><input id="admin-site-sort" type="number" step="1" className="input" value={siteForm.sort} onChange={(e) => setSiteForm({ ...siteForm, sort: Number(e.target.value) })} /></div>
            <div className="col-span-2"><label htmlFor="admin-site-title" className="label">标题</label><input id="admin-site-title" className="input" value={siteForm.title} onChange={(e) => setSiteForm({ ...siteForm, title: e.target.value })} /></div>
            <div className="col-span-2"><label htmlFor="admin-site-content" className="label">内容</label><textarea id="admin-site-content" className="input resize-none" rows={2} value={siteForm.content} onChange={(e) => setSiteForm({ ...siteForm, content: e.target.value })} /></div>
            <div className="col-span-2"><label htmlFor="admin-site-link" className="label">链接</label><input id="admin-site-link" className="input" value={siteForm.link} onChange={(e) => setSiteForm({ ...siteForm, link: e.target.value })} placeholder="/login 或 /word-sentence" /></div>
            <div className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={!!siteForm.active} onChange={(e) => setSiteForm({ ...siteForm, active: e.target.checked ? 1 : 0 })} id="act" /><label htmlFor="act" className="text-sm text-slate-600">启用</label></div>
          </div>
          <div className="flex justify-end gap-2 mt-5"><button onClick={() => setEditSite(null)} className="btn-ghost">取消</button><button onClick={saveSite} className="btn-primary">保存</button></div>
        </Modal>
      )}
    </div>
  )
}
