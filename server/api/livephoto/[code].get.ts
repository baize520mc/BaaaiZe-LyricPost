import { cleanupExpired, getJobByCode } from '../../utils/livephoto/store'

const KINDS = ['motion', 'still', 'mov', 'pvt'] as const
const EMPTY_FILES = { motion: null, still: null, mov: null, pvt: null } as const

/**
 * 查码接口。
 *
 * 注意：**任何情况都返回 200 + JSON**，包括「码不存在 / 已过期 / 还没打包完」。
 * 原因：iPhone 快捷指令的「获取 URL 内容」遇到非 2xx 或非 JSON 响应时只会报
 * 「无法将多信息文本转换为字典」，用户完全看不出是「码过期了」；而 200 + 固定
 * 的 `files` 结构能让快捷指令的「获取字典值」稳定拿到 null 或字符串。
 * 前端轮询也靠 `ok` / `status` 判断，不依赖状态码。
 */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const raw = getRouterParam(event, 'code') || ''
  const code = normalizeCode(raw)
  cleanupExpired()
  const job = code ? getJobByCode(code) : null

  if (!job) {
    return {
      ok: false,
      code,
      status: 'missing',
      message: '短码不存在或已过期',
      progress: 0,
      error: null,
      template: null,
      lineText: null,
      lineStart: null,
      lineEnd: null,
      expiresAt: null,
      files: EMPTY_FILES,
      kinds: KINDS
    }
  }

  // 返回绝对地址：快捷指令里「获取 URL 内容」可以直接用，不用自己拼域名
  const origin = getRequestURL(event).origin
  const base = `${origin}/api/livephoto/file/${job.code}`
  return {
    ok: true,
    code: job.code,
    status: job.status,
    progress: job.progress,
    error: job.error,
    template: job.template,
    lineText: job.lineText,
    lineStart: job.lineStart,
    lineEnd: job.lineEnd,
    expiresAt: job.expiresAt,
    files: {
      motion: job.motionPath ? `${base}/motion` : null,
      still: job.jpgPath ? `${base}/still` : null,
      mov: job.movPath ? `${base}/mov` : null,
      pvt: job.pvtPath ? `${base}/pvt` : null
    },
    kinds: KINDS
  }
})

function normalizeCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
}
