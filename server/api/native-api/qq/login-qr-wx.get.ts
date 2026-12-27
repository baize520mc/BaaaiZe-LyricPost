import { getQqWxLoginQr } from '~~/server/utils/qq_music_sdk'
import { logSourceFailure } from '~~/server/utils/admin/logs'

// 获取 QQ 音乐微信扫码登录二维码
export default defineEventHandler(async (event) => {
  try {
    return {
      success: true,
      data: await getQqWxLoginQr()
    }
  } catch (error: any) {
    console.warn('[qq/login-qr-wx] 获取微信登录二维码失败:', error?.message || error)
    logSourceFailure(event, { platform: 'qq', stage: '登录', reason: error?.message || '获取微信二维码失败' })
    throw createError({
      statusCode: 502,
      message: '获取微信登录二维码失败'
    })
  }
})
