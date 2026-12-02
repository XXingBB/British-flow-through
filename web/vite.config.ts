import { defineConfig } from 'vite'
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

export default defineConfig({
  plugins: [react(), versionedOfflineCache],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
})
