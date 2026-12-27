import { getQqLoginQr } from '~~/server/utils/qq_music_sdk'
import { logSourceFailure } from '~~/server/utils/admin/logs'

export default defineEventHandler(async (event) => {
  try {
    return {
      success: true,
      data: await getQqLoginQr()
    }
  } catch (error: any) {
    console.warn('[qq/login-qr] 获取 QQ 登录二维码失败:', error?.message || error)
    logSourceFailure(event, { platform: 'qq', stage: '登录', reason: error?.message || '获取二维码失败' })
    throw createError({
      statusCode: 502,
      message: '获取 QQ 登录二维码失败'
    })
  }
})
