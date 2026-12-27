/**
 * QuickJS 沙箱：把插件脚本放进独立 VM 执行，只通过显式桥接方法访问宿主。
 *
 * 每次操作新建一个 context，结束后立即 dispose：插件无法跨请求残留状态，
 * 一次超时或崩溃也不会污染下一次。
 */
import { createHash, createCipheriv, publicEncrypt, constants, randomBytes } from 'node:crypto'
import { gunzipSync, deflateSync, inflateSync } from 'node:zlib'
import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSWASMModule
} from 'quickjs-emscripten-core'
import { PLUGIN_PRELUDE_GZIP_BASE64 } from './prelude.generated'
import { sandboxRequest } from './network'
import type { PluginProtocol, PluginSource } from './types'

const MEMORY_LIMIT = 32 * 1024 * 1024
const STACK_LIMIT = 512 * 1024
const CONCURRENCY = 2
const CODE_LIMIT = 512 * 1024
const RESULT_LIMIT = 1024 * 1024
const DEFAULT_TIMEOUT = 20_000

let prelude: string | null = null
function getPrelude(): string {
  if (!prelude) prelude = gunzipSync(Buffer.from(PLUGIN_PRELUDE_GZIP_BASE64, 'base64')).toString('utf8')
  return prelude
}

let modulePromise: Promise<QuickJSWASMModule> | null = null
function getModule(): Promise<QuickJSWASMModule> {
  modulePromise ||= newQuickJSWASMModuleFromVariant(variant as never)
  return modulePromise
}

/** 简单信号量：同时最多两个实例，避免并发把内存吃穿。 */
let active = 0
const waiting: (() => void)[] = []
async function acquire() {
  if (active >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve))
  active++
}
function release() {
  active--
  waiting.shift()?.()
}

export class PluginSandboxError extends Error {}

export interface PluginInspection {
  protocol: PluginProtocol
  name: string
  sources: Record<string, PluginSource>
  search: boolean
  lyric: boolean
  variables: unknown[]
}

const BOOTSTRAP = `
globalThis.__pendingHost = {}
globalThis.__hostAsync = (method, payload) => new Promise((resolve, reject) => {
  const id = __hostCall(method, payload)
  __pendingHost[id] = { resolve, reject }
})
globalThis.__settle = (id, ok, value) => {
  const entry = __pendingHost[id]
  if (!entry) return
  delete __pendingHost[id]
  if (ok) entry.resolve(value)
  else entry.reject(new Error(value))
}
`

function truncate(text: string, limit: number) {
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

/** 复制出 handle 里的字符串并释放 handle。 */
function takeString(ctx: QuickJSContext, handle: QuickJSHandle): string {
  try {
    const value = ctx.getString(handle)
    return typeof value === 'string' ? value : String(value)
  } finally {
    handle.dispose()
  }
}

class Session {
  private readonly nextTimer = new Set<Promise<unknown>>()
  private readonly aborts = new Map<number, AbortController>()
  private readonly settleFn: QuickJSHandle
  private nextId = 1
  private deadline = Number.MAX_SAFE_INTEGER
  private closed = false

  constructor(private readonly ctx: QuickJSContext) {
    const runtime = ctx.runtime
    runtime.setMemoryLimit(MEMORY_LIMIT)
    runtime.setMaxStackSize(STACK_LIMIT)
    runtime.setInterruptHandler(() => this.deadline !== Number.MAX_SAFE_INTEGER && Date.now() > this.deadline)

    const hostCall = ctx.newFunction('__hostCall', (methodHandle, payloadHandle) => {
      const method = takeString(ctx, methodHandle)
      const payload = takeString(ctx, payloadHandle)
      const id = this.nextId++
      this.nextTimer.add(this.dispatch(id, method, payload))
      return ctx.newNumber(id)
    })
    ctx.setProp(ctx.global, '__hostCall', hostCall)
    hostCall.dispose()

    const hostSync = ctx.newFunction('__hostSync', (methodHandle, payloadHandle) => {
      const method = takeString(ctx, methodHandle)
      const payload = takeString(ctx, payloadHandle)
      return ctx.newString(this.runSync(method, payload))
    })
    ctx.setProp(ctx.global, '__hostSync', hostSync)
    hostSync.dispose()

    this.evalCode(BOOTSTRAP, 'bootstrap.js')
    const settle = ctx.getProp(ctx.global, '__settle')
    if (!settle) throw new PluginSandboxError('沙箱初始化失败')
    this.settleFn = settle
  }

  /** 一次性建好运行环境：预置层 + 插件源码。 */
  prepare(code: string) {
    if (code.length > CODE_LIMIT) throw new PluginSandboxError('插件脚本超过 512 KB')
    this.evalCode(getPrelude(), 'prelude.js', '预置层')
    this.evalCode(code, 'plugin.js')
  }

  /** 执行一段返回 Promise 的表达式，把结果按 JSON 取回。 */
  async runTask(body: string, timeoutMs = DEFAULT_TIMEOUT): Promise<string> {
    const script = `
globalThis.__done = false
globalThis.__result = ''
globalThis.__error = ''
;(async () => {
  try { globalThis.__result = JSON.stringify(await (${body})) }
  catch (error) { globalThis.__error = String((error && error.message) || error) }
  finally { globalThis.__done = true }
})()
`
    this.evalCode(script, 'driver.js')
    const deadline = Date.now() + timeoutMs
    this.deadline = deadline
    try {
      for (;;) {
        this.drainJobs()
        if (this.readBoolean('__done')) break
        if (Date.now() > deadline) throw new PluginSandboxError('插件执行超时，可能有死循环')
        await new Promise((resolve) => setImmediate(resolve))
      }
    } finally {
      this.deadline = Number.MAX_SAFE_INTEGER
    }
    const errorText = this.readString('__error')
    if (errorText) throw new PluginSandboxError(truncate(errorText, 480))
    const text = this.readString('__result')
    if (text.length > RESULT_LIMIT) throw new PluginSandboxError('插件返回数据过大')
    return text
  }

  close() {
    this.closed = true
    for (const controller of this.aborts.values()) controller.abort()
    this.aborts.clear()
    this.settleFn.dispose()
    this.ctx.dispose()
  }

  private drainJobs() {
    try {
      this.ctx.runtime.executePendingJobs()
    } catch (error) {
      throw new PluginSandboxError(this.describe(error))
    }
  }

  private describe(error: unknown): string {
    const text = error instanceof Error ? error.message : String(error)
    if (/interrupted/i.test(text)) return '插件执行超时，可能有死循环'
    if (/out of memory/i.test(text)) return '插件超出内存上限'
    if (/stack/i.test(text)) return '插件递归过深'
    return truncate(text, 480)
  }

  private evalCode(code: string, filename: string, label = '插件脚本') {
    if (this.closed) throw new PluginSandboxError('沙箱已关闭')
    let result
    try {
      result = this.ctx.evalCode(code, filename)
    } catch (error) {
      throw new PluginSandboxError(this.describe(error))
    }
    if (result.error) {
      const message = this.describeHandle(result.error)
      result.error.dispose()
      throw new PluginSandboxError(`${label}加载失败：${message}`)
    }
    result.value?.dispose()
  }

  /** QuickJS 抛出的值可能是 Error 对象、字符串或数字，逐级降级取可读文案。 */
  private describeHandle(handle: QuickJSHandle): string {
    try {
      const messageHandle = this.ctx.getProp(handle, 'message')
      if (messageHandle) {
        const message = this.ctx.getString(messageHandle)
        messageHandle.dispose()
        if (message) return truncate(String(message), 300)
      }
    } catch {
      // 非对象异常，继续用 dump
    }
    try {
      const dumped = this.ctx.dump(handle)
      const text = typeof dumped === 'string' ? dumped : JSON.stringify(dumped)
      if (text && text !== '{}' && text !== 'null' && text !== 'undefined') return truncate(text, 300)
    } catch {
      // dump 失败则放弃
    }
    return '未知错误'
  }

  private readBoolean(name: string): boolean {
    const handle = this.ctx.getProp(this.ctx.global, name)
    try {
      return this.ctx.dump(handle) === true
    } finally {
      handle.dispose()
    }
  }

  private readString(name: string): string {
    const handle = this.ctx.getProp(this.ctx.global, name)
    return takeString(this.ctx, handle)
  }

  private settle(id: number, ok: boolean, value: string) {
    if (this.closed) return
    const idHandle = this.ctx.newNumber(id)
    const okHandle = ok ? this.ctx.true : this.ctx.false
    const valueHandle = this.ctx.newString(value)
    try {
      this.ctx.callFunction(this.settleFn, this.ctx.undefined, idHandle, okHandle, valueHandle)
    } catch (error) {
      if (!/interrupted/i.test(error instanceof Error ? error.message : String(error))) throw error
    } finally {
      idHandle.dispose()
      okHandle.dispose()
      valueHandle.dispose()
    }
  }

  private dispatch(id: number, method: string, payload: string): Promise<void> {
    return this.runAsync(id, method, payload)
      .then((value) => this.settle(id, true, value))
      .catch((error) => this.settle(id, false, this.describe(error)))
      .finally(() => this.aborts.delete(id))
  }

  private async runAsync(id: number, method: string, payload: string): Promise<string> {
    if (method === 'http') {
      const request = JSON.parse(payload) as {
        url: string
        method?: string
        timeout?: number
        headers?: Record<string, string>
        body?: string
      }
      const controller = new AbortController()
      this.aborts.set(id, controller)
      const response = await sandboxRequest(request.url, {
        method: request.method,
        timeout: request.timeout,
        headers: request.headers,
        body: request.body ? Buffer.from(request.body, 'base64') : undefined,
        signal: controller.signal
      })
      return JSON.stringify({
        status: response.status,
        headers: response.headers,
        bytes: Buffer.from(response.bytes).toString('base64')
      })
    }
    if (method === 'sleep') {
      const ms = Math.min(Math.max(Number(payload) || 0, 0), 5_000)
      await new Promise((resolve) => setTimeout(resolve, ms))
      return 'null'
    }
    if (method === 'inflate' || method === 'deflate') {
      const input = Buffer.from(payload, 'base64')
      const output = method === 'inflate' ? inflateSafe(input) : deflateSync(input)
      return output.toString('base64')
    }
    throw new PluginSandboxError(`未知的沙箱方法：${method}`)
  }

  private runSync(method: string, payload: string): string {
    if (method === 'md5') {
      const data = Buffer.from(JSON.parse(payload) as number[])
      return JSON.stringify(Array.from(createHash('md5').update(data).digest()))
    }
    if (method === 'random') {
      const size = Math.min(Math.max(Number(payload) || 0, 0), 65_536)
      return JSON.stringify(Array.from(randomBytes(size)))
    }
    if (method === 'aes') {
      const [data, mode, key, iv] = JSON.parse(payload) as [number[], string, number[], number[] | null]
      const cipher = createCipheriv(
        `aes-${Buffer.from(key).length * 8}-${mode.toLowerCase()}`,
        Buffer.from(key),
        iv ? Buffer.from(iv) : null
      )
      return JSON.stringify(Array.from(Buffer.concat([cipher.update(Buffer.from(data)), cipher.final()])))
    }
    if (method === 'rsa') {
      const [data, key] = JSON.parse(payload) as [number[], string]
      const output = publicEncrypt({ key, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(data))
      return JSON.stringify(Array.from(output))
    }
    if (method === 'abort') {
      this.aborts.get(Number(payload))?.abort()
      return 'null'
    }
    if (method === 'log') return 'null'
    throw new PluginSandboxError(`未知的沙箱方法：${method}`)
  }
}

/** 插件的 inflate 可能是 zlib 也可能是 gzip 包装。 */
function inflateSafe(input: Buffer): Buffer {
  try {
    return inflateSync(input)
  } catch {
    return gunzipSync(input)
  }
}

/** 插件里 sources 的形状由插件决定，这里只保留字符串数组。 */
function normalizeSources(input: unknown): Record<string, PluginSource> {
  if (!input || typeof input !== 'object') return {}
  const output: Record<string, PluginSource> = {}
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!key || key.length > 64) continue
    const source = (value || {}) as { actions?: unknown; qualities?: unknown }
    const strings = (list: unknown) => (Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string').slice(0, 32) : [])
    output[key] = { actions: strings(source.actions), qualities: strings(source.qualities) }
  }
  return output
}

export async function inspectPlugin(
  code: string,
  protocol: PluginProtocol | 'auto' = 'auto',
  options: { timeoutMs?: number } = {}
): Promise<PluginInspection> {
  await acquire()
  const module = await getModule()
  const session = new Session(module.newContext())
  try {
    session.prepare(code)
    const raw = await session.runTask(`globalThis.__inspect(${JSON.stringify(protocol)})`, options.timeoutMs)
    const parsed = JSON.parse(raw) as Partial<PluginInspection> & { name?: unknown }
    return {
      protocol: parsed.protocol === 'musicfree' ? 'musicfree' : 'lx',
      name: typeof parsed.name === 'string' ? parsed.name.slice(0, 120) : '',
      sources: normalizeSources(parsed.sources),
      search: parsed.search === true,
      lyric: parsed.lyric === true,
      variables: Array.isArray(parsed.variables) ? parsed.variables.slice(0, 20) : []
    }
  } finally {
    session.close()
    release()
  }
}
