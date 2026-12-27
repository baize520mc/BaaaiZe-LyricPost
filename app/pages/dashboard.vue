<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AppIcon from '~/components/AppIcon.vue'
import DashboardOverview from '~/components/dashboard/DashboardOverview.vue'
import DashboardPosters from '~/components/dashboard/DashboardPosters.vue'
import DashboardFiles from '~/components/dashboard/DashboardFiles.vue'
import DashboardLogs from '~/components/dashboard/DashboardLogs.vue'

definePageMeta({ layout: false })
useHead({ title: '后台 · BaaaiZe LyricPost' })

type ViewKey = 'overview' | 'posters' | 'files' | 'logs'

const navItems: Array<{ value: ViewKey; label: string; icon: string }> = [
  { value: 'overview', label: '概览', icon: 'grid' },
  { value: 'posters', label: '海报详情', icon: 'image' },
  { value: 'files', label: '文件', icon: 'folder' },
  { value: 'logs', label: '日志', icon: 'list' }
]

const loading = ref(true)
const hasPassword = ref(true)
const authed = ref(false)
const busy = ref(false)
const error = ref('')
const password = ref('')
const view = ref<ViewKey>('overview')
const navOpen = ref(false)

const loginTitle = computed(() => (hasPassword.value ? '后台登录' : '设置管理员密码'))
const currentLabel = computed(() => navItems.find((item) => item.value === view.value)?.label || '概览')

function messageOf(value: unknown, fallback: string): string {
  const error = value as { data?: { message?: string; data?: { message?: string } }; message?: string }
  return error?.data?.data?.message || error?.data?.message || error?.message || fallback
}

async function refreshSession() {
  const session = await $fetch<{ hasPassword: boolean; authenticated: boolean }>('/api/admin/session')
  hasPassword.value = session.hasPassword
  authed.value = session.authenticated
}

async function submitPassword() {
  if (!password.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await $fetch(hasPassword.value ? '/api/admin/login' : '/api/admin/setup', {
      method: 'POST',
      body: { password: password.value }
    })
    password.value = ''
    authed.value = true
    hasPassword.value = true
    error.value = ''
  } catch (value) {
    error.value = messageOf(value, '操作失败')
  } finally {
    busy.value = false
  }
}

async function logout() {
  try {
    await $fetch('/api/admin/logout', { method: 'POST' })
  } catch {
    // 退出失败时仍回到登录态
  }
  authed.value = false
  password.value = ''
  view.value = 'overview'
  navOpen.value = false
  error.value = ''
}

function go(next: ViewKey) {
  view.value = next
  navOpen.value = false
}

function handleUnauthorized() {
  authed.value = false
  hasPassword.value = true
  view.value = 'overview'
  navOpen.value = false
  error.value = '登录已过期，请重新登录'
}

onMounted(async () => {
  try {
    await refreshSession()
  } catch (value) {
    error.value = messageOf(value, '无法连接服务端')
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="admin-auth" v-if="loading || !authed">
    <div v-if="loading" class="panel center">
      <span class="dots"><i /><i /><i /></span>
    </div>

    <form v-else class="panel auth" @submit.prevent="submitPassword">
      <h1>{{ loginTitle }}</h1>
      <input
        v-model="password"
        class="input"
        type="password"
        :placeholder="hasPassword ? '密码' : '至少 8 位'"
        autocomplete="current-password"
        :aria-label="hasPassword ? '密码' : '新密码'"
      />
      <button class="btn primary" type="submit" :disabled="busy || !password">
        {{ hasPassword ? '登录' : '保存' }}
      </button>
      <p v-if="error" class="error">{{ error }}</p>
    </form>
  </div>

  <div v-else class="dash-shell">
    <div v-if="navOpen" class="dash-backdrop" @click="navOpen = false" />

    <aside class="dash-sidebar" :class="{ open: navOpen }">
      <div class="dash-brand">
        <span class="dash-brand-dot" />
        LyricPost 管理
      </div>
      <nav class="dash-nav">
        <button
          v-for="item in navItems"
          :key="item.value"
          class="dash-nav-item"
          :class="{ active: view === item.value }"
          type="button"
          @click="go(item.value)"
        >
          <AppIcon :name="item.icon" :size="16" />
          {{ item.label }}
        </button>
      </nav>
      <div class="dash-sidebar-foot">
        <button class="dash-logout" type="button" @click="logout">
          <AppIcon name="log-out" :size="16" />
          退出登录
        </button>
      </div>
    </aside>

    <div class="dash-main">
      <header class="dash-topbar">
        <button class="dash-menu-btn" type="button" aria-label="打开导航" @click="navOpen = !navOpen">
          <AppIcon name="menu" :size="20" />
        </button>
        <span class="dash-topbar-title">{{ currentLabel }}</span>
      </header>

      <DashboardOverview v-if="view === 'overview'" @unauthorized="handleUnauthorized" />
      <DashboardPosters v-else-if="view === 'posters'" @unauthorized="handleUnauthorized" />
      <DashboardFiles v-else-if="view === 'files'" @unauthorized="handleUnauthorized" />
      <DashboardLogs v-else @unauthorized="handleUnauthorized" />
    </div>
  </div>
</template>

<style scoped>
.admin-auth {
  min-height: 100vh;
  max-width: 640px;
  margin: 0 auto;
  padding: 24px 16px 48px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: var(--bg-primary);
}

.panel {
  background: var(--bg-secondary);
  border: 1px solid var(--border-secondary);
  border-radius: var(--radius-lg);
  padding: 16px;
}

.center {
  display: flex;
  justify-content: center;
  padding: 32px;
}

.dots {
  display: flex;
  gap: 6px;
}
.dots i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-tertiary);
  animation: blink 1s infinite;
}
.dots i:nth-child(2) {
  animation-delay: 0.15s;
}
.dots i:nth-child(3) {
  animation-delay: 0.3s;
}
@keyframes blink {
  50% {
    opacity: 0.25;
  }
}

.auth {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 12vh;
}

h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.input {
  height: 40px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-primary);
  background: var(--bg-tertiary);
  color: var(--text-primary);
  font-size: 14px;
  outline: none;
}
.input:focus {
  border-color: var(--color-accent);
}
.input::placeholder {
  color: var(--text-quaternary);
}

.btn {
  height: 40px;
  padding: 0 16px;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition-fast), border-color var(--transition-fast);
  white-space: nowrap;
}
.btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.primary {
  background: var(--text-primary);
  color: var(--bg-primary);
}
.primary:not(:disabled):hover {
  background: var(--text-secondary);
}

.error {
  margin: 0;
  font-size: 13px;
  color: var(--color-error);
  word-break: break-word;
}
</style>
