import { wyEapiRequest } from '~~/server/utils/native_wy'
import { resolveMusicCookie } from '~~/server/utils/music-cookie'
import { logSourceFailure } from '~~/server/utils/admin/logs'

/**
 * 网易云歌词接口（eapi 直连，不依赖 @neteasecloudmusicapienhanced/api）
 * 返回普通歌词（lrc/trans/roma）+ 逐字歌词（yrc/ytrans）
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const id = String(query.id || '').trim()
  const cookie = resolveMusicCookie(event, 'wy', query.cookie)

  if (!/^\d+$/.test(id)) {
    throw createError({ statusCode: 400, message: '缺少有效歌曲 id' })
  }

  const result: {
    lrc?: string
    trans?: string
    roma?: string
    yrc?: string
    ytrans?: string
  } = {}

  // 逐字歌词（yrc + ytlrc 对齐翻译 + roma）
  try {
    const yr: any = await wyEapiRequest('/api/song/lyric/v1', {
      id,
      cp: false,
      tv: -1,
      lv: -1,
      rv: -1,
      kv: -1,
      yv: -1,
      ytv: -1,
      yrv: -1
    }, cookie)
    if (yr?.code === 200) {
      if (yr?.yrc?.lyric) result.yrc = yr.yrc.lyric
      if (yr?.ytlrc?.lyric) result.ytrans = yr.ytlrc.lyric
      if (yr?.roma?.lyric) result.roma = yr.roma.lyric
      if (!result.ytrans && yr?.tlyric?.lyric) result.trans = yr.tlyric.lyric
    }
  } catch (e) {
    console.warn('[wy.lyric] /lyric/new 获取失败:', (e as Error)?.message)
  }

  // 普通歌词 /api/song/lyric（lrc + tlyric 翻译 + roma）
  try {
    const lr: any = await wyEapiRequest('/api/song/lyric', {
      id,
      lv: -1,
      kv: -1,
      tv: -1,
      rv: -1
    }, cookie)
    if (lr?.code === 200) {
      if (lr?.lrc?.lyric) result.lrc = lr.lrc.lyric
      if (lr?.tlyric?.lyric && !result.trans) result.trans = lr.tlyric.lyric
      if (lr?.roma?.lyric && !result.roma) result.roma = lr.roma.lyric
    }
  } catch (e) {
    console.warn('[wy.lyric] /song/lyric 获取失败:', (e as Error)?.message)
  }

  if (!result.lrc && !result.yrc) {
    logSourceFailure(event, { platform: 'netease', stage: '歌词', reason: '未返回歌词', song: id })
    throw createError({ statusCode: 404, message: '网易云未返回歌词' })
  }

  return { success: true, data: result }
})
