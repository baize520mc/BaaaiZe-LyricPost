<script setup lang="ts">
import type { PluginItem } from '~/types/plugin'

const props = defineProps<{
  plugins: PluginItem[]
  pending: Record<string, boolean>
}>()

const emit = defineEmits<{
  toggle: [plugin: PluginItem]
  retest: [plugin: PluginItem]
  remove: [plugin: PluginItem]
}>()

const sourceSummary = (plugin: PluginItem) =>
  Object.entries(plugin.sources)
    .map(([key, source]) => `${key} · ${source.actions.join('/')}`)
    .join('  ')

const isPending = (plugin: PluginItem) => Boolean(props.pending[plugin.id])
</script>

<template>
  <p v-if="!plugins.length" class="empty">还没有插件</p>

  <ul v-else class="list">
    <li v-for="plugin in plugins" :key="plugin.id" class="panel item" :class="{ off: !plugin.enabled }">
      <div class="row">
        <span class="name">{{ plugin.name }}</span>
        <span class="tag">{{ plugin.protocol === 'lx' ? 'LX' : 'MF' }}</span>
        <button
          class="switch"
          :class="{ on: plugin.enabled }"
          type="button"
          role="switch"
          :aria-checked="plugin.enabled"
          :aria-label="`启用 ${plugin.name}`"
          :disabled="isPending(plugin)"
          @click="emit('toggle', plugin)"
        >
          <span class="knob" />
        </button>
      </div>
      <p class="url" :title="plugin.url">{{ plugin.url }}</p>
      <p v-if="sourceSummary(plugin)" class="sources">{{ sourceSummary(plugin) }}</p>
      <p v-if="plugin.lastError" class="error">{{ plugin.lastError }}</p>
      <div class="actions">
        <button class="btn ghost" type="button" :disabled="isPending(plugin)" @click="emit('retest', plugin)">
          检测
        </button>
        <button
          class="btn ghost danger"
          type="button"
          :disabled="isPending(plugin)"
          @click="emit('remove', plugin)"
        >
          删除
        </button>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: opacity var(--transition-fast);
}
.item.off {
  opacity: 0.55;
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.name {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-quaternary);
  color: var(--text-tertiary);
  font-size: 11px;
  letter-spacing: 0.04em;
}

.url {
  margin: 0;
  font-size: 12px;
  color: var(--text-quaternary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sources {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

.actions {
  display: flex;
  gap: 8px;
  margin-top: 2px;
}

.btn {
  height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-primary);
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition-fast), border-color var(--transition-fast);
  white-space: nowrap;
}
.btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.danger:not(:disabled):hover {
  color: var(--color-error);
  border-color: var(--color-error);
}

.error {
  margin: 0;
  font-size: 13px;
  color: var(--color-error);
  word-break: break-word;
}

.empty {
  margin: 0;
  padding: 24px 0;
  text-align: center;
  color: var(--text-quaternary);
  font-size: 14px;
}

.switch {
  position: relative;
  flex-shrink: 0;
  margin-left: auto;
  width: 40px;
  height: 22px;
  border-radius: 11px;
  background: var(--bg-quaternary);
  transition: background var(--transition-fast);
  cursor: pointer;
}
.switch.on {
  background: var(--color-success);
}
.switch:disabled {
  cursor: default;
}
.knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
  transition: transform var(--transition-fast);
}
.switch.on .knob {
  transform: translateX(18px);
}
</style>
