import { isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'

/**
 * 音频代理：客户端做视频导出时需要用 WebAudio 解码整首歌，
 * 第三方播放链（QQ / 网易云）大多不带 CORS，直接 fetch 会被拦。
 * 这里把同一段字节以同源方式转发一次（仅放行音频类型，拒绝内网地址，防 SSRF）。
 */

const MAX_AUDIO_BYTES = 40 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 30000
const MAX_REDIRECTS = 5

const isPrivateAddress = (address: string): boolean => {
  const v4 = address.split('.').map((n) => Number(n))
  if (v4.length === 4 && v4.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = v4
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    return false
  }
  const lower = address.toLowerCase()
  return (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fec0:') ||
    lower.startsWith('ff')
  )
}

const validateUrl = async (url: URL) => {
  if (url.username || url.password) {
    throw createError({ statusCode: 400, message: '音频URL不能包含用户名或密码' })
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    throw createError({ statusCode: 403, message: '不允许代理本机地址' })
  }
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw createError({ statusCode: 403, message: '不允许代理内网地址' })
    }
    return
  }
  const addrs = await lookup(hostname, { all: true })
  for (const addr of addrs) {
    if (isPrivateAddress(addr.address)) {
      throw createError({ statusCode: 403, message: '该域名解析到内网地址，不允许代理' })
    }
  }
}

const requestOnce = (targetUrl: string, headers: Record<string, string>, timeoutMs: number) => {
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const url = new URL(targetUrl)
    const client = url.protocol === 'https:' ? https : http
    const req = client.request(targetUrl, { method: 'GET', headers }, (res) => resolve(res))
    req.on('error', reject)
    req.setTimeout(timeoutMs, () => req.destroy(new Error('音频请求超时')))
    req.end()
  })
}

const fetchAudio = async (audioUrl: string): Promise<{ contentType: string; buffer: Buffer }> => {
  let currentUrl = audioUrl
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
    const url = new URL(currentUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('不支持的协议')
    await validateUrl(url)

    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'audio/*,*/*;q=0.8'
    }
    const host = url.hostname.toLowerCase()
    if (host.endsWith('qq.com') || host.endsWith('gtimg.cn')) headers.Referer = 'https://y.qq.com/'
    if (host.endsWith('126.net') || host.endsWith('163.com')) headers.Referer = 'https://music.163.com/'
    if (host.endsWith('migu.cn')) headers.Referer = 'https://y.migu.cn/'

    const res = await requestOnce(currentUrl, headers, REQUEST_TIMEOUT_MS)
    const status = res.statusCode || 0

    if (status >= 300 && status < 400 && res.headers.location) {
      res.destroy()
      if (redirect === MAX_REDIRECTS) throw new Error('重定向次数过多')
      currentUrl = new URL(res.headers.location, currentUrl).toString()
      continue
    }
    if (status !== 200) {
      res.destroy()
      throw new Error(`音频请求失败: HTTP ${status}`)
    }
    const contentType = String(res.headers['content-type'] || '')
    if (!/audio\/|application\/octet-stream|video\/mp4/.test(contentType)) {
      res.destroy()
      throw new Error('响应不是音频类型')
    }
    const contentLength = Number(res.headers['content-length'] || 0)
    if (contentLength > MAX_AUDIO_BYTES) {
      res.destroy()
      throw createError({ statusCode: 413, message: '音频文件过大' })
    }

    const chunks: Buffer[] = []
    let loaded = 0
    for await (const chunk of res) {
      const buf = chunk as Buffer
      loaded += buf.length
      if (loaded > MAX_AUDIO_BYTES) {
        res.destroy()
        throw createError({ statusCode: 413, message: '音频文件过大' })
      }
      chunks.push(buf)
    }
    return { contentType: contentType || 'audio/mpeg', buffer: Buffer.concat(chunks) }
  }
  throw new Error('重定向次数过多')
}

export default defineEventHandler(async (event) => {
  const audioUrl = getQuery(event).url
  if (!audioUrl) throw createError({ statusCode: 400, message: '缺少音频URL参数' })

  try {
    const { contentType, buffer } = await fetchAudio(String(audioUrl))
    setHeader(event, 'Content-Type', contentType)
    setHeader(event, 'Cache-Control', 'public, max-age=3600')
    setHeader(event, 'Access-Control-Allow-Origin', '*')
    return new Uint8Array(buffer)
  } catch (error: any) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      console.warn(`音频代理已拒绝 [${error.statusCode}]`, audioUrl, error.message)
      throw error
    }
    console.error('音频代理失败:', audioUrl, error)
    throw createError({ statusCode: 500, message: `音频获取失败: ${error?.message || '未知错误'}` })
  }
})
