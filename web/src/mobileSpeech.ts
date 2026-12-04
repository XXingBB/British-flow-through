import { Capacitor, registerPlugin } from '@capacitor/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from './components/ui'
import { isNativeApp } from './platform'

const nativeTts = isNativeApp && Capacitor.getPlatform() === 'android'
const speechPlugin = registerPlugin<{
  speak(options: { text: string; lang: string; rate: number }): Promise<void>
  stop(): Promise<void>
}>('BftSpeech')

interface RecognitionResultEvent {
  resultIndex: number
  results: ArrayLike<ArrayLike<{ transcript: string }>>
}

export interface BrowserSpeechRecognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: RecognitionResultEvent) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start(): void
  abort(): void
}

type RecognitionConstructor = new () => BrowserSpeechRecognition

export function getBrowserSpeechRecognition() {
  if (isNativeApp) return undefined
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  return browser.SpeechRecognition || browser.webkitSpeechRecognition
}

let cancelBrowserPlayback: (() => void) | undefined

function stopBrowserPlayback() {
  cancelBrowserPlayback?.()
  window.speechSynthesis?.cancel()
}

function speakInBrowser(text: string, lang: string, rate: number) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    return Promise.reject(new Error('当前浏览器不支持语音播放'))
  }

  stopBrowserPlayback()
  return new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = lang
    utterance.rate = rate
    const voices = window.speechSynthesis.getVoices()
    utterance.voice = voices.find((voice) => voice.lang === lang) ?? voices.find((voice) => voice.lang.startsWith('en')) ?? null

    function finish(message?: string) {
      if (cancelBrowserPlayback === cancel) cancelBrowserPlayback = undefined
      utterance.onend = null
      utterance.onerror = null
      if (message) reject(new Error(message))
      else resolve()
    }
    const cancel = () => finish()
    cancelBrowserPlayback = cancel
    utterance.onend = cancel
    utterance.onerror = (event) => finish(event.error === 'canceled' || event.error === 'interrupted'
      ? undefined
      : '语音播放失败，请检查浏览器语音设置后重试')
    try {
      window.speechSynthesis.speak(utterance)
    } catch {
      finish('语音播放失败，请检查浏览器语音设置后重试')
    }
  })
}

export function useSpeechPlayback() {
  const [playingText, setPlayingText] = useState<string | null>(null)
  const version = useRef(0)
  const cancel = useCallback(() => {
    ++version.current
    if (nativeTts) void speechPlugin.stop().catch(() => {})
    else stopBrowserPlayback()
  }, [])
  const stop = useCallback(() => {
    cancel()
    setPlayingText(null)
  }, [cancel])

  useEffect(() => cancel, [cancel])

  async function play(text: string, lang: string, rate: number) {
    const request = ++version.current
    setPlayingText(text)
    try {
      if (nativeTts) await speechPlugin.speak({ text, lang, rate })
      else await speakInBrowser(text, lang, rate)
    } catch (error) {
      if (request !== version.current) return
      const message = nativeTts
        ? '语音播放失败，请在手机系统设置中启用文字转语音并安装英语语音后重试'
        : error instanceof Error ? error.message : '语音播放失败，请重试'
      toast(message, 'err')
    } finally {
      if (request === version.current) setPlayingText(null)
    }
  }

  return { play, stop, playingText }
}
