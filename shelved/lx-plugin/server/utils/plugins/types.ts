/** 插件形态：洛雪音乐协议（lx）或 MusicFree 协议（musicfree），入库前自动识别。 */
export type PluginProtocol = 'lx' | 'musicfree'

/** 插件的单个音源能力，来自插件 inited 时上报的 sources。 */
export interface PluginSource {
  actions: string[]
  qualities: string[]
}

export interface PluginRow {
  id: string
  name: string
  url: string
  protocol: PluginProtocol
  enabled: boolean
  /** 插件上报的音源能力，未跑过检测时为空对象 */
  sources: Record<string, PluginSource>
  notes: string
  lastCheckedAt: number | null
  lastError: string | null
  createdAt: number
  updatedAt: number
}

/** 插件到宿主的四个同步桥接方法。 */
export type SyncHostMethod = 'md5' | 'aes' | 'rsa' | 'random' | 'log' | 'abort'

/** 插件到宿主的四个异步桥接方法。 */
export type AsyncHostMethod = 'http' | 'sleep' | 'inflate' | 'deflate'

export interface HttpRequestPayload {
  url: string
  method?: string
  timeout?: number
  headers?: Record<string, string>
  /** 请求体，base64 */
  body?: string
}

export interface HttpResponsePayload {
  status: number
  headers: Record<string, string>
  /** 响应体，base64 */
  bytes: string
}
