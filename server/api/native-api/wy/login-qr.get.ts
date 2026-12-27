import qrcode from 'qrcode-generator'
import { newWyDeviceId, wyPcLoginRequest } from '~~/server/utils/native_wy'
import { logSourceFailure } from '~~/server/utils/admin/logs'

const QR_CONTENT_BASE = 'https://music.163.com/login?codekey='

/** 获取网易云扫码登录 unikey 并生成二维码（SVG data URL） */
export default defineEventHandler(async (event) => {
  try {
    // 单张二维码固定一个设备 ID，二维码 chainId 与后续轮询都使用它
    const deviceId = newWyDeviceId()
    const { body } = await wyPcLoginRequest('/api/login/qrcode/unikey', { type: 3 }, deviceId)
    const unikey = typeof body?.unikey === 'string' ? body.unikey.trim() : ''
    if (Number(body?.code) !== 200 || !unikey) {
      throw new Error(body?.message || body?.msg || '未返回 unikey')
    }

    const qrUrl = `${QR_CONTENT_BASE}${encodeURIComponent(unikey)}&chainId=v1_${deviceId}_pc_login_${Date.now()}`
    const qr = qrcode(0, 'M')
    qr.addData(qrUrl)
    qr.make()
    const svg = qr.createSvgTag(4, 2)

    return {
      success: true,
      data: {
        unikey,
        deviceId,
        qrDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
      }
    }
  } catch (error: any) {
    console.warn('[wy/login-qr] 获取网易云登录二维码失败:', error?.message || error)
    logSourceFailure(event, { platform: 'netease', stage: '登录', reason: error?.message || '获取二维码失败' })
    throw createError({
      statusCode: 502,
      message: '获取网易云登录二维码失败'
    })
  }
})
