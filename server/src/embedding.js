// 本地 embedding 封装（RAG）
// 使用 @xenova/transformers 在 CPU 上离线运行 Xenova/bge-small-zh-v1.5（512 维，CLS 池化 + 归一化）。
// 设计要点：
//  - 模型单例懒加载：服务启动时不下载、不阻塞；首次检索才加载。
//  - 加载/推理失败不抛出到调用方（rag.js 会捕获降级），但会记录原因，便于 /system/status 展示。
//  - 模型文件缓存在 <root>/.cache/transformers，第二次及以后可离线使用。
import path from 'node:path'
import config from './config.js'

export const EMBED_MODEL = process.env.RAG_MODEL || 'Xenova/bge-small-zh-v1.5'
export const EMBED_DIM = Number(process.env.RAG_EMBED_DIM || 512)

const CACHE_DIR = process.env.RAG_CACHE_DIR || path.join(config.root, '.cache', 'transformers')
// 模型下载源：默认使用 hf-mirror 镜像（国内更稳定），可用 RAG_MODEL_HOST 覆盖为 https://huggingface.co
const MODEL_HOST = process.env.RAG_MODEL_HOST || 'https://hf-mirror.com'

let extractorPromise = null
let loadError = null

async function getExtractor() {
  if (loadError) throw loadError
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const mod = await import('@xenova/transformers')
      const { pipeline, env } = mod
      // 本地缓存目录，保证离线可用与可重复
      env.cacheDir = CACHE_DIR
      env.allowLocalModels = true
      env.allowRemoteModels = true
      // 下载源（镜像），避免直连 huggingface 不稳定
      env.remoteHost = MODEL_HOST
      env.remotePathTemplate = '{model}/resolve/{revision}/'
      // 服务端进程单线程推理即可，避免额外线程池争用
      if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1
      const extractor = await pipeline('feature-extraction', EMBED_MODEL, { quantized: true })
      return extractor
    })().catch((e) => {
      loadError = e
      extractorPromise = null
      throw e
    })
  }
  return extractorPromise
}

/** 预热模型（可选）。返回 true 表示可用。 */
export async function warmup() {
  try {
    await getExtractor()
    return true
  } catch {
    return false
  }
}

/** 将文本编码为归一化向量；空文本返回 null。 */
export async function embed(text) {
  const t = String(text == null ? '' : text).trim()
  if (!t) return null
  const extractor = await getExtractor()
  const out = await extractor(t, { pooling: 'cls', normalize: true })
  // out.data: Float32Array，长度应为 EMBED_DIM
  const data = Array.from(out.data, (x) => (Number.isFinite(x) ? x : 0))
  if (data.length !== EMBED_DIM) {
    throw new Error(`embedding 维度不符：期望 ${EMBED_DIM}，实际 ${data.length}`)
  }
  return data
}

export function embeddingStatus() {
  return {
    model: EMBED_MODEL,
    dim: EMBED_DIM,
    cacheDir: CACHE_DIR,
    modelHost: MODEL_HOST,
    ready: Boolean(extractorPromise) && !loadError,
    error: loadError ? String(loadError.message || loadError) : null,
  }
}
