import { CapacitorHttp } from '@capacitor/core'
import { isNativeApp, mobileApiOrigin } from './platform'

type ApiReply = Pick<Response, 'status' | 'ok' | 'json'>
type Options = { method: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal }

export async function sendApi(path: string, { method, headers, body, signal }: Options): Promise<ApiReply> {
  const route = '/api' + path
  if (!isNativeApp) {
    return fetch(route, {
      method, headers, signal, credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  // Native requests use the OS cookie jar for the existing HttpOnly refresh session.
  // Keep the transport scoped to this API and leave the WebView's fetch untouched.
  const auth = path.startsWith('/auth/')
  const { status, data } = await CapacitorHttp.request({
    url: mobileApiOrigin + route,
    method, headers, data: body,
    disableRedirects: true,
    responseType: 'json',
    connectTimeout: auth ? 6_000 : 10_000,
    readTimeout: path === '/auth/send-code' ? 20_000 : auth ? 10_000 : 90_000,
  })
  return { status, ok: status >= 200 && status < 300, json: async () => data }
}
