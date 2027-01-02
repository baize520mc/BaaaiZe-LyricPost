import { defineEventHandler } from 'h3'

/** 便捷指令连通性检查：返回服务可用状态与版本 */
export default defineEventHandler(() => {
  const { appVersion } = useRuntimeConfig()
  return { ok: true, version: appVersion }
})
