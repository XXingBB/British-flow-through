// 发音适配：原生 TTS 插件优先，否则 Web speechSynthesis
function plugin(): any {
  try { return (window as any).Capacitor?.Plugins?.TextToSpeech } catch { return null }
}
export interface VoiceInfo { lang: string; name: string }
export async function listVoices(): Promise<VoiceInfo[]> {
  const p = plugin()
  if (p?.getSupportedVoices) {
    try {
      const r = await p.getSupportedVoices()
      const arr = r?.voices || r || []
      return arr.filter((v: any) => String(v.lang || v.language || '').toLowerCase().startsWith('en'))
        .map((v: any) => ({ lang: v.lang || v.language || '', name: v.name || v.voiceURI || '' }))
    } catch {}
  }
  if ('speechSynthesis' in window) {
    return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en')).map((v) => ({ lang: v.lang, name: v.name }))
  }
  return []
}

export function speak({ text, locale = 'en-GB', rate = 0.95 }: { text: string; locale?: string; rate?: number }): Promise<void> {
  const p = plugin()
  if (p?.speak) {
    return Promise.resolve(p.stop?.()).then(() => p.speak({ text, lang: locale, rate, category: 'playback' })).then(() => {})
  }
  if (!('speechSynthesis' in window)) return Promise.reject(new Error('当前设备不支持发音'))
  window.speechSynthesis.cancel()
  return new Promise((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(text)
    u.lang = locale; u.rate = rate
    const voices = window.speechSynthesis.getVoices()
    const v = voices.find((x) => x.lang === locale) || voices.find((x) => x.lang.startsWith(locale.slice(0, 2)))
    if (v) u.voice = v
    u.onend = () => resolve()
    u.onerror = () => reject(new Error('播放失败'))
    window.speechSynthesis.speak(u)
  })
}

export function stop() {
  try { plugin()?.stop?.() } catch {}
  try { window.speechSynthesis?.cancel() } catch {}
}
