export interface PluginSource {
  actions: string[]
  qualities: string[]
}

export interface PluginItem {
  id: string
  name: string
  url: string
  protocol: 'lx' | 'musicfree'
  enabled: boolean
  sources: Record<string, PluginSource>
  lastError: string | null
  lastCheckedAt: number | null
}
