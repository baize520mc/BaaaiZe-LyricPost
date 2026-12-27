<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useMusicAuth, type MusicAuthPlatform, type MusicAuthUser } from '~/composables/useMusicAuth'
import { logEvent } from '~/utils/eventLog'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  open: boolean
  initialPlatform?: MusicAuthPlatform
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'success', payload: { platform: MusicAuthPlatform }): void
}>()

type LoginStatus = 'loading' | 'waiting' | 'scanned' | 'expired' | 'error' | 'success'

const { userFor, loggedInFor, saveLogin, logout } = useMusicAuth()

const platform = ref<MusicAuthPlatform>('qq')
const channel = ref<'qq' | 'wx'>('qq')
const status = ref<LoginStatus>('loading')
const qrImg = ref('')
const scanned = ref(false)
const errorMessage = ref('')
const qrPayload = ref<Record<string, any> | null>(null)

const platformTabs: Array<{ key: MusicAuthPlatform; label: string }> = [
  { key: 'qq', label: 'QQ音乐' },
  { key: 'wy', label: '网易云' }
]

const currentUser = computed<MusicAuthUser | null>(() => userFor(platform.value))
const isLoggedIn = computed(() => loggedInFor(platform.value))

let timer: ReturnType<typeof setTimeout> | null = null
let requestSeq = 0
let checking = false
let retryCount = 0

const stopPolling = () => {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

const resetState = () => {
  stopPolling()
  requestSeq++
  checking = false
  retryCount = 0
  status.value = 'loading'
  qrImg.value = ''
  scanned.value = false
  errorMessage.value = ''
  qrPayload.value = null
}

const scheduleNext = (delay: number) => {
  stopPolling()
  if (!props.open || (status.value !== 'waiting' && status.value !== 'scanned')) return
  const seq = requestSeq
  timer = setTimeout(() => {
    timer = null
    if (seq !== requestSeq) return
    checkStatus()
  }, delay)
}

const handleClose = () => {
  stopPolling()
  requestSeq++
  emit('update:open', false)
}

const switchPlatform = (value: MusicAuthPlatform) => {
  if (platform.value === value) return
  platform.value = value
  resetState()
  if (props.open && !isLoggedIn.value) initLogin()
}

const switchChannel = (value: 'qq' | 'wx') => {
  if (channel.value === value) return
  channel.value = value
  resetState()
  if (props.open && !isLoggedIn.value) initLogin()
}

const initLogin = async () => {
  resetState()
  if (isLoggedIn.value) return

  const seq = requestSeq
  status.value = 'loading'
  try {
    if (platform.value === 'wy') {
      const response: any = await $fetch('/api/native-api/wy/login-qr')
      if (seq !== requestSeq) return
      const data = response?.data || {}
      if (!response?.success || !data.qrDataUrl || !data.unikey || !data.deviceId) {
        throw new Error('获取二维码失败')
      }
      qrPayload.value = data
      qrImg.value = data.qrDataUrl
    } else if (channel.value === 'wx') {
      const response: any = await $fetch('/api/native-api/qq/login-qr-wx')
      if (seq !== requestSeq) return
      const data = response?.data || {}
      if (!response?.success || !data.img || !data.uuid) throw new Error('获取二维码失败')
      qrPayload.value = data
      qrImg.value = data.img
    } else {
      const response: any = await $fetch('/api/native-api/qq/login-qr')
      if (seq !== requestSeq) return
      const data = response?.data || {}
      if (!response?.success || !data.img || !data.ptqrtoken || !data.qrsig) {
        throw new Error('获取二维码失败')
      }
      qrPayload.value = data
      qrImg.value = data.img
    }
    status.value = 'waiting'
    scheduleNext(pollDelay())
  } catch (error: any) {
    if (seq !== requestSeq) return
    status.value = 'error'
    errorMessage.value = error?.data?.message || error?.message || '获取二维码失败'
  }
}

const pollDelay = () => {
  if (platform.value === 'wy') return 3000
  return channel.value === 'wx' ? 800 : 3000
}

const finishLogin = (cookie: string, user: MusicAuthUser) => {
  stopPolling()
  status.value = 'success'
  saveLogin(platform.value, cookie, user)
  const name = platform.value === 'qq' ? (channel.value === 'wx' ? 'QQ音乐（微信）' : 'QQ音乐') : '网易云音乐'
  logEvent({ source: '登录', message: `登录成功：${name}`, meta: { platform: platform.value, userId: user.userId } })
  emit('success', { platform: platform.value })
  setTimeout(() => {
    if (props.open && status.value === 'success') handleClose()
  }, 800)
}

const checkStatus = async () => {
  if (!qrPayload.value || !props.open || checking) return
  checking = true
  const seq = requestSeq
  try {
    if (platform.value === 'wy') {
      const response: any = await $fetch('/api/native-api/wy/login-check', {
        query: { key: qrPayload.value.unikey, device: qrPayload.value.deviceId }
      })
      if (seq !== requestSeq) return
      const data = response?.data || {}
      const loginStatus = data.status || 'waiting'

      if (loginStatus === 'scanned') {
        scanned.value = true
        status.value = 'scanned'
      } else if (loginStatus === 'success') {
        const cookie = data.cookie || ''
        if (!cookie) throw new Error('登录凭据缺失')
        const user: MusicAuthUser = {
          userId: String(data.user?.userId || ''),
          nickname: String(data.user?.nickname || '网易云音乐'),
          avatarUrl: String(data.user?.avatarUrl || '')
        }
        finishLogin(cookie, user)
        return
      } else if (loginStatus === 'expired') {
        status.value = 'expired'
        stopPolling()
        return
      } else if (loginStatus === 'failed') {
        status.value = 'error'
        errorMessage.value = data.message || '登录失败'
        stopPolling()
        return
      } else {
        scanned.value = false
        status.value = 'waiting'
      }
    } else if (channel.value === 'wx') {
      const response: any = await $fetch('/api/native-api/qq/check-wx-login', {
        method: 'POST',
        body: { uuid: qrPayload.value.uuid }
      })
      if (seq !== requestSeq) return
      const data = response?.data || {}
      const loginStatus = data.status || (data.isOk ? 'success' : data.refresh ? 'expired' : 'waiting')
      if (data.scanned) scanned.value = true

      if (loginStatus === 'success' || data.isOk) {
        const cookie = data.cookie || ''
        if (!cookie) throw new Error('登录凭据缺失')
        finishLogin(cookie, toUser(data.user, data.session, '微信'))
        return
      }
      if (loginStatus === 'expired' || data.refresh) {
        status.value = 'expired'
        stopPolling()
        return
      }
      status.value = scanned.value ? 'scanned' : 'waiting'
    } else {
      const response: any = await $fetch('/api/native-api/qq/check-login', {
        method: 'POST',
        body: {
          ptqrtoken: qrPayload.value.ptqrtoken,
          qrsig: qrPayload.value.qrsig
        }
      })
      if (seq !== requestSeq) return
      const data = response?.data || {}
      const loginStatus = data.status || (data.isOk ? 'success' : data.refresh ? 'expired' : 'waiting')

      if (loginStatus === 'success' || data.isOk) {
        const cookie = data.cookie || ''
        if (!cookie) throw new Error('登录凭据缺失')
        finishLogin(cookie, toUser(data.user, data.session, 'QQ'))
        return
      }
      if (loginStatus === 'expired' || data.refresh) {
        status.value = 'expired'
        stopPolling()
        return
      }
      status.value = 'waiting'
    }

    if (status.value === 'waiting' || status.value === 'scanned') scheduleNext(pollDelay())
  } catch (error: any) {
    if (seq !== requestSeq) return
    // 网易云状态检查偶发失败时重试两次，避免打断等待
    if (platform.value === 'wy' && retryCount < 2) {
      retryCount++
      scheduleNext(1200)
      return
    }
    status.value = 'error'
    errorMessage.value = error?.data?.message || error?.message || '检查登录状态失败'
    stopPolling()
  } finally {
    checking = false
  }
}

const toUser = (user: any, session: any, fallback: string): MusicAuthUser => {
  if (user?.nickname) {
    return {
      userId: String(user.userId || user.id || ''),
      nickname: String(user.nickname),
      avatarUrl: String(user.avatarUrl || '')
    }
  }
  const uin = String(
    user?.userId || session?.uin || session?.loginUin || session?.cookieObject?.qqmusic_uin || ''
  )
  return {
    userId: uin,
    nickname: uin ? `${fallback} ${uin}` : `${fallback}音乐账号`,
    avatarUrl: ''
  }
}

const doLogout = () => {
  stopPolling()
  logEvent({ source: '登录', message: `退出登录：${platform.value === 'qq' ? 'QQ音乐' : '网易云音乐'}` })
  logout(platform.value)
  resetState()
  initLogin()
}

const statusText = computed(() => {
  if (platform.value === 'wy') {
    if (status.value === 'scanned') return '已扫码，请在手机上确认'
    if (status.value === 'waiting') return '请使用网易云音乐扫码'
  } else if (channel.value === 'wx') {
    if (status.value === 'scanned') return '已扫码，请在手机上确认'
    if (status.value === 'waiting') return '请使用微信扫码'
  } else if (status.value === 'waiting') {
    return '请使用 QQ 音乐扫码'
  }
  if (status.value === 'expired') return '二维码已过期，点击刷新'
  if (status.value === 'success') return '登录成功'
  return ''
})

const handleRetry = () => {
  if (status.value === 'expired' || status.value === 'error') initLogin()
}

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && props.open) handleClose()
}

watch(
  () => props.open,
  (visible) => {
    if (typeof window === 'undefined') return
    if (visible) {
      window.addEventListener('keydown', handleKeydown)
      platform.value = props.initialPlatform || 'qq'
      channel.value = 'qq'
      resetState()
      if (isLoggedIn.value) status.value = 'waiting'
      else initLogin()
    } else {
      window.removeEventListener('keydown', handleKeydown)
      stopPolling()
      requestSeq++
    }
  }
)

watch(
  () => props.initialPlatform,
  (value) => {
    if (props.open && value && value !== platform.value) switchPlatform(value)
  }
)

onUnmounted(() => {
  if (typeof window !== 'undefined') window.removeEventListener('keydown', handleKeydown)
  stopPolling()
  requestSeq++
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="mask" @click.self="handleClose">
        <div class="dialog" role="dialog" aria-modal="true" aria-label="账号登录">
          <header class="head">
            <div class="tabs" role="tablist">
              <button
                v-for="tab in platformTabs"
                :key="tab.key"
                class="tab"
                :class="{ active: platform === tab.key }"
                type="button"
                role="tab"
                :aria-selected="platform === tab.key"
                @click="switchPlatform(tab.key)"
              >
                {{ tab.label }}
              </button>
            </div>
            <button class="icon-btn" type="button" aria-label="关闭" @click="handleClose">
              <AppIcon name="x" :size="18" />
            </button>
          </header>

          <div class="body">
            <template v-if="isLoggedIn && currentUser">
              <div class="profile">
                <img
                  v-if="currentUser.avatarUrl"
                  class="avatar"
                  :src="currentUser.avatarUrl"
                  alt=""
                  referrerpolicy="no-referrer"
                />
                <div v-else class="avatar placeholder">{{ currentUser.nickname.slice(0, 1) }}</div>
                <div class="nickname">{{ currentUser.nickname }}</div>
              </div>
              <div class="actions">
                <button class="btn" type="button" @click="doLogout">退出登录</button>
              </div>
            </template>

            <template v-else>
              <div v-if="platform === 'qq'" class="channels" role="tablist">
                <button
                  class="channel"
                  :class="{ active: channel === 'qq' }"
                  type="button"
                  role="tab"
                  :aria-selected="channel === 'qq'"
                  @click="switchChannel('qq')"
                >
                  QQ
                </button>
                <button
                  class="channel"
                  :class="{ active: channel === 'wx' }"
                  type="button"
                  role="tab"
                  :aria-selected="channel === 'wx'"
                  @click="switchChannel('wx')"
                >
                  微信
                </button>
              </div>

              <div class="qr-area">
                <div v-if="status === 'loading'" class="spinner" aria-label="加载中" />

                <div v-else-if="qrImg && status !== 'error'" class="qr-box">
                  <img class="qr-img" :src="qrImg" alt="登录二维码" />
                  <div
                    v-if="status === 'expired'"
                    class="qr-overlay"
                    role="button"
                    tabindex="0"
                    @click="handleRetry"
                    @keyup.enter="handleRetry"
                  >
                    <AppIcon name="reset" :size="28" />
                    <span>点击刷新</span>
                  </div>
                </div>

                <div v-else-if="status === 'error'" class="error">
                  <AppIcon name="alert-circle" :size="32" />
                  <p>{{ errorMessage || '加载失败' }}</p>
                  <button class="btn" type="button" @click="handleRetry">重试</button>
                </div>
              </div>

              <div class="status" :class="{ success: status === 'success' }">{{ statusText }}</div>
            </template>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--overlay-60);
  backdrop-filter: blur(4px);
}

.dialog {
  width: 100%;
  max-width: 360px;
  border-radius: var(--radius-xl);
  border: 1px solid var(--border-secondary);
  background: var(--bg-secondary);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--spacing-lg) var(--spacing-lg) 0;
}

.tabs {
  display: flex;
  gap: var(--spacing-xs);
  padding: 4px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
}

.tab {
  padding: 6px 14px;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-tertiary);
  font-size: 13px;
  transition: background var(--transition-fast), color var(--transition-fast);
}
.tab.active {
  background: var(--primary);
  color: #fff;
}

.icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm);
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  transition: background var(--transition-fast), color var(--transition-fast);
}
.icon-btn:hover {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}

.body {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--spacing-lg);
  gap: var(--spacing-md);
}

.channels {
  display: flex;
  gap: var(--spacing-xs);
  padding: 4px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
}
.channel {
  padding: 6px 18px;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-tertiary);
  font-size: 13px;
  transition: background var(--transition-fast), color var(--transition-fast);
}
.channel.active {
  background: var(--bg-quaternary);
  color: var(--text-primary);
}

.qr-area {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 200px;
  height: 200px;
}

.spinner {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 3px solid var(--border-secondary);
  border-top-color: var(--primary);
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.qr-box {
  position: relative;
  width: 200px;
  height: 200px;
  padding: 10px;
  border-radius: var(--radius-lg);
  background: #fff;
}
.qr-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.qr-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: var(--radius-lg);
  background: var(--overlay-80);
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
}

.error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--spacing-sm);
  color: var(--color-error);
  font-size: 13px;
  text-align: center;
}
.error p {
  margin: 0;
}

.status {
  min-height: 20px;
  font-size: 13px;
  color: var(--text-tertiary);
  text-align: center;
}
.status.success {
  color: var(--color-success);
}

.btn {
  padding: 8px 20px;
  border-radius: var(--radius-md);
  background: var(--bg-tertiary);
  color: var(--text-primary);
  font-size: 13px;
  transition: background var(--transition-fast);
}
.btn:hover {
  background: var(--bg-quaternary);
}

.profile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--spacing-sm);
  padding: var(--spacing-md) 0 var(--spacing-sm);
}
.avatar {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  object-fit: cover;
  background: var(--bg-tertiary);
}
.avatar.placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  font-size: 24px;
}
.nickname {
  color: var(--text-primary);
  font-size: 15px;
  font-weight: 600;
}

.actions {
  display: flex;
  gap: var(--spacing-sm);
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity 180ms ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>
