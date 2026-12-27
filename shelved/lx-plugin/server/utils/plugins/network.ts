/**
 * 插件网络访问的统一入口，服务端只有这里允许发起任意外部请求。
 *
 * 插件是管理员从网络加进来的第三方代码，按不可信输入处理：只放行 http/https，
 * 逐跳校验重定向目标，拒绝环回与内网地址（DNS 名称会先解析再校验全部结果）。
 *
 * 注意：域名在预检与 fetch 之间仍可能被重新解析（DNS rebinding），这里不做
 * 连接级固定 IP。该接口只对已登录管理员开放，风险面是管理员自己引入的插件。
 */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

const MAX_REDIRECTS = 5
const PLUGIN_DOWNLOAD_LIMIT = 512 * 1024
const PLUGIN_REQUEST_LIMIT = 8 * 1024 * 1024

const ALLOW_PRIVATE = process.env.LYRICPOST_PLUGIN_ALLOW_PRIVATE === '1'

/** 内网与保留网段，纯字符串判断，不引入 ipaddr.js。 */
function isPrivateAddress(address: string): boolean {
  const version = isIP(address)
  if (version === 4) {
    const parts = address.split('.').map(Number)
    const [a, b] = parts
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }
  if (version === 6) {
    const value = address.toLowerCase()
    if (value === '::' || value === '::1') return true
    if (value.startsWith('fc') || value.startsWith('fd')) return true
    if (value.startsWith('fe80')) return true
    const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isPrivateAddress(mapped[1])
    return false
  }
  return true
}

export class PluginNetworkError extends Error {}

/** 校验并返回规范化 URL；任何不合规都直接抛错。 */
export async function assertPublicUrl(input: string): Promise<URL> {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new PluginNetworkError('插件地址不是合法 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PluginNetworkError('插件地址只支持 http/https')
  }
  if (url.username || url.password) throw new PluginNetworkError('插件地址不能带账号密码')
  if (input.length > 8192) throw new PluginNetworkError('插件地址过长')
  if (ALLOW_PRIVATE) return url

  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost')) throw new PluginNetworkError('插件地址不能指向本机')
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new PluginNetworkError('插件地址不能指向内网')
    return url
  }
  let addresses: { address: string }[]
  try {
    addresses = await lookup(host, { all: true })
  } catch {
    throw new PluginNetworkError(`无法解析插件域名：${host}`)
  }
  if (!addresses.length || addresses.some((item) => isPrivateAddress(item.address))) {
    throw new PluginNetworkError('插件地址不能指向内网')
  }
  return url
}

/** 读取响应体，超过上限立即中断。 */
async function readLimited(response: Response, limit: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new PluginNetworkError('响应体超过大小上限')
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const merged = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

function stripPrivateHeaders(headers: Headers, current: URL, next: URL) {
  if (current.origin === next.origin) return
  for (const name of ['authorization', 'cookie', 'referer', 'x-api-key']) headers.delete(name)
}

/** 下载插件脚本源码。 */
export async function downloadPluginSource(rawUrl: string): Promise<string> {
  let url = await assertPublicUrl(rawUrl)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { 'user-agent': 'BaaaiZe-LyricPost/plugin-loader', accept: 'application/javascript,text/plain,*/*' },
      signal: AbortSignal.timeout(15_000)
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw new PluginNetworkError('插件地址返回了无目标的重定向')
      url = await assertPublicUrl(new URL(location, url).toString())
      continue
    }
    if (!response.ok) throw new PluginNetworkError(`插件地址返回 HTTP ${response.status}`)
    const bytes = await readLimited(response, PLUGIN_DOWNLOAD_LIMIT)
    return new TextDecoder().decode(bytes)
  }
  throw new PluginNetworkError('插件地址重定向次数过多')
}

export interface SandboxRequestOptions {
  method?: string
  headers?: Record<string, string>
  body?: Uint8Array
  timeout?: number
  signal?: AbortSignal
}

/** 插件运行时发起的 HTTP 请求（lx.request / axios adapter 走这里）。 */
export async function sandboxRequest(rawUrl: string, options: SandboxRequestOptions = {}) {
  let url = await assertPublicUrl(rawUrl)
  const method = (options.method || 'GET').toUpperCase()
  const headers = new Headers()
  for (const [key, value] of Object.entries(options.headers || {})) {
    if (typeof value === 'string') headers.set(key, value)
  }
  let body = options.body && method !== 'GET' && method !== 'HEAD' ? options.body : undefined
  const timeout = AbortSignal.timeout(Math.min(Math.max(options.timeout || 15_000, 1_000), 20_000))
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(url, {
      method,
      headers,
      body: body as BodyInit | undefined,
      redirect: 'manual',
      signal
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw new PluginNetworkError(`HTTP ${response.status} 缺少 Location`)
      const next = await assertPublicUrl(new URL(location, url).toString())
      stripPrivateHeaders(headers, url, next)
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        body = undefined
        headers.delete('content-type')
      }
      url = next
      continue
    }
    const bytes = await readLimited(response, PLUGIN_REQUEST_LIMIT)
    const responseHeaders: Record<string, string> = {}
    response.headers.forEach((value, key) => { responseHeaders[key] = value })
    return { status: response.status, headers: responseHeaders, bytes }
  }
  throw new PluginNetworkError('重定向次数过多')
}
