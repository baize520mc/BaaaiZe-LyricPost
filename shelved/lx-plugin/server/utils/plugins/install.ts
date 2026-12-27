/** 下载 + 沙箱检测，添加与重新检测共用。 */
import { createApiError } from '../apiError'
import { downloadPluginSource, PluginNetworkError } from './network'
import { inspectPlugin, PluginSandboxError, type PluginInspection } from './runtime'

export async function inspectRemote(url: string): Promise<{ inspection: PluginInspection; source: string }> {
  let source: string
  try {
    source = await downloadPluginSource(url)
  } catch (error) {
    const message = error instanceof PluginNetworkError || error instanceof Error ? error.message : '下载失败'
    throw createApiError(400, 'PLUGIN_DOWNLOAD_FAILED', message)
  }
  if (!source.trim()) throw createApiError(400, 'PLUGIN_EMPTY', '插件内容为空')
  try {
    const inspection = await inspectPlugin(source, 'auto', { timeoutMs: 20_000 })
    // 洛雪插件把名字写在文件头的 @name 注释里，官方 runner 也是这么取的
    inspection.name ||= headerName(source)
    return { inspection, source }
  } catch (error) {
    const message = error instanceof PluginSandboxError || error instanceof Error ? error.message : '检测失败'
    throw createApiError(400, 'PLUGIN_INSPECT_FAILED', message)
  }
}

/** 洛雪插件头注释里的 @name，官方 runner 也按这个规则取显示名。 */
function headerName(source: string): string {
  const matched = source.match(/@name\s*[:：]?\s*([^\r\n*]+)/i)
  return matched ? matched[1].trim().slice(0, 80) : ''
}

/** 插件没上报名字时，用地址最后一段兜底。 */
export function fallbackName(url: string): string {
  try {
    const path = new URL(url).pathname.split('/').filter(Boolean).pop() || ''
    return decodeURIComponent(path).replace(/\.js$/i, '').slice(0, 80) || '未命名插件'
  } catch {
    return '未命名插件'
  }
}

export function describeSources(sources: Record<string, { actions: string[]; qualities: string[] }>): string {
  return Object.entries(sources)
    .map(([name, source]) => `${name}(${source.actions.join('/')})`)
    .join('、')
}
