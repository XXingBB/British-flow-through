import React from 'react'

const P = ({ d }: { d: string }) => <path d={d} />

export function Icon({ name, className = 'w-5 h-5' }: { name: string; className?: string }) {
  const common = {
    className, fill: 'none', viewBox: '0 0 24 24', stroke: 'currentColor',
    strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
  }
  const icons: Record<string, React.ReactNode> = {
    home: <><P d="M3 10.5 12 3l9 7.5" /><P d="M5 9.5V21h14V9.5" /><P d="M9.5 21v-6h5v6" /></>,
    book: <><P d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z" /><P d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5" /></>,
    pen: <><P d="M12 20h9" /><P d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" /></>,
    chart: <><P d="M4 20V10" /><P d="M10 20V4" /><P d="M16 20v-7" /><P d="M22 20H2" /></>,
    bot: <><rect x="4" y="8" width="16" height="12" rx="3" /><P d="M12 8V4" /><circle cx="9" cy="14" r="1" /><circle cx="15" cy="14" r="1" /><P d="M9.5 17h5" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><P d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></>,
    logout: <><P d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><P d="M16 17l5-5-5-5" /><P d="M21 12H9" /></>,
    send: <><P d="M22 2 11 13" /><P d="M22 2 15 22l-4-9-9-4 20-7Z" /></>,
    check: <P d="M20 6 9 17l-5-5" />,
    x: <><P d="M18 6 6 18" /><P d="M6 6l12 12" /></>,
    arrow: <><P d="M5 12h14" /><P d="M13 6l6 6-6 6" /></>,
    flame: <P d="M12 2c1 3 4 5 4 9a4 4 0 0 1-8 0c0-1.5.6-2.6 1.5-3.6C9 9 9 7 9 7c2 1 3 2 3 2s0-4 0-7Z" />,
    target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><P d="M12 7v5l3 2" /></>,
    sparkles: <><P d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Z" /><P d="M19 14l.9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" /></>,
    user: <><circle cx="12" cy="8" r="4" /><P d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
    menu: <><P d="M4 6h16" /><P d="M4 12h16" /><P d="M4 18h16" /></>,
    chevron: <P d="M9 6l6 6-6 6" />,
    layers: <><P d="M12 3 3 8l9 5 9-5-9-5Z" /><P d="M3 13l9 5 9-5" /></>,
  users: <><P d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><P d="M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z" /><P d="M22 21v-2a4 4 0 0 0-3-3.87" /><P d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><P d="m3 7 9 6 9-6" /></>,
    lock: <><rect x="4" y="11" width="16" height="10" rx="2" /><P d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
    ear: <><P d="M6 8a6 6 0 1 1 12 0c0 3-2 4-2 6a4 4 0 0 1-8 0" /><P d="M9 8a3 3 0 0 1 6 0" /></>,
  }
  return <svg {...common} aria-hidden="true" focusable="false">{icons[name] || icons.sparkles}</svg>
}

export function BrandMark({ size = 36, className = '' }: { size?: number; className?: string }) {
  const markId = React.useId().replace(/:/g, '')
  const blueId = `bft-blue-${markId}`
  const greenId = `bft-green-${markId}`
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" className={className} role="img" aria-label="British Flow Through">
      <defs>
        <linearGradient id={blueId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5c85fb" />
          <stop offset="1" stopColor="#1a31b8" />
        </linearGradient>
        <linearGradient id={greenId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#6ee7b7" />
          <stop offset="1" stopColor="#10b981" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${blueId})`} />
      <path d="M104 120 C 200 54 320 54 408 118" fill="none" stroke={`url(#${greenId})`} strokeWidth="30" strokeLinecap="round" />
      <rect x="170" y="150" width="56" height="272" rx="28" fill="#ffffff" />
      <path d="M226 150 H292 A66 66 0 0 1 292 282 H226 Z" fill="#ffffff" />
      <path d="M226 282 H304 A70 70 0 0 1 304 422 H226 Z" fill="#ffffff" />
      <ellipse cx="288" cy="216" rx="30" ry="30" fill="#2a49cf" />
      <ellipse cx="294" cy="352" rx="34" ry="34" fill="#2a49cf" />
    </svg>
  )
}

export function Spinner({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.4 0 0 5.4 0 12h4Z" />
    </svg>
  )
}

export function ProgressRing({ value, size = 132, stroke = 12, label, sub, tone = 'brand' }: { value: number; size?: number; stroke?: number; label?: string; sub?: string; tone?: 'brand' | 'green' }) {
  const ringId = React.useId().replace(/:/g, '')
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, value))
  const off = c - (v / 100) * c
  const green = tone === 'green'
  const gradId = `prg-${ringId}`
  const innerR = r - stroke / 2 - 1
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      {green && (
        <div className="absolute rounded-full" style={{
          width: innerR * 2, height: innerR * 2,
          background: 'radial-gradient(circle at 50% 38%, #34d399 0%, #10b981 45%, #047857 100%)',
          boxShadow: 'inset 0 2px 10px rgba(255,255,255,.28)',
        }} />
      )}
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke={green ? 'rgba(255,255,255,.28)' : '#eef2ff'} strokeWidth={stroke} fill="none" />
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            {green
              ? <><stop offset="0%" stopColor="#d1fae5" /><stop offset="100%" stopColor="#10b981" /></>
              : <><stop offset="0%" stopColor="#5c85fb" /><stop offset="100%" stopColor="#203fe0" /></>}
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#${gradId})`} strokeWidth={stroke} fill="none"
          strokeDasharray={c} strokeDashoffset={off} strokeLinecap="round" style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.4,.2,.2,1)' }} />
      </svg>
      <div className="absolute text-center">
        <div className={`text-2xl font-extrabold ${green ? 'text-white drop-shadow' : 'text-slate-900'}`}>{label ?? `${Math.round(v)}%`}</div>
        {sub && <div className={`text-xs mt-0.5 ${green ? 'text-white/80' : 'text-slate-400'}`}>{sub}</div>}
      </div>
    </div>
  )
}

const RADAR_AXES: { key: string; label: string }[] = [
  { key: 'vocabulary', label: '词汇' },
  { key: 'listening', label: '听力' },
  { key: 'speaking', label: '口语' },
  { key: 'writing', label: '写作' },
  { key: 'reading', label: '阅读' },
  { key: 'grammar', label: '语法' },
]

export function Radar({ data, size = 260 }: { data: Record<string, number>; size?: number }) {
  const cx = size / 2, cy = size / 2, R = size * 0.34
  const n = RADAR_AXES.length
  const pt = (i: number, ratio: number) => {
    const ang = (Math.PI * 2 * i) / n - Math.PI / 2
    return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio]
  }
  const rings = [0.25, 0.5, 0.75, 1]
  const poly = (ratio: number) => RADAR_AXES.map((_, i) => pt(i, ratio).join(',')).join(' ')
  const valuePoints = RADAR_AXES.map((a, i) => pt(i, Math.max(0.06, Math.min(1, (data[a.key] || 0) / 100))).join(',')).join(' ')
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="mx-auto max-w-full h-auto" role="img" aria-label={RADAR_AXES.map(a => `${a.label} ${data[a.key] || 0}`).join('，')}>
      {rings.map((r, i) => <polygon key={i} points={poly(r)} fill="none" stroke="#e6ebfb" strokeWidth="1" />)}
      {RADAR_AXES.map((_, i) => {
        const [x, y] = pt(i, 1)
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#e6ebfb" strokeWidth="1" />
      })}
      <polygon points={valuePoints} fill="rgba(53,93,245,.18)" stroke="#355df5" strokeWidth="2" />
      {RADAR_AXES.map((a, i) => {
        const [x, y] = pt(i, 1.16)
        return <text key={a.key} x={x} y={y} textAnchor="middle" dominantBaseline="middle" className="fill-slate-400" style={{ fontSize: 11 }}>{a.label}</text>
      })}
    </svg>
  )
}

export function StatCard({ icon, label, value, unit, tone = 'brand' }: { icon: string; label: string; value: React.ReactNode; unit?: string; tone?: string }) {
  const tones: Record<string, string> = {
    brand: 'bg-brand-50 text-brand-600', flame: 'bg-orange-50 text-orange-500',
    green: 'bg-emerald-50 text-emerald-600', violet: 'bg-violet-50 text-violet-600',
  }
  return (
    <div className="card min-w-0 p-3 sm:p-4 flex items-center gap-2 sm:gap-3">
      <div className={`w-8 h-8 sm:w-11 sm:h-11 shrink-0 rounded-xl grid place-items-center ${tones[tone] || tones.brand}`}><Icon name={icon} /></div>
      <div className="min-w-0">
        <div className="text-xs text-slate-400">{label}</div>
        <div className="text-lg sm:text-xl break-words font-extrabold text-slate-900 leading-tight">{value}{unit && <span className="text-sm font-semibold text-slate-400 ml-0.5">{unit}</span>}</div>
      </div>
    </div>
  )
}

export function Empty({ text = '暂无数据' }: { text?: string }) {
  return <div className="py-14 text-center text-slate-400 text-sm">{text}</div>
}

// 轻量 toast
export function toast(msg: string, type: 'ok' | 'err' = 'ok') {
  const el = document.createElement('div')
  el.textContent = msg
  el.style.cssText = `position:fixed;left:50%;top:20px;transform:translateX(-50%) translateY(-8px);z-index:9999;
    background:${type === 'ok' ? '#101828' : '#e11d48'};color:#fff;padding:10px 18px;border-radius:12px;
    font-size:14px;font-weight:600;box-shadow:0 10px 30px -10px rgba(0,0,0,.5);opacity:0;transition:all .25s`
  document.body.appendChild(el)
  requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'translateX(-50%) translateY(0)' })
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(-50%) translateY(-8px)'; setTimeout(() => el.remove(), 300) }, 2200)
}
