import { isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'

/**
 * 图片代理：给跨域无 CORS 的音乐平台封面（如 y.gtimg.cn / music.126.net）
 * 加上 Access-Control-Allow-Origin，供 AMLL 动态背景 setAlbum(crossOrigin=anonymous) 加载。
 * 仅放行白名单音乐图片域名，并拒绝内网地址，防 SSRF。
 */

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 15000
const MAX_REDIRECTS = 5

// 音乐平台封面/图片 CDN 白名单（按后缀匹配）
const ALLOWED_HOST_SUFFIXES = [
  'y.gtimg.cn',
  'y.qq.com',
  'qpic.cn',
  'music.126.net',
  'migu.cn',
  'musicapp.migu.cn'
]

const isAllowedHost = (hostname: string): boolean => {
  const h = hostname.toLowerCase()
  return ALLOWED_HOST_SUFFIXES.some((suffix) => h === suffix || h.endsWith('.' + suffix))
}

// 内网/保留地址判定（ipaddr.js 的 unicast 简化版，覆盖常见私网/回环/链路本地段）
const isPrivateAddress = (address: string): boolean => {
  const v4 = address.split('.').map((n) => Number(n))
  if (v4.length === 4 && v4.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = v4
    if (a === 10) return true
    if (a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 0) return true
    return false
  }
  // IPv6 简化：回环/链路本地/唯一本地/站点本地/未指定
  const lower = address.toLowerCase()
  if (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fec0:') ||
    lower.startsWith('ff')
  ) {
    return true
  }
  return false
}

const getReferer = (hostname: string): string => {
  const h = hostname.toLowerCase()
  if (h === 'y.gtimg.cn' || h.endsWith('.y.gtimg.cn') || h === 'y.qq.com' || h.endsWith('.y.qq.com')) {
    return 'https://y.qq.com/'
  }
  if (h === 'music.126.net' || h.endsWith('.music.126.net')) return 'https://music.163.com/'
  if (h.endsWith('.migu.cn') || h.endsWith('.musicapp.migu.cn')) return 'https://y.migu.cn/'
  return ''
}

const validateUrl = async (url: URL) => {
  if (url.username || url.password) {
    throw createError({ statusCode: 400, message: '图片URL不能包含用户名或密码' })
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    throw createError({ statusCode: 403, message: '不允许代理本机地址' })
  }
  if (!isAllowedHost(hostname)) {
    throw createError({ statusCode: 403, message: '该图片域名不在白名单内' })
  }
  const directIp = isIP(hostname)
  if (directIp) {
    if (isPrivateAddress(hostname)) {
      throw createError({ statusCode: 403, message: '不允许代理内网地址' })
    }
    return
  }
  const addrs = await lookup(hostname, { all: true })
  for (const addr of addrs) {
    if (isPrivateAddress(addr.address)) {
      throw createError({ statusCode: 403, message: `该域名解析到内网地址(${addr.address})，不允许代理` })
    }
  }
}

const requestOnce = (targetUrl: string, headers: Record<string, string>, timeoutMs: number) => {
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const url = new URL(targetUrl)
    const client = url.protocol === 'https:' ? https : http
    const req = client.request(targetUrl, { method: 'GET', headers }, (res) => resolve(res))
    req.on('error', reject)
    req.setTimeout(timeoutMs, () => req.destroy(new Error('图片请求超时')))
    req.end()
  })
}

const fetchImage = async (imageUrl: string): Promise<{ contentType: string; buffer: Buffer }> => {
  let currentUrl = imageUrl
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
    const url = new URL(currentUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('不支持的协议')
    await validateUrl(url)

    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'image/webp,image/apng,image/*,*/*;q=0.8'
    }
    const referer = getReferer(url.hostname)
    if (referer) headers.Referer = referer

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
      throw new Error(`图片请求失败: HTTP ${status}`)
    }
    const contentType = res.headers['content-type'] || ''
    if (!contentType.startsWith('image/')) {
      res.destroy()
      throw new Error('响应不是图片类型')
    }
    const contentLength = Number(res.headers['content-length'] || 0)
    if (contentLength > MAX_IMAGE_BYTES) {
      res.destroy()
      throw createError({ statusCode: 413, message: '图片文件过大' })
    }

    const chunks: Buffer[] = []
    let loaded = 0
    for await (const chunk of res) {
      const buf = chunk as Buffer
      loaded += buf.length
      if (loaded > MAX_IMAGE_BYTES) {
        res.destroy()
        throw createError({ statusCode: 413, message: '图片文件过大' })
      }
      chunks.push(buf)
    }
    return { contentType, buffer: Buffer.concat(chunks) }
  }
  throw new Error('重定向次数过多')
}

export default defineEventHandler(async (event) => {
  const imageUrl = getQuery(event).url
  if (!imageUrl) throw createError({ statusCode: 400, message: '缺少图片URL参数' })

  try {
    const { contentType, buffer } = await fetchImage(String(imageUrl))
    setHeader(event, 'Content-Type', contentType)
    setHeader(event, 'Cache-Control', 'public, max-age=3600')
    setHeader(event, 'Access-Control-Allow-Origin', '*')
    return new Uint8Array(buffer)
  } catch (error: any) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      console.warn(`图片代理已拒绝 [${error.statusCode}]`, imageUrl, error.message)
      throw error
    }
    console.error('图片代理失败:', imageUrl, error)
    throw createError({ statusCode: 500, message: `图片获取失败: ${error?.message || '未知错误'}` })
  }
})
