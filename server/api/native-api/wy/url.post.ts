import { wyEapiRequest } from '~~/server/utils/native_wy'
import { resolveMusicCookie } from '~~/server/utils/music-cookie'
import { logSourceFailure } from '~~/server/utils/admin/logs'

/**
 * 网易云播放链接
 * 1. 网易云官方 eapi /api/song/url/v1（与 VoiceHub 的 NeteaseCloudMusicApi /song/url/v1 同源）
 * 2. GD Studio 备用接口（对齐 VoiceHub 的 netease-gdstudio 源）
 * 原 ikun 备用源已失效（c.wwwweb.top 返回 403），不再调用
 */

const LEVEL_TO_GD_BR: Record<string, number> = {
  standard: 128,
  higher: 192,
  exhigh: 320,
  lossless: 999,
  hires: 999,
  jymaster: 999
}

const VALID_LEVELS = new Set(['standard', 'higher', 'exhigh', 'lossless', 'hires', 'jymaster'])

const normalizeUrl = (url: string) =>
  url.startsWith('http://') ? url.replace('http://', 'https://') : url

const isValidUrl = (url: unknown): url is string =>
  typeof url === 'string' && /^https?:\/\//i.test(url)

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => ({}))
  const rawId = body?.musicId
  const musicId =
    typeof rawId === 'string' || (typeof rawId === 'number' && Number.isSafeInteger(rawId))
      ? String(rawId).trim()
      : ''
  if (!/^[1-9]\d{0,19}$/.test(musicId)) {
    throw createError({ statusCode: 400, message: '歌曲 ID 无效' })
  }

  const level = typeof body?.level === 'string' && VALID_LEVELS.has(body.level) ? body.level : 'exhigh'
  const cookie = resolveMusicCookie(event, 'wy', body?.cookie)

  // 1. 网易云官方接口（同 NeteaseCloudMusicApi module/song_url_v1.js）：请求音质不可用时降级到 standard 再试一次
  for (const tryLevel of [...new Set([level, 'standard'])]) {
    try {
      const res: any = await wyEapiRequest('/api/song/enhance/player/url/v1', {
        ids: `[${musicId}]`,
        level: tryLevel,
        encodeType: 'flac'
      }, cookie)
      const item = Array.isArray(res?.data) ? res.data[0] : res?.data
      if (res?.code === 200 && isValidUrl(item?.url)) {
        return {
          success: true,
          url: normalizeUrl(item.url),
          quality: typeof item?.level === 'string' ? item.level : tryLevel,
          source: 'netease-official'
        }
      }
      console.warn(
        `[wy.url] 官方接口(${tryLevel})未返回链接: code=${res?.code} msg=${res?.msg || res?.message || ''} itemCode=${item?.code ?? ''} fee=${item?.fee ?? ''}`
      )
    } catch (e) {
      console.warn(`[wy.url] 官方接口(${tryLevel})失败:`, (e as Error)?.message)
    }
  }

  // 2. GD Studio 备用
  try {
    const resp: any = await $fetch('https://music-api.gdstudio.xyz/api.php', {
      params: {
        types: 'url',
        source: 'netease',
        id: musicId,
        br: LEVEL_TO_GD_BR[level] || 128
      },
      timeout: 8000
    })
    if (isValidUrl(resp?.url)) {
      return {
        success: true,
        url: normalizeUrl(resp.url),
        quality: level,
        source: 'netease-gdstudio'
      }
    }
  } catch (e) {
    console.warn('[wy.url] GD Studio 失败:', (e as Error)?.message)
  }

  logSourceFailure(event, { platform: 'netease', stage: '取链', reason: '音源均未返回播放链接', song: musicId })
  throw createError({ statusCode: 502, message: '播放链接解析失败，请稍后重试' })
})
