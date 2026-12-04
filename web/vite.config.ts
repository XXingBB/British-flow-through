import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const versionedOfflineCache = {
  name: 'bft-versioned-offline-cache',
  writeBundle(_options: unknown, bundle: Record<string, any>) {
    const workerPath = fileURLToPath(new URL('./dist/sw.js', import.meta.url))
    const worker = readFileSync(workerPath, 'utf8')
    const hash = createHash('sha256')
    hash.update(worker)
    for (const [name, output] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
      hash.update(name)
      hash.update(output.type === 'chunk' ? output.code : output.source)
    }
    writeFileSync(workerPath, worker.replace('__BFT_BUILD_ID__', hash.digest('hex').slice(0, 16)))
  },
}

const mobileHtml = {
  name: 'bft-mobile-html',
  transformIndexHtml: (html: string) => html.replace(/^\s*<link rel="(?:icon|manifest|apple-touch-icon)"[^>]*>\r?\n/gm, ''),
}

export default defineConfig(({ mode }) => {
  const mobile = mode === 'mobile'
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const mobileApi = env.VITE_MOBILE_API_URL
  if (mobile && mobileApi) {
    const url = new URL(mobileApi)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('VITE_MOBILE_API_URL must be an HTTPS origin, without /api, a query or credentials.')
    }
  }
  return {
    plugins: [react(), mobile ? mobileHtml : versionedOfflineCache],
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/api': { target: 'http://localhost:4000', changeOrigin: true },
      },
    },
    build: { outDir: mobile ? 'dist-mobile' : 'dist', copyPublicDir: !mobile, sourcemap: false },
  }
})
